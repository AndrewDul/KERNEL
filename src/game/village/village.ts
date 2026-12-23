import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Atmosphere } from '../atmosphere.js';
import { CameraRig, type WorldBounds } from '../cameraRig.js';
import { Character } from '../character.js';
import { Dash, DASH_GAIT } from '../dash.js';
import { downloadModels, parseModel, parsePix } from '../files.js';
import { FixedStep } from '../fixedStep.js';
import type { Game, GameScreen } from '../game.js';
import { GAME_SCALE } from '../gameScale.js';
import { pickGround, type GroundHit, type PickRange } from '../groundPick.js';
import { GameInput, type Point } from '../input.js';
import {
  createWalker,
  PIX_GAIT,
  PIX_RUN_GAIT,
  RUN_SPEED,
  screenToWorld,
  shortestAngle,
  stepWalker,
  WALK_SPEED,
  type WalkGrid,
} from '../movement.js';
import { Navigator } from '../navigator.js';
import { Pathfinder } from '../pathfinder.js';
import { createPostProcessing } from '../postprocess.js';
import type { Quality } from '../quality.js';
import type { StoryState } from '../story/state.js';
import { TargetMarker } from '../targetMarker.js';
import { InteractionTiles, NO_TILES } from '../tiles.js';
import { Interactions, type Interactable } from '../interactions.js';
import { Boat } from './boat.js';
import { Buildings } from './buildings.js';
import { Companion } from './companion.js';
import { Climate } from './climate.js';
import { DAY_LOOK, DayLight } from './dayLight.js';
import { Effects } from './effects.js';
import { Gates } from './gates.js';
import { loadGates, saveVillage, START } from './save.js';
import { sagging, Strand } from './strand.js';
import { Flora, loadPlants } from './flora.js';
import { Instances } from './instances.js';
import { createMaterials, loadLeaves } from './materials.js';
import { SectorManager } from './sectors.js';
import { GROUND_LAYERS, loadLayers, SOLID_LAYERS } from './textures.js';
import { forgetModels } from './villageGlb.js';
import { VillageGrid, VILLAGE_SIZE } from './villageGrid.js';
import { VILLAGE_QUALITY } from './villageQuality.js';
import { createWaterMaterial } from './waterMaterial.js';
import { loadWorld, type VillageWorld } from './world.js';
import type { MapPlaces, MapPoint, PlaceId } from '../../ui/map/mapState.js';
import { isMotionReduced } from '../../ui/motion.js';

const FOCUS_HEIGHT = 0.5 * GAME_SCALE.pix;
const STEERING_INTERVAL = 0.1;
const STEERING_DEAD_ZONE = 0.25;
const TARGET_SNAP = 0.5;
const STANDING_SPEED = 0.25;
/** Krajobraz sięga 160 m od środka wsi, a dno jeziora 4 m pod ziemię. */
const BOUNDS: WorldBounds = { limit: 159, floor: -4 };
const PICK_RANGE: PickRange = { highest: 9, lowest: -4 };

/** Czas gaśnięcia wstrząsu po przejściu w sekundach. */
const AFTERSHOCK = 2.2;
/** Promień w metrach, w którym furtka zmienia przejścia. */
const GATE_REFRESH = 4;
/** Miedziany przewód między słupami. */
const WIRE = { layer: 'metal', tint: [0.95, 0.5, 0.3], radius: 0.016 } as const;

/** Rozdział 2, „Pierwszy oddech”: letnia wieś nad jeziorem. */
export async function createVillage(
  engine: AbstractEngine,
  canvas: HTMLCanvasElement,
  quality: Quality,
  state: StoryState,
  ui: GameScreen,
  onProgress: (fraction: number) => void,
): Promise<Game> {
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.skipPointerMovePicking = true;
  const settings = VILLAGE_QUALITY[quality.name];

  try {
    let done = 0;
    const steps = (SOLID_LAYERS.length + GROUND_LAYERS.length) * 2 + 9 + 2 + 20;
    const advance = (count = 1): void => {
      done += count;
      onProgress(Math.min(1, done / steps));
    };
    const bytesOf = downloadModels(['Pix.glb', 'Mol.glb'], () => undefined);
    const [solid, ground, grid, pixModel, molModel, world, leaves, plants] =
      await Promise.all([
        loadLayers(scene, 'bryly', SOLID_LAYERS, settings.textures, advance),
        loadLayers(scene, 'teren', GROUND_LAYERS, settings.textures, advance),
        VillageGrid.load(advance),
        bytesOf('Pix.glb').then((bytes) => parsePix(bytes, scene)),
        bytesOf('Mol.glb').then((bytes) => parseModel(new Uint8Array(bytes), scene)),
        loadWorld(),
        loadLeaves(scene, settings.textures === 512 ? 2048 : 4096, advance),
        loadPlants(),
      ]);
    const floorAt = (x: number, z: number): number => grid.floorHeight(x, z) ?? 0;

    const climate = new Climate();
    const plain = RawTexture.CreateRGBATexture(
      new Uint8Array([0, 0, 0, 255]),
      1,
      1,
      scene,
      false,
      false,
      Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    );
    // Materiały postaci z rozdziału 1 oczekują map kosza. Tutaj są one puste.
    const atmosphere = new Atmosphere(plain, plain, [plain, plain]);
    atmosphere.rain = 0;
    atmosphere.isDay = true;

    const light = await DayLight.create(scene, quality, settings);
    const materials = createMaterials(scene, climate, settings, solid, ground, leaves);
    const buildings = new Buildings(
      scene,
      world.budynki,
      materials,
      climate,
      settings.firstLod,
    );
    const waterMaterial = createWaterMaterial(scene, climate);
    const instances = new Instances(scene, world.modele, materials, {
      firstLod: settings.firstLod,
      castsSmall: settings.fullShadows,
    });
    const flora = new Flora(scene, plants, materials.flora, settings.flora);
    const saved = loadGates();
    const gates = new Gates(scene, world.furtki, materials, settings.firstLod, saved);
    for (const gate of gates.all) {
      grid.addStructure(gate.structure);
    }
    const boat = new Boat(scene, world.lodka, materials, settings.firstLod);
    const effects = new Effects(scene, climate, world, settings.particles);
    for (const [index, [from, to]] of world.przewody.entries()) {
      const wire = new Strand(
        `przewód ${String(index)}`,
        scene,
        materials.solid,
        WIRE,
        sagging(from, to, 0.55, 18),
      );
      wire.mesh.alphaIndex = index;
    }
    const sectors = new SectorManager(
      scene,
      { terrain: materials.terrain, water: waterMaterial },
      [buildings.load, instances.load, flora.load, gates.load, boat.load],
    );
    light.casters.push(() => sectors.terrains, buildings.casters, instances.casters);
    light.casters.push(gates.casters, boat.casters);

    const pix = new Character('Pix', pixModel, scene, () => atmosphere, GAME_SCALE.pix);
    for (const mesh of pix.meshes) {
      mesh.receiveShadows = true;
    }
    light.casters.push(() => pix.meshes);

    const pathfinder = new Pathfinder(grid, VILLAGE_SIZE);
    const navigator = new Navigator(pathfinder);
    const start = state.pix ?? START;
    const walker = createWalker(grid, start.x, start.z, start.yaw);
    const mol = new Companion(
      molModel,
      scene,
      () => atmosphere,
      grid,
      pathfinder,
      walker,
    );
    light.casters.push(() => mol.casters);
    let previous = { ...walker };
    const focus = new Vector3(walker.x, walker.y + FOCUS_HEIGHT, walker.z);
    const aspect = (): number => engine.getRenderWidth() / engine.getRenderHeight();
    const rig = new CameraRig(scene, focus, aspect(), BOUNDS);
    const postProcessing = createPostProcessing(scene, rig.camera, quality, rig.view, DAY_LOOK);
    const marker = new TargetMarker(scene);
    const simulation = new FixedStep(1 / 60);

    const pointAt = (point: Point): GroundHit =>
      pickGround(
        rig.view,
        (point.x / canvas.clientWidth) * 2 - 1,
        1 - (point.y / canvas.clientHeight) * 2,
        (x, z) => grid.floorHeight(x, z) ?? PICK_RANGE.lowest,
        PICK_RANGE,
      );

    /** Wstrząs, który cichnie po przejściu z Kosza. Od 1 do 0. */
    let aftershock = 0;
    let steeringAge = 0;
    const interactions = new Interactions();
    gates.addInteractions(
      interactions,
      () => walker,
      ({ plan }) => {
        pathfinder.refresh(plan, GATE_REFRESH);
      },
    );
    const tiles = new InteractionTiles(interactions, {
      choose: (item) => {
        item.perform();
      },
      hold: () => undefined,
    });
    /** Furtka, do której Pix idzie, żeby ją przestawić. */
    let pending: Interactable | undefined;
    const isClose = (item: Interactable): boolean =>
      Math.hypot(item.x - walker.x, item.z - walker.z) <= (item.reach ?? 0);
    const stop = (): void => {
      navigator.cancel();
      marker.hideGoal();
    };
    const showGoal = (isNew: boolean): void => {
      const { goal } = navigator;
      if (goal !== undefined) {
        marker.showGoal(
          { x: goal.x, y: floorAt(goal.x, goal.z), z: goal.z },
          floorNormal(grid, goal.x, goal.z),
          isNew,
        );
      }
    };
    const aim = (point: Point, isNew: boolean): void => {
      steeringAge = 0;
      const hit = pointAt(point);
      pending = isNew ? interactions.pick(hit) : pending;
      if (isNew && pending !== undefined && isClose(pending)) {
        stop();
        pending.perform();
        pending = undefined;
        return;
      }
      if (!isNew && Math.hypot(hit.x - walker.x, hit.z - walker.z) < STEERING_DEAD_ZONE) {
        stop();
        return;
      }
      const route = navigator.goTo(walker, hit);
      const { goal } = navigator;
      const shift = goal === undefined ? Infinity : Math.hypot(goal.x - hit.x, goal.z - hit.z);
      if (route?.exact === true || shift <= TARGET_SNAP) {
        marker.hideRejected();
      } else if (isNew) {
        stop();
        marker.showRejected(hit, true);
        return;
      } else {
        marker.showRejected(hit, false);
      }
      showGoal(isNew);
    };
    const dash = new Dash();
    const startDash = (): void => {
      if (!input.isActive) {
        return;
      }
      const { x, y } = input.direction;
      if (x !== 0 || y !== 0) {
        dash.start(screenToWorld(x, y));
      } else if (navigator.isActive) {
        dash.start({ x: 0, z: 0 });
      } else {
        dash.start({ x: Math.sin(walker.yaw), z: Math.cos(walker.yaw) });
      }
    };
    const resetCamera = (): void => {
      rig.resetZoom();
    };
    const input = new GameInput(canvas, {
      onTarget: (point) => {
        aim(point, true);
      },
      onCancel: stop,
      onZoom: (factor) => {
        rig.zoomBy(factor, aspect());
      },
      onZoomReset: resetCamera,
      onDash: startDash,
    });
    scene.onAfterAnimationsObservable.add(() => {
      const { lift } = dash;
      pix.placeFeet(walker.velocityX, walker.velocityZ, (x, z) => floorAt(x, z) + lift);
    });

    const update = (elapsed: number): void => {
      const isFree = ui.isPlaying;
      input.isActive = isFree;
      if (!isFree && navigator.isActive) {
        stop();
      }
      input.update(elapsed);
      steeringAge += elapsed;
      const keys = input.direction;
      const usesKeyboard = keys.x !== 0 || keys.y !== 0;
      if (usesKeyboard) {
        navigator.cancel();
      } else if (input.held !== undefined && steeringAge >= STEERING_INTERVAL) {
        aim(input.held, false);
      }
      const manual = screenToWorld(keys.x, keys.y);
      const gait = input.isRunning ? PIX_RUN_GAIT : PIX_GAIT;
      if (!isFree) {
        dash.stop();
      }
      const blend = simulation.advance(elapsed, (dt) => {
        previous = { ...walker };
        const way = usesKeyboard ? manual : navigator.steer(walker, dt);
        const isLeap = dash.isActive && !navigator.isActive && !usesKeyboard;
        stepWalker(
          walker,
          isLeap ? dash.direction : way,
          grid,
          pathfinder.obstacles,
          dt,
          dash.isActive ? DASH_GAIT : gait,
        );
        dash.update(dt);
      });
      if (pending !== undefined && isClose(pending)) {
        stop();
        pending.perform();
        pending = undefined;
      }
      if (!navigator.isActive) {
        marker.hideGoal();
        pending = undefined;
      }
      const mix = (from: number, to: number): number => from + (to - from) * blend;
      pix.node.position.set(
        mix(previous.x, walker.x),
        mix(previous.y, walker.y) + dash.lift,
        mix(previous.z, walker.z),
      );
      pix.node.rotation.y = previous.yaw + shortestAngle(previous.yaw, walker.yaw) * blend;
      const speed = Math.hypot(walker.velocityX, walker.velocityZ);
      pix.animate(Math.min(RUN_SPEED, speed), elapsed);

      focus.copyFrom(pix.node.position);
      focus.y += FOCUS_HEIGHT;
      aftershock = Math.max(0, aftershock - elapsed / AFTERSHOCK);
      rig.shake = aftershock ** 1.5 * (isMotionReduced() ? 0.15 : 0.8);
      rig.update(focus, elapsed, aspect(), {
        x: walker.velocityX,
        z: walker.velocityZ,
      });
      climate.time += elapsed;
      climate.focus.copyFrom(rig.focus);
      climate.hero.copyFrom(focus);
      climate.heroFloor = pix.node.position.y;
      climate.viewWidth = rig.view.halfWidth * 2;
      atmosphere.time = climate.time;
      atmosphere.focus.copyFrom(rig.focus);
      atmosphere.hero.copyFrom(focus);
      atmosphere.viewWidth = climate.viewWidth;
      void sectors.update(rig.view);
      mol.update(elapsed, walker, rig.view);
      buildings.update(elapsed, pix.node.position, rig.view);
      instances.update(rig.view);
      gates.update(elapsed, rig.view);
      boat.update(climate, rig.view);
      effects.update(rig.view);
      flora.update(rig.view);
      light.update(rig.view);

      const isRunning = dash.isActive || speed > (WALK_SPEED + RUN_SPEED) / 2;
      ui.setActivity(
        {
          motion: isRunning ? 'run' : speed > STANDING_SPEED ? 'walk' : 'stand',
          isBusy: !isFree,
          isInRain: false,
        },
        elapsed,
      );
      ui.setRunning(input.isRunning);
      ui.setDashWait(dash.wait);
      ui.setTiles(isFree ? tiles.update(walker) : NO_TILES);
      ui.setMap({
        pix: { x: walker.x, y: walker.y, z: walker.z, yaw: walker.yaw },
        goal: undefined,
        medusas: [],
      });
      marker.update(elapsed, climate.time);
      scene.render();
    };

    ui.setPlaces(placesOf(world));
    await sectors.update(rig.view);
    advance(20);
    update(0);
    await scene.whenReadyAsync();
    if (import.meta.env.DEV) {
      Object.assign(window, {
        kernelBakeMap: async () => {
          const { bakeVillageMap } = await import('../../dev/villageMapBaker.js');
          return bakeVillageMap({
            scene,
            rig,
            climate,
            sectors,
            light,
            buildings,
            instances,
            flora,
            gates,
            boat,
            grid,
          });
        },
      });
      Object.assign(window, {
        village: {
          mol,
          scene,
          rig,
          walker,
          grid,
          climate,
          sectors,
          light,
          buildings,
          instances,
          flora,
          gates,
          boat,
          pathfinder,
          navigator,
          world,
        },
      });
    }
    let isPaused = false;
    return {
      update: (elapsed) => {
        if (isPaused) {
          isPaused = false;
          scene.resetLastAnimationTimeFrame();
        }
        update(elapsed);
      },
      pause: () => {
        isPaused = true;
        input.isActive = false;
        ui.setTiles(NO_TILES);
      },
      toggleRun: () => {
        input.isRunLocked = !input.isRunLocked;
      },
      dash: startDash,
      useBattery: () => undefined,
      setLight: (isLight) => {
        postProcessing.setLight(isLight);
      },
      resetCamera,
      save: () => {
        const { x, z, yaw } = walker;
        saveVillage({ pix: { x, z, yaw }, furtki: gates.state });
      },
      arrive: () => {
        aftershock = 1;
        ui.toast('toast.chapter', 'reward');
        ui.toast('toast.chapter2', 'quest');
      },
      dispose: () => {
        input.dispose();
        scene.dispose();
        forgetModels();
      },
    };
  } catch (error) {
    scene.dispose();
    throw error;
  }
}

/** Miejsca podpisane na mapie i ich identyfikatory w swiat.json. */
const MAP_PLACES = {
  cabinet: 'miejsce-szafa',
  linden: 'miejsce-lipa',
  well: 'miejsce-dane',
  inn: 'miejsce-gospoda',
  shop: 'miejsce-sklep',
  mill: 'miejsce-mlyn',
  echo: 'miejsce-dom_echo',
  pier: 'miejsce-pomost',
  bakery: 'budynek-A',
} as const satisfies Partial<Record<PlaceId, string>>;

function placesOf({ miejsca, budynki }: VillageWorld): MapPlaces {
  const all = [...miejsca, ...budynki];
  const places: Partial<Record<PlaceId, MapPoint>> = {};
  for (const [place, id] of Object.entries(MAP_PLACES) as [PlaceId, string][]) {
    const spot = all.find((other) => other.id === id);
    if (spot !== undefined) {
      places[place] = { x: spot.x, y: spot.y, z: spot.z };
    }
  }
  const [west, east] = ['miejsce-most_zachod', 'miejsce-most_wschod'].map((id) =>
    all.find((other) => other.id === id),
  );
  if (west !== undefined && east !== undefined) {
    places.bridge = {
      x: (west.x + east.x) / 2,
      y: west.y,
      z: (west.z + east.z) / 2,
    };
  }
  return places;
}

/** Kierunek prostopadły do ziemi, potrzebny do ułożenia znacznika na zboczu. */
function floorNormal(grid: WalkGrid, x: number, z: number): Vector3 {
  const step = 0.2;
  const here = grid.floorHeight(x, z) ?? 0;
  const at = (dx: number, dz: number): number => grid.floorHeight(x + dx, z + dz) ?? here;
  return new Vector3(
    at(-step, 0) - at(step, 0),
    2 * step,
    at(0, -step) - at(0, step),
  ).normalize();
}
