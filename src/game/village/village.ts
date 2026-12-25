import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { ISmartArrayLike } from '@babylonjs/core/Misc/smartArray.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Atmosphere } from '../atmosphere.js';
import { CameraRig, type WorldBounds } from '../cameraRig.js';
import { Character } from '../character.js';
import { Dash, DASH_GAIT } from '../dash.js';
import { WorldClock } from '../daytime/worldClock.js';
import { downloadModels, parseModel, parsePix } from '../files.js';
import { FixedStep } from '../fixedStep.js';
import type { Game } from '../game.js';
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
import { PixBody } from '../pixBody.js';
import { markPoint } from '../view.js';
import { Navigator } from '../navigator.js';
import { Pathfinder, WALK_CLEARANCE } from '../pathfinder.js';
import { HOME_LIGHTS } from '../home/homeLights.js';
import { createPostProcessing } from '../postprocess.js';
import type { Quality } from '../quality.js';
import type { StoryState } from '../story/state.js';
import { TargetMarker } from '../targetMarker.js';
import { InteractionTiles, NO_TILES } from '../tiles.js';
import { Interactions, type Interactable } from '../interactions.js';
import { Boat } from './boat.js';
import { Props } from './life/props.js';
import { VillageStage } from './life/stage.js';
import { Zoo } from './animals/zoo.js';
import type { Surroundings } from './animals/creature.js';
import { VillageLife } from './life/villageLife.js';
import { KNOCK_DOORS, Moments } from './life/moments.js';
import { VillageOwl } from './life/villageOwl.js';
import type { LifeWorld, VillageUi } from './life/world.js';
import { Buildings } from './buildings.js';
import { loadLongLeg } from '../npc/molLegs.js';
import { Companion } from './companion.js';
import { Climate, WATER_LEVEL } from './climate.js';
import { DAY_LOOK, DayLight, lookOf } from './dayLight.js';
import { Effects } from './effects.js';
import { Gates } from './gates.js';
import { Interior, InteriorPlan, Interiors, loadInteriors } from './interiors.js';
import { createGroundMap } from './groundMap.js';
import { boatLamps, Lamps } from './lamps.js';
import { lanternLamps, postsOf, softenLamps, Villagers } from './villagers.js';
import { loadDawn, loadGates, loadLife, saveVillage, shareStory, START } from './save.js';
import { launch } from '../../launch.js';
import { returnToBin } from '../chapter.js';
import { VillageBag } from './villageBag.js';
import { sagging, Strand } from './strand.js';
import { Flora, loadPlants } from './flora.js';
import { Instances } from './instances.js';
import { createMaterials, loadLeaves } from './materials.js';
import { SectorManager } from './sectors.js';
import { GROUND_LAYERS, loadLayers, SOLID_LAYERS } from './textures.js';
import { forgetModels } from './villageGlb.js';
import { spendBattery } from '../health.js';
import { frameQueue, jobs } from './villageLoader.js';
import { VillageGrid, WALK_ORIGIN, WALK_SIZE } from './villageGrid.js';
import { VILLAGE_PROFILES } from './villageQuality.js';
import { createWaterMaterial } from './waterMaterial.js';
import { WaterMirror } from './waterMirror.js';
import { loadWorld, type VillageWorld } from './world.js';
import type { MapPlaces, MapPoint, PlaceId } from '../../ui/map/mapState.js';
import { isMotionReduced } from '../../ui/motion.js';

const PIX_HEIGHT = 1.1 * GAME_SCALE.pix;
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
/** Metry od Pixa, w których korony odsłaniają mieszkańca wsi. */
const GUEST_REACH = 14;
/** Z tej odległości Pix handluje z Hex przez ladę. */
const TRADE_REACH = 3.6;
/** Czas gaśnięcia ekranu przed powrotem do Kosza w milisekundach. */
const PASSAGE_TIME = 700;
/** Miedziany przewód między słupami. */
const WIRE = { layer: 'metal', tint: [0.95, 0.5, 0.3], radius: 0.016 } as const;

/** Rozdział 2, „Pierwszy oddech”: letnia wieś nad jeziorem. */
export async function createVillage(
  engine: AbstractEngine,
  canvas: HTMLCanvasElement,
  quality: Quality,
  state: StoryState,
  ui: VillageUi,
  onProgress: (fraction: number) => void,
): Promise<Game> {
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.skipPointerMovePicking = true;
  const settings = VILLAGE_PROFILES[quality.profile];

  try {
    let done = 0;
    const steps = (SOLID_LAYERS.length + GROUND_LAYERS.length) * 2 + 9 + 2 + 20;
    const advance = (count = 1): void => {
      done += count;
      onProgress(Math.min(1, done / steps));
    };
    const bytesOf = downloadModels([quality.pix, quality.mol], () => undefined);
    const [solid, ground, grid, pixModel, molModel, world, leaves, plants, rooms] =
      await Promise.all([
        loadLayers(scene, 'bryly', SOLID_LAYERS, settings.textures, advance),
        loadLayers(scene, 'teren', GROUND_LAYERS, settings.textures, advance),
        VillageGrid.load(advance),
        bytesOf(quality.pix).then((bytes) => parsePix(bytes, scene)),
        bytesOf(quality.mol).then((bytes) => parseModel(new Uint8Array(bytes), scene)),
        loadWorld(),
        loadLeaves(scene, settings.textures === 512 ? 2048 : 4096, advance),
        loadPlants(),
        loadInteriors(),
      ]);
    const interiorPlans = world.budynki
      .filter(({ id }) => id in rooms)
      .map((plan) => new InteriorPlan(plan, rooms));
    for (const { solids } of interiorPlans) {
      grid.carve(solids);
    }
    const floorAt = (x: number, z: number): number => grid.floorHeight(x, z) ?? 0;

    const clock = new WorldClock(loadDawn());
    const climate = new Climate();
    climate.setHour(clock.hour);
    const { lantern, beam } = boatLamps(world);
    const lamps = new Lamps(scene, world, [lantern, beam, ...lanternLamps(world, grid)]);
    lamps.update(climate.sky);
    climate.maps = {
      cells: lamps.cells,
      lamps: lamps.data,
      ground: createGroundMap(
        scene,
        grid,
        world.budynki.map(({ interior }) => interior),
      ),
    };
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

    const light = await DayLight.create(scene, quality, settings, climate.sky);
    const materials = createMaterials(scene, climate, settings, solid, ground, leaves);
    const buildings = new Buildings(
      scene,
      world.budynki,
      materials,
      climate,
      settings.firstLod,
    );
    const { ratio, every } = settings.mirror;
    const mirror = ratio > 0 ? new WaterMirror(scene, grid, ratio, every) : undefined;
    const waterMaterial = createWaterMaterial(scene, climate, mirror);
    const instances = new Instances(scene, world.modele, materials, {
      firstLod: settings.firstLod,
      castsSmall: settings.fullShadows,
      density: settings.flora,
    });
    const flora = new Flora(scene, plants, materials.flora, settings.flora);
    const saved = loadGates();
    const gates = new Gates(scene, world.furtki, materials, settings.firstLod, saved);
    for (const gate of gates.all) {
      grid.addStructure(gate.structure);
    }
    const interiors = new Interiors(
      interiorPlans.map((plan) => new Interior(plan, scene, materials, settings.firstLod)),
      world.budynki,
    );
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
      [buildings.load, interiors.load, instances.load, flora.load, gates.load, boat.load],
    );
    light.casters.push(() => sectors.terrains, buildings.casters, instances.casters);
    light.casters.push(gates.casters, boat.casters, interiors.casters);

    const pix = new Character('Pix', pixModel, scene, () => atmosphere, GAME_SCALE.pix);
    for (const mesh of pix.meshes) {
      mesh.receiveShadows = true;
    }
    light.casters.push(() => pix.meshes);
    const body = new PixBody(pix, scene, () => atmosphere);
    let silhouetteNight = -1;

    const pathfinder = new Pathfinder(grid, WALK_SIZE, WALK_CLEARANCE, WALK_ORIGIN);
    const navigator = new Navigator(pathfinder);
    const start = state.pix ?? START;
    // Po rozbudowie domów dawne miejsce z zapisu może leżeć w meblu albo w ścianie.
    const free = freePlace(grid, buildings, start);
    const walker = createWalker(grid, free.x, free.z, start.yaw);
    const mol = new Companion(
      molModel,
      scene,
      () => atmosphere,
      grid,
      pathfinder,
      walker,
    );
    light.casters.push(() => mol.casters);
    if (state.arc.legs.isDone) {
      try {
        mol.wearLongLegs(await loadLongLeg(scene, () => atmosphere, quality.name === 'low'));
      } catch (error) {
        // Bez pliku nóg Patch idzie na starych. Rozdział działa dalej.
        console.error('Nie udało się założyć Patchowi nowych nóg.', error);
      }
    }
    // Echo, handlarka i karczmarz. Pobierają się dopiero, gdy Pix jest w pobliżu.
    const villagers = new Villagers(scene, quality.name, grid, world, atmosphere);
    const cast = villagers.preload();
    light.casters.push(() => villagers.casters);
    mirror?.sources.push(() => villagers.casters);
    pathfinder.setObstacles(villagers.obstacles);
    mirror?.sources.push(buildings.casters, instances.casters, boat.casters);
    mirror?.sources.push(instances.leafDepths);
    mirror?.sources.push(
      () => pix.meshes,
      () => mol.casters,
    );
    const props = new Props(scene);
    await props.load(materials.room);
    light.casters.push(props.casters);
    let previous = { ...walker };
    const focus = new Vector3(walker.x, walker.y + FOCUS_HEIGHT, walker.z);
    const aspect = (): number => engine.getRenderWidth() / engine.getRenderHeight();
    const rig = new CameraRig(scene, focus, aspect(), BOUNDS);
    const look = lookOf(climate.sky, DAY_LOOK);
    const postProcessing = createPostProcessing(
      scene,
      rig.camera,
      quality,
      rig.view,
      look,
    );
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
    /** Pierwsze przyjście z Kosza. Tylko wtedy pojawia się nazwa rozdziału. */
    const isFirstVisit = clock.dawn.isStarted && !clock.dawn.isCompleted && clock.dawn.elapsed < 1;
    let isLeaving = false;
    const lifeState = loadLife();
    const save = (): void => {
      const { x, z, yaw } = life.savedSpot ?? walker;
      saveVillage({ pix: { x, z, yaw }, furtki: gates.state, zycie: lifeState }, clock.dawn);
      if (!isLeaving) {
        shareStory(state);
      }
    };
    await body.apply(lifeState.body);
    const stage = new VillageStage(walker, pix, rig, props, navigator);
    const lifeWorld: LifeWorld = { scene, grid, pathfinder, materials, climate, clock, interiors, interactions, stage, state, life: lifeState, ui, save, aspect };
    const life: VillageLife = new VillageLife(
      lifeWorld,
      mol,
      body,
      boat,
      new Moments(
        lifeWorld,
        mol,
        gates,
        ({ plan }) => {
          pathfinder.refresh(plan, GATE_REFRESH);
        },
        world.budynki
          .filter(({ id }) => KNOCK_DOORS.some((door) => door === id))
          .flatMap(({ id, doors, floor, yaw }) => doors.slice(0, 1).map((door) => ({
            id, ...door, y: floor, yaw: (yaw * Math.PI) / 180,
            shut: (isShut) => {
              buildings.shut(id, isShut);
            },
          }))),
      ),
    );
    const around: Surroundings = {
      floor: floorAt,
      clearance: (x, z) => grid.clearance(x, z),
      water: WATER_LEVEL,
      hour: clock.hour,
      night: climate.sky.nightFactor,
      time: 0,
      pix: { x: walker.x, y: walker.y, z: walker.z, speed: 0 },
      boat: { x: 0, z: 0, speed: 0 },
      bait: undefined,
      ripple: (x, z, size, power) => {
        life.ripples.add(x, z, size, 1.5, power);
      },
      random: Math.random,
    };
    const owl = new VillageOwl(lifeWorld, life.sailing, () => atmosphere, quality.name === 'low', (x, z) => buildings.at(x, z) !== undefined);
    light.casters.push(() => owl.meshes);
    const zoo = await Zoo.load(scene, materials.room, around);
    life.zoo = zoo;
    light.casters.push(zoo.casters);
    const merchant = postsOf(world).find(({ id }) => id === 'merchant');
    ui.bag = new VillageBag({
      state,
      ui,
      save,
      shop: lifeState.shop,
      isAtTrader: () =>
        merchant !== undefined && Math.hypot(merchant.x - walker.x, merchant.z - walker.z) < TRADE_REACH,
    });
    // Do Kosza wraca się tylko przejściem, którym Pix i Patch z niego uciekli.
    const cabinet = world.miejsca.find(({ id }) => id === MAP_PLACES.cabinet);
    if (cabinet !== undefined) {
      interactions.add({
        id: 'passage',
        kind: 'door',
        subject: { id: 'passage', name: 'name.passage' },
        x: cabinet.x,
        y: floorAt(cabinet.x, cabinet.z) + 1,
        z: cabinet.z,
        pickRadius: 1.4,
        reach: 3.2,
        label: () => (state.escaped ? 'chapter.back' : undefined),
        perform: () => {
          if (!isLeaving) {
            save();
            isLeaving = true;
            aftershock = 1;
            ui.leave();
            ui.setBlackout(true);
            window.setTimeout(() => {
              returnToBin(state);
              launch('continue');
            }, PASSAGE_TIME);
          }
        },
      });
    }
    const tiles = new InteractionTiles(interactions, {
      choose: (item) => {
        approach(item);
      },
      hold: () => undefined,
    });
    /** Furtka, do której Pix idzie, żeby ją przestawić. */
    let pending: Interactable | undefined;
    const isClose = ({ x, z, reach = 0, approach: spot }: Interactable): boolean =>
      spot === undefined
        ? Math.hypot(x - walker.x, z - walker.z) <= reach
        : Math.hypot(spot.x - walker.x, spot.z - walker.z) <= APPROACHED;
    /** Prowadzi Pixa na miejsce, z którego da się coś zrobić, i dopiero tam to robi. */
    const approach = (item: Interactable): void => {
      if (isClose(item)) {
        stop();
        item.perform();
        return;
      }
      if (navigator.goTo(walker, item.approach ?? item) !== undefined) {
        pending = item;
        showGoal(true);
      }
    };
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
      // Kliknięcie w świat tylko prowadzi Pixa. Akcje wybiera się z kafelków na dole ekranu.
      pending = isNew ? undefined : pending;
      if (!isNew && Math.hypot(hit.x - walker.x, hit.z - walker.z) < STEERING_DEAD_ZONE) {
        stop();
        return;
      }
      const route = navigator.goTo(walker, hit);
      const { goal } = navigator;
      const shift =
        goal === undefined ? Infinity : Math.hypot(goal.x - hit.x, goal.z - hit.z);
      if (route?.exact === true || shift <= TARGET_SNAP) {
        marker.hideRejected();
      } else if (isNew) {
        // W meblu albo postaci nie da się stanąć, więc Pix podchodzi obok i nic więcej nie robi.
        const item = interactions.pick(hit);
        const beside = item === undefined ? undefined : navigator.goTo(walker, item.approach ?? item);
        if (beside === undefined) {
          stop();
          marker.showRejected(hit, true);
          return;
        }
        marker.hideRejected();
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
      const lift = dash.lift + stage.puppet.lift;
      pix.placeFeet(walker.velocityX, walker.velocityZ, (x, z) => stage.footing?.(x, z) ?? floorAt(x, z) + lift);
    });

    // Silnik sprawdza gotowość każdej siatki, także ukrytej. We wsi jest ich ponad tysiąc, a widać około
    // stu, więc dostaje od razu listę włączonych.
    const candidates: ISmartArrayLike<AbstractMesh> = { data: [], length: 0 };
    scene.getActiveMeshCandidates = () => {
      candidates.length = 0;
      for (const mesh of scene.meshes) {
        if (mesh.isEnabled()) {
          candidates.data[candidates.length++] = mesh;
        }
      }
      return candidates;
    };
    let wasBusy = false;
    let isFetching = false;
    /** Tylko w trybie deweloperskim: szybki przebieg reguł bez rysowania. */
    let isBlind = false;
    const update = (elapsed: number): void => {
      const isFree = ui.isPlaying && !stage.isBusy;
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
      const base = input.isRunning ? PIX_RUN_GAIT : PIX_GAIT;
      const gait = { ...base, speed: base.speed * life.workshop.pace };
      if (!isFree) {
        dash.stop();
      }
      const blend = stage.isBusy ? 1 : simulation.advance(elapsed, (dt) => {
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
      life.update(elapsed);
      if (stage.isBusy) {
        previous = { ...walker };
      }
      if (pending !== undefined && (isClose(pending) || (!navigator.isActive && isBeside(pending, walker)))) {
        const item = pending;
        pending = undefined;
        stop();
        item.perform();
      }
      if (!navigator.isActive) {
        marker.hideGoal();
        pending = undefined;
      }
      const mix = (from: number, to: number): number => from + (to - from) * blend;
      pix.node.position.set(
        mix(previous.x, walker.x),
        mix(previous.y, walker.y) + dash.lift + stage.puppet.lift,
        mix(previous.z, walker.z),
      );
      pix.node.rotation.y =
        previous.yaw + shortestAngle(previous.yaw, walker.yaw) * blend;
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
      clock.update(elapsed, isFree);
      climate.setHour(clock.hour);
      life.sailing.shine(lantern, beam);
      lamps.follow();
      lamps.update(climate.sky);
      lamps.gather(focus, atmosphere.homeLights, atmosphere.homeColours, HOME_LIGHTS - 1);
      softenLamps(atmosphere, pix.node.position, PIX_HEIGHT);
      glowOfPix(
        pix.node.position,
        pix.node.rotation.y,
        climate.sky.nightFactor,
        atmosphere,
      );
      postProcessing.setLook(lookOf(climate.sky, look));
      if (Math.abs(climate.sky.nightFactor - silhouetteNight) > 0.02) {
        silhouetteNight = climate.sky.nightFactor;
        pix.setSilhouette(4.2 - 2.6 * silhouetteNight, 0.55);
      }
      climate.focus.copyFrom(rig.focus);
      climate.hero.copyFrom(focus);
      climate.heroFloor = pix.node.position.y;
      climate.viewWidth = rig.view.halfWidth * 2;
      climate.setPixelSize(
        climate.viewWidth / (engine.getRenderWidth() * postProcessing.baseScale),
      );
      climate.samples = postProcessing.state.samples;
      postProcessing.calm = climate.calm;
      climate.friend.copyFrom(mol.position);
      climate.guest.set(1e4, 0, 1e4);
      let nearest = GUEST_REACH;
      for (const { node } of villagers.actors) {
        const distance = Vector3.Distance(node.position, pix.node.position);
        if (distance < nearest) {
          nearest = distance;
          climate.guest.copyFrom(node.position);
        }
      }
      atmosphere.time = climate.time;
      atmosphere.focus.copyFrom(rig.focus);
      atmosphere.hero.copyFrom(focus);
      atmosphere.viewWidth = climate.viewWidth;
      frameQueue.update();
      void sectors.update(rig.view);
      // Gdy nic pilnego nie czeka, dobierają się pozostałe warianty modeli, po jednym naraz.
      if (!isFetching && sectors.isSettled && frameQueue.length === 0) {
        const next = instances.prefetch() ?? buildings.prefetch();
        if (next !== undefined) {
          isFetching = true;
          void next.finally(() => {
            isFetching = false;
          });
        }
      }
      mol.update(elapsed, walker, rig.view);
      villagers.update(
        elapsed,
        pix.node.position,
        rig.view,
        engine.getRenderHeight(),
        atmosphere,
        climate,
        lamps,
      );
      buildings.update(elapsed, pix.node.position, rig.view, climate.shade);
      for (const interior of interiors.all) {
        interior.update(buildings.openness(interior.plan.house), climate.pixelSize);
      }
      around.hour = clock.hour;
      around.night = climate.sky.nightFactor;
      around.time = climate.time;
      Object.assign(around.pix, { x: walker.x, y: walker.y, z: walker.z, speed: Math.hypot(walker.velocityX, walker.velocityZ) });
      Object.assign(around.boat, { x: life.sailing.motion.x, z: life.sailing.motion.z, speed: Math.abs(life.sailing.motion.speed) });
      around.bait = life.angling.bait;
      owl.update(elapsed, rig.view, engine.getRenderHeight());
      zoo.update(elapsed, around, rig.view, climate.pixelSize, settings.firstLod);
      instances.update(elapsed, rig.view, climate.pixelSize, climate.shade);
      gates.update(elapsed, rig.view);
      boat.update(climate, rig.view);
      // Znacznik na mapie przeskakuje co kilka metrów, żeby nie przebudowywać listy w każdej klatce.
      if (Math.hypot(boatAt.x - life.sailing.motion.x, boatAt.z - life.sailing.motion.z) > 3) {
        boatAt = { x: life.sailing.motion.x, z: life.sailing.motion.z };
        showBoat();
      }
      effects.update(rig.view);
      flora.update(rig.view, climate);
      light.update(rig.view, climate.sky);
      mirror?.update(rig.view);

      const isRunning = dash.isActive || speed > (WALK_SPEED + RUN_SPEED) / 2;
      ui.setActivity(
        {
          motion: isRunning ? 'run' : speed > STANDING_SPEED ? 'walk' : 'stand',
          isBusy: !isFree,
          isInRain: false,
        },
        elapsed,
      );
      if (stage.isBusy !== wasBusy) {
        wasBusy = stage.isBusy;
        ui.setStage(wasBusy);
      }
      ui.setRunning(input.isRunning);
      ui.setDashWait(dash.wait);
      ui.setTiles(isFree ? tiles.update(walker) : NO_TILES);
      ui.setMap({
        pix: { x: walker.x, y: walker.y, z: walker.z, yaw: walker.yaw },
        goal: undefined,
        medusas: [],
        floor: floorAt,
      });
      ui.showWaypoint(isFree ? (spot) => markPoint(rig.view, walker, spot) : undefined);
      marker.update(elapsed, climate.time);
      if (!isBlind) {
        scene.render();
      }
    };

    const places = placesOf(world);
    const showBoat = (): void => {
      const { x, z } = life.sailing.motion;
      ui.setPlaces({ ...places, boat: { x, y: WATER_LEVEL, z } });
    };
    showBoat();
    let boatAt = { x: life.sailing.motion.x, z: life.sailing.motion.z };
    await sectors.update(rig.view);
    advance(20);
    update(0);
    // Przy szafie nie ma wody, więc jej shader powstaje tutaj, a nie dopiero nad strumieniem.
    const drop = new Mesh('próba wody', scene);
    await Promise.all([
      scene.whenReadyAsync(),
      waterMaterial.forceCompilationAsync(drop),
      cast,
    ]);
    drop.dispose();
    if (lifeState.boat.mooring !== 'pier') {
      await boat.summon();
    }
    life.employ(villagers);
    life.sailing.resume();
    villagers.rehearse(pix.node.position, () => {
      update(0);
    });
    frameQueue.isPaced = true;
    if (import.meta.env.DEV || import.meta.env.MODE === 'bench') {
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
            lamps,
            postProcessing,
          });
        },
      });
      Object.assign(window, {
        village: {
          /** Przesuwa grę o podany czas od razu. `onStep` dostaje sekundy od początku. */
          advance: (seconds: number, onStep?: (time: number) => void, isDrawn = false, rate = 30) => {
            isBlind = !isDrawn;
            for (let time = 0; time < seconds; time += 1 / rate) {
              update(1 / rate);
              onStep?.(time);
            }
            isBlind = false;
          },
          /** Ta sama droga co kliknięcie: Pix idzie na miejsce i dopiero tam zaczyna. */
          act: (id: string) => {
            const item = interactions.get(id);
            const label = item?.label?.();
            if (item !== undefined && label !== undefined) {
              approach(item);
            }
            return label;
          },
          interactions,
          zoo,
          owl,
          around,
          mol,
          life,
          lifeState,
          stage,
          state,
          ui,
          villagers,
          interiors,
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
          clock,
          lamps,
          mirror,
          postProcessing,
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
      useBattery: () => {
        if (spendBattery(state, ui)) {
          save();
        }
      },
      inspect: () => ({
        scene,
        postProcessing,
        lod: () =>
          `przedmioty ${String(instances.level)}, domy ${String(buildings.level)}, kępy ${String(flora.count)}`,
      }),
      setDetail: (detail, scale) => {
        postProcessing.setDetail(detail, scale);
      },
      resetCamera,
      save,
      arrive: () => {
        aftershock = 1;
        if (isFirstVisit) {
          ui.toast('toast.chapter', 'reward');
          ui.toast('toast.chapter2', 'quest');
        }
      },
      dispose: () => {
        input.dispose();
        life.dispose();
        scene.dispose();
        forgetModels();
        jobs.stop();
        frameQueue.clear();
      },
    };
  } catch (error) {
    scene.dispose();
    jobs.stop();
    frameQueue.clear();
    throw error;
  }
}

/** Z tej odległości od punktu podejścia Pix zaczyna czynność. */
const APPROACHED = 0.3;

/** Trasa kończy się czasem tuż przed punktem podejścia, bo wymaga większego odstępu od mebli. */
const isBeside = ({ approach }: Interactable, { x, z }: { x: number; z: number }): boolean =>
  approach !== undefined && Math.hypot(approach.x - x, approach.z - z) < 0.95;

/** Najbliższe wolne miejsce, w tym samym domu albo poza domami, tak jak w zapisie. */
function freePlace(grid: VillageGrid, buildings: Buildings, { x, z }: { x: number; z: number }): { x: number; z: number } {
  const house = buildings.at(x, z)?.id;
  for (let radius = 0; radius < 12; radius += 0.25) {
    for (let k = 0; k < (radius === 0 ? 1 : 24); k++) {
      const spot = { x: x + Math.sin((k / 24) * 2 * Math.PI) * radius, z: z + Math.cos((k / 24) * 2 * Math.PI) * radius };
      if (grid.clearance(spot.x, spot.z) > 0.66 && (buildings.at(spot.x, spot.z)?.id === house || radius > 6)) {
        return spot;
      }
    }
  }
  return { x, z };
}

/** Miejsca podpisane na mapie i ich identyfikatory w swiat.json. */
const MAP_PLACES = {
  cabinet: 'miejsce-szafa',
  linden: 'miejsce-lipa',
  well: 'miejsce-dane',
  inn: 'miejsce-gospoda',
  shop: 'miejsce-sklep',
  workshop: 'miejsce-pracownia',
  farm: 'budynek-C',
  mill: 'miejsce-mlyn',
  echo: 'miejsce-dom_echo',
  pier: 'miejsce-pomost',
  bakery: 'budynek-A',
  island: 'miejsce-wyspa',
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

/** Po zmroku oczy i rdzeń Pixa delikatnie oświetlają jego obudowę. Zajmuje pierwsze wolne miejsce. */
function glowOfPix(
  { x, y, z }: Vector3,
  yaw: number,
  night: number,
  { homeLights, homeColours }: Atmosphere,
): void {
  homeLights[(HOME_LIGHTS - 1) * 4 + 3] = 0;
  if (night <= 0) {
    return;
  }
  let slot = 0;
  while (slot < HOME_LIGHTS - 1 && (homeLights[slot * 4 + 3] ?? 0) > 0) {
    slot++;
  }
  const at = [x + Math.sin(yaw) * 0.5, y + 0.95, z + Math.cos(yaw) * 0.5, 1.1];
  homeLights.set(at, slot * 4);
  homeColours.set([0.02 * night, 0.17 * night, 0.18 * night], slot * 4);
}
