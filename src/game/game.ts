import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Vector3, type Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Atmosphere } from './atmosphere.js';
import { Director } from './animation/director.js';
import { stepTo, type Puppet } from './animation/script.js';
import { CameraRig } from './cameraRig.js';
import { caveByDoorway, enterCave } from './caveVisit.js';
import { Character } from './character.js';
import { addDeviceInteractions } from './devices/deviceInteractions.js';
import { addDeviceCollisions, Devices } from './devices/devices.js';
import { DeviceDesk, type VendingId } from './devices/ledger.js';
import { loadLayout, loadZones } from './files.js';
import { FixedStep } from './fixedStep.js';
import { loadGameModels } from './gameModels.js';
import { pickGround, type GroundHit } from './groundPick.js';
import { GameInput, type Point } from './input.js';
import { GAME_SCALE } from './gameScale.js';
import { shineHome } from './home/homeLights.js';
import { HomeLife } from './home/homeLife.js';
import { HomeRoom } from './home/homeRoom.js';
import { Workstation } from './home/workstation.js';
import { Interactions, type Interactable } from './interactions.js';
import { isInsideCave, readCaves, readLocalLights } from './layout.js';
import { Lighting } from './lighting.js';
import { warmUp } from './warmUp.js';
import {
  createWalker,
  PIX_GAIT,
  PIX_RADIUS,
  PIX_RUN_GAIT,
  screenToWorld,
  shortestAngle,
  stepWalker,
  type Vec2,
} from './movement.js';
import type { NavGrid } from './navGrid.js';
import { Navigator } from './navigator.js';
import { Pathfinder } from './pathfinder.js';
import { CONTAINER, MOL } from './population.config.js';
import { Population, resolvePlacement } from './population.js';
import { createPostProcessing } from './postprocess.js';
import { RestoreContainer } from './props/restoreContainer.js';
import type { Quality } from './quality.js';
import { Rain } from './rain.js';
import { Reflections } from './reflections.js';
import { ScrapField } from './scrap/scrapField.js';
import { PLACES } from './story/places.js';
import type { StoryState } from './story/state.js';
import { Story } from './story/story.js';
import { StoryProps } from './story/storyProps.js';
import type { StoryUi } from './story/storyUi.js';
import type { SurfaceMap } from './surfaceMap.js';
import { TargetMarker } from './targetMarker.js';
import { floorHalfDepth, planeOffset } from './view.js';
import { BinWorld, createNavGrid } from './world.js';
import type { GoalMark, Prompt } from '../ui/hud.js';
import type { MapPlaces, MapState } from '../ui/map/mapState.js';

/** Punkt, na który patrzy kamera, jest na wysokości tułowia. */
const FOCUS_HEIGHT = 0.5 * GAME_SCALE.pix;
/** Najkrótszy odstęp między wyznaczeniami trasy podczas prowadzenia, w sekundach. */
const STEERING_INTERVAL = 0.1;
/** Bliżej Pixa niż ta odległość prowadzenie go nie rusza, więc nie drepcze w miejscu. */
const STEERING_DEAD_ZONE = 0.25;
/** Najdalej z tej odległości Pix wykona akcję, gdy przeszkoda nie pozwoliła mu podejść bliżej. */
const ACTION_REACH = 1 * GAME_SCALE.pix;
/** Tyle metrów może dzielić cel od kliknięcia, gdy kliknięto tuż przy przeszkodzie. */
const TARGET_SNAP = 0.5;
/** Tyle razy Pix podchodzi od nowa, gdy cel tymczasem odszedł. */
const RETRIES = 3;
/** Najwięcej przycisków akcji widocznych naraz. */
const MOST_PROMPTS = 4;

/** Promień w metrach, w którym otwarcie kontenera zmienia przejścia. */
const CONTAINER_REFRESH = 7;

/** Szerokość łagodnego brzegu podłogi w teksturze dla shaderów, w komórkach po 20 cm. */
const EDGE_CELLS = 2;

export interface Game {
  update: (elapsed: number) => void;
  /** Wstrzymuje świat pod pełnoekranowym interfejsem. Wznawia go następne `update`. */
  pause: () => void;
  toggleRun: () => void;
  save: () => void;
  dispose: () => void;
}

/** Część interfejsu, którą gra odświeża w każdej klatce. */
export interface GameScreen extends StoryUi {
  /** Gracz steruje Pixem: nie ma otwartego menu ani okna. */
  readonly isPlaying: boolean;
  readonly hasStarted: boolean;
  setRunning(isOn: boolean): void;
  setPrompts(prompts: readonly Prompt[]): void;
  setGoal(goal: GoalMark | undefined): void;
  /** Podaje raz stałe miejsca, które podpisuje duża mapa. */
  setPlaces(places: MapPlaces): void;
  setMap(state: MapState): void;
}

export async function createGame(
  engine: AbstractEngine,
  canvas: HTMLCanvasElement,
  quality: Quality,
  state: StoryState,
  ui: GameScreen,
  onProgress: (fraction: number) => void,
): Promise<Game> {
  const scene = new Scene(engine);
  // Układ glTF i współrzędne z The_Bin_layout.json są prawoskrętne.
  scene.useRightHandedSystem = true;
  scene.skipPointerMovePicking = true;

  try {
    const [layout, zones, models] = await Promise.all([
      loadLayout(),
      loadZones(),
      loadGameModels(scene, quality, onProgress),
    ]);

    const mapSize = layout.grid.size_uv[0];
    const grid = createNavGrid(models.collision, mapSize, zones);
    models.collision.dispose();
    const floorAt = (x: number, z: number): number => grid.floorHeight(x, z) ?? 0;
    const caves = readCaves(layout);
    const world = new BinWorld(models.map, models.mapCopies, caves);
    const surfaceHeight = (x: number, z: number): number => world.surface.height(x, z);
    const reflections = new Reflections(scene, quality);
    reflections.addMap(world.inView);

    // Materiały postaci i kontenera czytają stan otoczenia, który powstaje dopiero poniżej.
    const ambience: { current?: Atmosphere } = {};
    const scrap = new ScrapField(models.theBin, zones, scene, () => ambience.current);
    for (const mesh of scrap.surfaces) {
      world.addSurface(mesh);
    }
    reflections.addMap(scrap.inView);
    const container = new RestoreContainer(
      models.container,
      models.restoreModule,
      scene,
      () => ambience.current,
      resolvePlacement(layout, grid, CONTAINER),
      {
        onCollisionChange: () => {
          pathfinder.refresh(container.shape.structure, CONTAINER_REFRESH);
        },
        onLampsOn: (light) => {
          lighting.addSource(light);
        },
      },
    );
    for (const mesh of container.shell) {
      world.addSurface(mesh);
    }
    grid.addStructure(container.shape.structure);
    const deviceDesk = new DeviceDesk(state.devices, () => {
      story.save();
    });
    const devices = new Devices(models.theBin, scene, () => ambience.current, grid, deviceDesk);
    addDeviceCollisions(grid);
    for (const mesh of devices.surfaces) {
      world.addSurface(mesh);
    }
    const desk = new Workstation(models.workstation, scene, () => ambience.current);
    grid.addStructure(desk.structure);
    desk.screen.setPlan(mapSize, (x, z) => grid.floorHeight(x, z) !== undefined);
    const homeRoom = new HomeRoom(models.home, scene, () => ambience.current);
    homeRoom.addTo(grid);
    const props = new StoryProps(scene, () => ambience.current, grid);

    const population = new Population(
      models.population,
      scene,
      () => ambience.current,
      layout,
      caves,
      grid,
      surfaceHeight,
      PIX_RADIUS,
      desk,
      homeRoom.catClips,
    );
    const pathfinder = new Pathfinder(grid, mapSize);
    pathfinder.setObstacles(population.fixed);
    let moving = population.moving;
    pathfinder.setMoving(moving);
    const navigator = new Navigator(pathfinder);
    const interactions = new Interactions();

    const atmosphere = new Atmosphere(
      world.spill,
      createSurfaceTexture(scene, world.surface, grid),
      reflections.mirrors,
    );
    ambience.current = atmosphere;
    world.show(atmosphere);
    const lighting = await Lighting.create(scene, quality, readLocalLights(layout), [
      world.inView,
      scrap.inView,
    ]);

    const pix = new Character('Pix', models.pix, scene, () => atmosphere, GAME_SCALE.pix);
    for (const { meshes } of [pix, population, container, desk, homeRoom, props, devices]) {
      lighting.addCharacter(meshes);
      reflections.addCharacter(meshes);
    }

    // Starszy zapis mógł zostawić Pixa tam, gdzie teraz stoi mebel.
    const saved = state.pix ?? PLACES.wakeUp;
    const start = { ...saved, ...nearestFree(grid, saved) };
    const walker = createWalker(grid, start.x, start.z, start.yaw);
    const puppet: Puppet = { walker, lift: 0, pose: pix.pose };
    const director = new Director(puppet);
    let previous = { ...walker };
    const focus = new Vector3(walker.x, walker.y + FOCUS_HEIGHT, walker.z);
    const aspect = (): number => engine.getRenderWidth() / engine.getRenderHeight();
    const rig = new CameraRig(scene, focus, aspect());
    createPostProcessing(scene, rig.camera, quality, rig.view);
    const rain = new Rain(scene, quality, atmosphere);
    const marker = new TargetMarker(scene);
    const simulation = new FixedStep(1 / 60);

    const pointAt = (point: Point, seesInside = false): GroundHit =>
      pickGround(
        rig.view,
        (point.x / canvas.clientWidth) * 2 - 1,
        1 - (point.y / canvas.clientHeight) * 2,
        // Odsłonięte wnętrze klika się przez dach, którego akurat nie widać.
        (x, z, rayY) =>
          container.isOpenInterior(x, z) ? floorAt(x, z) : world.visibleHeight(x, z, rayY, seesInside),
      );

    const home = caves.find(({ id }) => id === MOL.cave);
    if (home === undefined) {
      throw new Error(`Mapa nie ma jaskini ${MOL.cave}.`);
    }
    const plug = pix.find('Socket_Plug_Tip');
    const plugBone = pix.find('Plug');
    if (plugBone === undefined) {
      throw new Error('Pix nie ma wtyczki.');
    }
    // Wtyczkę mierzy się po nałożeniu pozy. Wcześniej w klatce kości są w ruchu z klipu.
    const readPlug = (): { position: Vector3; rotation: Quaternion } => ({
      position: plugBone.getAbsolutePosition().clone(),
      rotation: plugBone.absoluteRotationQuaternion.clone(),
    });
    let plugPose = readPlug();
    const homeLife = new HomeLife({
      scene,
      room: homeRoom,
      director,
      interactions,
      population,
      state,
      ui,
      plug: () => plugPose,
      canPlugReach: (point) => pix.canPlugReach(point),
      run: (action) => {
        void story.run(action);
      },
      save: () => {
        story.save();
      },
      frame: (shot) => {
        rig.frame(shot);
      },
      refreshPaths: (center, radius) => {
        pathfinder.refresh(center, radius);
        population.refreshPaths(center, radius);
      },
    });
    const story: Story = new Story(
      state,
      {
        director,
        interactions,
        population,
        container,
        desk,
        props,
        home,
        plug: () => plug?.getAbsolutePosition().clone() ?? focus.clone(),
        setLight: (light, isOn) => {
          if (isOn) {
            lighting.addSource(light);
          } else {
            lighting.removeSource(light);
          }
        },
        welcomeCat: (cat, how) => {
          homeLife.welcome(cat, how);
        },
        frame: (shot) => {
          rig.frame(shot);
        },
      },
      ui,
    );

    addDeviceInteractions({
      devices,
      desk: deviceDesk,
      interactions,
      director,
      ui,
      run: (action) => {
        void story.run(action);
      },
      frame: (shot) => {
        rig.frame(shot);
      },
    });
    if (import.meta.env.DEV) {
      // Narzędzia z konsoli przeglądarki: podgląd urządzeń, zanim wydawanie podłączy misja,
      // i zapis obrazów mapy z bieżących modeli.
      Object.assign(window, {
        kernelDevices: {
          dispense: (machine: VendingId, id: string, amount = 1) =>
            deviceDesk.dispense(machine, { id, amount }, devices.time),
          feed: (id: string) => deviceDesk.feed(id, devices.time),
        },
        kernelBakeMap: async () => {
          const { bakeMap, download } = await import('../dev/mapBaker.js');
          const files = await bakeMap({
            scene,
            rig,
            atmosphere,
            world,
            scrap,
            devices,
            container,
            population,
            lighting,
            reflections,
          });
          download(files);
          return files;
        },
      });
    }

    let steeringAge = 0;
    /** Obiekt, do którego Pix właśnie idzie. */
    let selected: Interactable | undefined;
    /** Wciśnięcie wybrało obiekt, więc do puszczenia nie prowadzi już Pixa. */
    let isPressUsed = false;
    const release = (): void => {
      selected?.onSelect?.(false);
      selected = undefined;
    };
    const stop = (): void => {
      navigator.cancel();
      marker.hideGoal();
      release();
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
    /** Prowadzi Pixa do obiektu, odwraca go w jego stronę i wykonuje akcję. */
    const select = (item: Interactable, retries = RETRIES): void => {
      if (item !== selected) {
        release();
        selected = item;
        item.onSelect?.(true);
      }
      if (item.approach === undefined) {
        selected = undefined;
        item.perform();
        return;
      }
      const route = navigator.goTo(walker, item.approach, () => {
        const spot = item.approach ?? { ...walker };
        if (Math.hypot(spot.x - walker.x, spot.z - walker.z) > ACTION_REACH) {
          if (retries > 0) {
            select(item, retries - 1);
          } else {
            release();
          }
          return;
        }
        selected = undefined;
        // Ostatni krok robi sama scenka, gdy drogę zastawił na przykład Mól.
        const end = grid.clearance(spot.x, spot.z) >= PIX_RADIUS ? spot : { ...walker };
        void director.play(stepTo(puppet, end, spot.yaw, 1)).then(item.perform);
      });
      if (route === undefined) {
        release();
      }
      marker.hideRejected();
      showGoal(true);
    };
    /** Wysyła Pixa we wskazane miejsce. `isNew` odróżnia kliknięcie od ciągłego prowadzenia. */
    const aim = (point: Point, isNew: boolean): void => {
      steeringAge = 0;
      const hit = pointAt(point);
      if (!isNew && Math.hypot(hit.x - walker.x, hit.z - walker.z) < STEERING_DEAD_ZONE) {
        stop();
        return;
      }
      const closed = world.closedCaves;
      const isHidden = ({ x, z }: Vec2): boolean =>
        closed.some((cave) => isInsideCave(cave, x, z, 0));
      const item = isNew ? interactions.pick(hit, isHidden) : undefined;
      isPressUsed = item !== undefined;
      if (item !== undefined) {
        select(item);
        return;
      }
      release();
      // Kliknięcie w dach albo front zamkniętej jaskini prowadzi do miejsca pod nim.
      const inner = pointAt(point, true);
      const entered = closed.find((cave) => isInsideCave(cave, inner.x, inner.z, 0));
      if (entered !== undefined && enterCave(navigator, walker, entered, inner)) {
        marker.hideRejected();
        showGoal(isNew);
        return;
      }
      const route = navigator.goTo(walker, hit);
      const { goal } = navigator;
      const shift = goal === undefined ? Infinity : Math.hypot(goal.x - hit.x, goal.z - hit.z);
      const doorway = caveByDoorway(closed, inner);
      if (route?.exact === true || shift <= TARGET_SNAP) {
        marker.hideRejected();
      } else if (doorway !== undefined && enterCave(navigator, walker, doorway, inner)) {
        marker.hideRejected();
      } else if (isNew) {
        // Kliknięcie w miejsce, do którego nie da się dojść, nie wysyła Pixa gdzie indziej.
        stop();
        marker.showRejected(hit, true);
        return;
      } else {
        marker.showRejected(hit, false);
      }
      showGoal(isNew);
    };
    const input = new GameInput(canvas, {
      onTarget: (point) => {
        aim(point, true);
      },
      onCancel: stop,
      onZoom: (factor) => {
        rig.zoomBy(factor, aspect());
      },
      onZoomReset: () => {
        rig.resetZoom();
      },
    });

    // Stopy trzeba ustawić po obliczeniu animacji, a przed przygotowaniem szkieletu.
    scene.onAfterAnimationsObservable.add(() => {
      pix.placeFeet(walker.velocityX, walker.velocityZ, floorAt);
      plugPose = readPlug();
    });

    const onFloor = ({ x, z }: Vec2): Vec2 & { y: number } => ({ x, y: floorAt(x, z), z });
    ui.setPlaces({
      home: onFloor(home.threshold),
      edge: onFloor(PLACES.note),
      corner: onFloor(population.guardian.model.node.position),
      container: onFloor(container.lockSpot),
    });
    const updateMap = (): void => {
      const { goal } = story;
      ui.setMap({
        pix: { x: walker.x, y: walker.y, z: walker.z, yaw: walker.yaw },
        goal: goal === undefined ? undefined : onFloor(goal),
        medusas: population.medusas.units.map(({ node }) => node.position),
      });
    };

    /** Przyciski akcji i strzałka celu. Znikają, gdy gracz nie steruje Pixem. */
    const updateScreen = (isFree: boolean): void => {
      ui.setRunning(input.isRunning);
      ui.setPrompts(
        isFree
          ? interactions
              .nearby(walker)
              .slice(0, MOST_PROMPTS)
              .flatMap((item) => {
                const label = item.label?.();
                const perform = (): void => {
                  select(item);
                };
                return label === undefined ? [] : [{ id: item.id, label, perform }];
              })
          : [],
      );
      const goal = isFree ? story.goal : undefined;
      if (goal === undefined) {
        ui.setGoal(undefined);
        return;
      }
      const { right, up } = planeOffset(rig.view, goal.x, goal.y, goal.z);
      ui.setGoal({
        x: right / rig.view.halfWidth,
        y: up / floorHalfDepth(rig.view),
        metres: Math.hypot(goal.x - walker.x, goal.z - walker.z),
      });
    };

    const update = (elapsed: number): void => {
      const isFree = ui.isPlaying && !story.isBusy && !director.isActive;
      input.isActive = isFree;
      if (!isFree && navigator.isActive) {
        stop();
      }
      input.update(elapsed);
      isPressUsed &&= input.isPressed;
      steeringAge += elapsed;
      const keys = input.direction;
      const usesKeyboard = keys.x !== 0 || keys.y !== 0;
      if (usesKeyboard) {
        navigator.cancel();
        release();
      } else if (input.held !== undefined && !isPressUsed && steeringAge >= STEERING_INTERVAL) {
        aim(input.held, false);
      }
      const manual = screenToWorld(keys.x, keys.y);
      if (moving !== population.moving) {
        ({ moving } = population);
        pathfinder.setMoving(moving);
      }
      const gait = input.isRunning ? PIX_RUN_GAIT : PIX_GAIT;
      let blend = 1;
      if (director.isActive) {
        director.update(elapsed);
        previous = { ...walker };
      } else {
        blend = simulation.advance(elapsed, (dt) => {
          previous = { ...walker };
          // Dojście do celu mogło w poprzednim kroku rozpocząć scenkę.
          if (!director.isActive) {
            const direction = usesKeyboard ? manual : navigator.steer(walker, dt);
            stepWalker(walker, direction, grid, pathfinder.obstacles, dt, gait);
          }
        });
      }
      if (!navigator.isActive) {
        marker.hideGoal();
      }
      const mix = (from: number, to: number): number => from + (to - from) * blend;
      pix.node.position.set(
        mix(previous.x, walker.x),
        mix(previous.y, walker.y) + puppet.lift,
        mix(previous.z, walker.z),
      );
      pix.node.rotation.y = previous.yaw + shortestAngle(previous.yaw, walker.yaw) * blend;
      pix.animate(Math.hypot(walker.velocityX, walker.velocityZ), elapsed);

      focus.copyFrom(pix.node.position);
      focus.y += FOCUS_HEIGHT;
      // Kadr wyprzedza prawdziwy ruch Pixa, a nie kliknięty cel, więc nie skacze po trasie.
      const velocity = director.isActive
        ? { x: 0, z: 0 }
        : { x: walker.velocityX, z: walker.velocityZ };
      rig.update(focus, elapsed, aspect(), velocity);
      atmosphere.time += elapsed;
      atmosphere.focus.copyFrom(rig.focus);
      atmosphere.hero.copyFrom(focus);
      atmosphere.heroRadius = Math.max(2.2, Math.min(6, rig.view.halfHeight * 0.75));
      atmosphere.viewWidth = rig.view.halfWidth * 2;
      world.update(walker.x, walker.z, elapsed, rig.view);
      scrap.update(atmosphere.time, rig.view, engine.getRenderHeight(), walker);
      container.cull(rig.view);
      devices.update(atmosphere.time, rig.view, engine.getRenderHeight(), walker);
      container.update(elapsed, walker);
      desk.update(elapsed, rig.view);
      homeLife.update(elapsed);
      homeRoom.update(elapsed, rig.view, engine.getRenderHeight());
      shineHome(atmosphere, homeRoom.lights);
      pix.hasSilhouette = desk.user !== 'pix' && !homeLife.isPixSeated;
      population.update(elapsed, atmosphere.time, walker, rig.view, engine.getRenderHeight());
      story.update(elapsed, rig.view, ui.hasStarted);
      updateScreen(isFree);
      updateMap();
      lighting.update(rig.view, focus, elapsed);
      rain.update(rig.view, atmosphere, engine.getRenderHeight());
      marker.update(elapsed, atmosphere.time);
      reflections.update(rig.view, atmosphere);
      scene.render();
    };

    update(0);
    await warmUp(scene, [
      ...world.meshes,
      ...scrap.meshes,
      ...population.meshes,
      ...container.meshes,
      ...desk.meshes,
      ...homeRoom.meshes,
      ...props.meshes,
      ...devices.meshes,
    ]);
    let isPaused = false;
    return {
      update: (elapsed) => {
        if (isPaused) {
          isPaused = false;
          // Bez tego klipy przeskoczyłyby o cały czas spędzony w menu.
          scene.resetLastAnimationTimeFrame();
        }
        update(elapsed);
      },
      pause: () => {
        isPaused = true;
        input.isActive = false;
        ui.setPrompts([]);
      },
      toggleRun: () => {
        input.isRunLocked = !input.isRunLocked;
      },
      save: () => {
        story.save();
      },
      dispose: () => {
        input.dispose();
        scene.dispose();
      },
    };
  } catch (error) {
    scene.dispose();
    throw error;
  }
}

/** Najbliższe miejsce, w którym Pix się mieści. */
function nearestFree(grid: NavGrid, { x, z }: Vec2): Vec2 {
  for (let radius = 0; radius < 5; radius += 0.25) {
    const count = Math.max(1, Math.ceil(radius * 14));
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * 2 * Math.PI;
      const spot = { x: x + Math.sin(angle) * radius, z: z + Math.cos(angle) * radius };
      if (grid.clearance(spot.x, spot.z) >= PIX_RADIUS) {
        return spot;
      }
    }
  }
  return { x, z };
}

/** Kierunek prostopadły do podłogi, potrzebny do ułożenia znacznika na podjeździe. */
function floorNormal(grid: NavGrid, x: number, z: number): Vector3 {
  const step = 0.2;
  const here = grid.floorHeight(x, z) ?? 0;
  const at = (dx: number, dz: number): number => grid.floorHeight(x + dx, z + dz) ?? here;
  return new Vector3(
    at(-step, 0) - at(step, 0),
    2 * step,
    at(0, -step) - at(0, step),
  ).normalize();
}

/**
 * Tekstura dla shaderów. R: wysokość najwyższej powierzchni (deszcz i mokra posadzka).
 * G: od 1 w głębi miejsc, po których da się chodzić, do 0 na ich skraju i poza nimi.
 */
function createSurfaceTexture(
  scene: Scene,
  { area, data }: SurfaceMap,
  grid: NavGrid,
): RawTexture {
  const { cells, size, minX, minZ } = area;
  const isFloor = new Uint8Array(cells * cells);
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const x = minX + ((column + 0.5) / cells) * size;
      const z = minZ + ((row + 0.5) / cells) * size;
      isFloor[row * cells + column] = grid.floorHeight(x, z) === undefined ? 0 : 1;
    }
  }
  const pixels = new Float32Array(cells * cells * 2);
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const index = row * cells + column;
      let around = 0;
      for (let dz = -EDGE_CELLS; dz <= EDGE_CELLS; dz++) {
        for (let dx = -EDGE_CELLS; dx <= EDGE_CELLS; dx++) {
          around += isFloor[index + dz * cells + dx] ?? 0;
        }
      }
      const share = around / (2 * EDGE_CELLS + 1) ** 2;
      pixels[index * 2] = data[index] ?? 0;
      pixels[index * 2 + 1] = Math.max(0, share * 2 - 1);
    }
  }
  return new RawTexture(
    pixels,
    cells,
    cells,
    Constants.TEXTUREFORMAT_RG,
    scene,
    false,
    false,
    Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_FLOAT,
  );
}
