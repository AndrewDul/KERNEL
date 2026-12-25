import type { PadActions, PanelActions, PanelView, StagePad } from '../ui/villagePanel.js';
import { PixBody } from './pixBody.js';
import { loadLife } from './village/save.js';
import type { FreeArea } from './framing.js';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Vector3, type Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Atmosphere } from './atmosphere.js';
import { Reflexes } from './animation/reflexes.js';
import { Director } from './animation/director.js';
import { stepTo, type Puppet } from './animation/script.js';
import { BitField } from './bits/bitField.js';
import { collectFind, type BitFind } from './bits/bits.js';
import { CameraRig } from './cameraRig.js';
import { caveByDoorway, enterCave } from './caveVisit.js';
import { Character } from './character.js';
import { Dash, DASH_GAIT } from './dash.js';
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
import { Health, HEALTH, type HealthScreen } from './health.js';
import { HomeLife } from './home/homeLife.js';
import { HomeRoom } from './home/homeRoom.js';
import { Workstation } from './home/workstation.js';
import { Interactions, type Interactable } from './interactions.js';
import { isInsideCave, readCaves, readLocalLights } from './layout.js';
import { Lighting } from './lighting.js';
import { warmUp } from './warmUp.js';
import { intoHall, WING_CAVES, WING_LIGHTS } from './office/wing.js';
import { OfficeWing } from './office/officeWing.js';
import { chargerStructure } from './story/chargeStation.js';
import { hallStructure, officeStructure } from './office/officeRoom.js';
import { OfficeQuest, type ScanScreen } from './story/officeQuest.js';
import {
  createWalker,
  PIX_GAIT,
  PIX_RADIUS,
  PIX_RUN_GAIT,
  RUN_SPEED,
  screenToWorld,
  shortestAngle,
  stepWalker,
  WALK_SPEED,
  type Obstacle,
  type Vec2,
} from './movement.js';
import type { NavGrid } from './navGrid.js';
import { Navigator } from './navigator.js';
import { Pathfinder } from './pathfinder.js';
import { CONTAINER, MOL } from './population.config.js';
import { Population, resolvePlacement } from './population.js';
import { createPostProcessing, type PostProcessing } from './postprocess.js';
import { RestoreContainer } from './props/restoreContainer.js';
import type { Detail, Quality } from './quality.js';
import { Rain } from './rain.js';
import { Reflections } from './reflections.js';
import { Rebirth } from './rebirth/rebirth.js';
import { ScrapField } from './scrap/scrapField.js';
import { PLACES } from './story/places.js';
import { PrinterQuest } from './story/printerQuest.js';
import { addCaseCollision, QuestProps } from './story/questProps.js';
import { launch } from '../launch.js';
import { isMotionReduced } from '../ui/motion.js';
import { flat, PIX_BODY } from './home/gestures.js';
import { enterVillage } from './chapter.js';
import type { StoryState } from './story/state.js';
import { Story } from './story/story.js';
import { StoryProps } from './story/storyProps.js';
import type { CardScreen, StoryUi } from './story/storyUi.js';
import type { SurfaceMap } from './surfaceMap.js';
import { TargetMarker } from './targetMarker.js';
import { InteractionTiles, NO_TILES, type TileView } from './tiles.js';
import { markPoint } from './view.js';
import { BinWorld, createNavGrid } from './world.js';
import type { PixActivity } from '../ui/avatarClips.js';
import type { BagActions } from '../ui/inventoryView.js';
import { BinLife } from './bin/binLife.js';
import { handsBusy } from './items/bag.js';
import type { ArcadeScreen } from './arcade/arcade.js';
import { arcadeStructure } from './arcade/cabinet.js';
import { carryGait } from './salvage/carry.js';
import type { WorkScreen } from './salvage/bench.js';
import type { SalvageLibrary } from './salvage/library.js';
import type { DocId } from './story/arc.js';
import type { AlertState, GoalMark, ToolState } from '../ui/hud.js';
import type { SpotQuest } from './story/quests.js';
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

/** Wolniejszy ruch w m/s to jeszcze stanie. */
const STANDING_SPEED = 0.25;
/** Powierzchnia tyle metrów nad podłogą to już dach nad głową Pixa. */
const ROOF_HEIGHT = 1;

/** Promień w metrach, w którym otwarcie kontenera zmienia przejścia. */
const CONTAINER_REFRESH = 7;

/** Szerokość łagodnego brzegu podłogi w teksturze dla shaderów, w komórkach po 20 cm. */
const EDGE_CELLS = 2;

/** Przejście do wsi w sekundach: kiedy ekran gaśnie i kiedy wczytuje się wieś. */
const DEPARTURE = { dark: 3, end: 3.7 } as const;

/** Stan obrazu dla panelu diagnostycznego. */
export interface Inspection {
  scene: Scene;
  postProcessing: PostProcessing;
  /** Używane warianty modeli. */
  lod: () => string;
}

export interface Game {
  readonly inspect: () => Inspection;
  update: (elapsed: number) => void;
  /** Wstrzymuje świat pod pełnoekranowym interfejsem. Wznawia go następne `update`. */
  pause: () => void;
  /** Ogranicza efekty i rozdzielczość świata, gdy karta graficzna nie nadąża. */
  setDetail: (detail: Detail, scale?: number) => void;
  toggleRun: () => void;
  dash: () => void;
  /** Leczy Pixa baterią z ekwipunku. */
  useBattery: () => void;
  /** EMP w dłoni Pixa i sowa. We wsi ich nie ma. */
  useEmp?: () => void;
  switchEmp?: () => void;
  toggleOwl?: () => void;
  resetCamera: () => void;
  save: () => void;
  /** Wywoływane raz, gdy Pix właśnie przeszedł tu z poprzedniego rozdziału. */
  arrive?: () => void;
  dispose: () => void;
}

/** Część interfejsu, którą gra odświeża w każdej klatce. */
export interface GameScreen extends StoryUi, HealthScreen, WorkScreen, ArcadeScreen {
  /** Czynności z plecaka wykonuje świat, bo zna miejsce Pixa. */
  bag: BagActions;
  openStash(): void;
  /** Raport skanera w gabinecie. */
  readonly scan: ScanScreen;
  /** Ładowarka i modyfikacja Patcha. */
  readonly card: CardScreen;
  /** Listy i minigry rozdziału 2. */
  showPanel: (view: PanelView, actions: PanelActions) => void;
  hidePanel: () => void;
  /** Chowa zwykły HUD na czas scenki. */
  setStage: (isOn: boolean) => void;
  panelArea: () => FreeArea;
  openPad: (actions: PadActions) => void;
  closePad: () => void;
  readonly pad: StagePad;
  /** Wydruk w powiększeniu. */
  showDoc(doc: DocId): Promise<void>;
  /** Otwiera plecak, na przykład przy ladzie handlarki. */
  openBag(): void;
  useBattery(): void;
  closePanels(): void;
  /** Komunikat i odświeżenie są wspólne dla fabuły i życia Pixa. */
  toast: StoryUi['toast'];
  refresh: StoryUi['refresh'];
  /** Gracz steruje Pixem: nie ma otwartego menu ani okna. */
  readonly isPlaying: boolean;
  readonly hasStarted: boolean;
  setRunning(isOn: boolean): void;
  /** Ostrzeżenie o Medusach. */
  setAlert(state: AlertState): void;
  setTools(tools: ToolState): void;
  /** Sekundy do następnego zrywu. Zero oznacza, że można skoczyć. */
  setDashWait(seconds: number): void;
  setTiles(tiles: TileView): void;
  /** Podaje hologramowi w rogu ekranu, co Pix teraz robi. */
  setActivity(activity: PixActivity, elapsed: number): void;
  /** Cel misji głównej i osobno cel misji drukarki. Strzałka pokazuje ten śledzony. */
  setGoal(goal: GoalMark | undefined, spots: Readonly<Partial<Record<SpotQuest, GoalMark>>>): void;
  /** Podaje raz stałe miejsca, które podpisuje duża mapa. */
  setPlaces(places: MapPlaces): void;
  setMap(state: MapState): void;
  /** Niebieska strzałka do znacznika z dużej mapy. Bez `mark` jest ukryta, na przykład podczas rozmowy. */
  showWaypoint(mark: ((point: Vec2 & { y: number }) => GoalMark) | undefined): void;
  /** Zamyka interfejs na czas przejścia do następnego rozdziału. */
  leave: () => void;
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
    // Nic się jeszcze nie rysuje, więc zmiany materiałów nie muszą odświeżać każdej siatki.
    scene.blockMaterialDirtyMechanism = true;
    const loading = loadGameModels(scene, quality, onProgress);
    const [layout, zones, collision] = await Promise.all([
      loadLayout(),
      loadZones(),
      loading.collision,
    ]);
    const mapSize = layout.grid.size_uv[0];
    const grid = createNavGrid(collision, mapSize, zones);
    collision.dispose();
    const models = await loading.all;
    const floorAt = (x: number, z: number): number => grid.floorHeight(x, z) ?? 0;
    const caves = [...readCaves(layout), ...WING_CAVES];
    const world = new BinWorld(models.map, models.mapCopies, caves);
    const surfaceHeight = (x: number, z: number): number => world.surface.height(x, z);
    OfficeWing.shade(world, scene);
    const reflections = new Reflections(scene, quality);
    reflections.addMap(world.inView);

    // Materiały postaci i kontenera czytają stan otoczenia, który powstaje dopiero poniżej.
    const ambience: { current?: Atmosphere } = {};
    await breathe();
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
          // Patch też musi wiedzieć, że wejście jest już wolne.
          population.refreshPaths(container.shape.structure, CONTAINER_REFRESH);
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
    await breathe();
    const deviceDesk = new DeviceDesk(state.devices, () => {
      story.save();
    });
    const devices = new Devices(models.theBin, scene, () => ambience.current, grid, deviceDesk);
    addDeviceCollisions(grid);
    for (const mesh of devices.surfaces) {
      world.addSurface(mesh);
    }
    addCaseCollision(grid);
    grid.addStructure(arcadeStructure());
    grid.addStructure(officeStructure());
    grid.addStructure(hallStructure());
    grid.addStructure(chargerStructure());
    const questProps = new QuestProps(
      models.theBin,
      scene,
      () => ambience.current,
      grid,
      state,
    );
    for (const mesh of questProps.surfaces) {
      world.addSurface(mesh);
    }
    const desk = new Workstation(models.workstation, scene, () => ambience.current);
    grid.addStructure(desk.structure);
    desk.screen.setPlan(mapSize, (x, z) => grid.floorHeight(x, z) !== undefined);
    await breathe();
    const homeRoom = new HomeRoom(models.home, scene, () => ambience.current);
    homeRoom.addTo(grid);
    const props = new StoryProps(scene, () => ambience.current, grid);
    const bits = new BitField(models.theBin, scene, () => ambience.current, grid, state);

    await breathe();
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
    /** Sprzęt odłożony na ziemię, który trzeba obejść. */
    let loose: readonly Obstacle[] = [];
    pathfinder.setMoving(moving);
    const navigator = new Navigator(pathfinder);
    const interactions = new Interactions();

    await breathe();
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
    // Ciało zmienione w pracowni we wsi. Bez zmian niczego nie pobiera.
    await new PixBody(pix, scene, () => atmosphere).apply(loadLife().body);
    const actors = [pix, population, container, desk, homeRoom, props, questProps, devices, bits];
    for (const { meshes } of actors) {
      lighting.addCharacter(meshes);
      reflections.addCharacter(meshes);
    }

    // Starszy zapis mógł zostawić Pixa tam, gdzie teraz stoi mebel.
    const saved = state.pix ?? PLACES.wakeUp;
    const start = { ...saved, ...nearestFree(grid, saved) };
    const walker = createWalker(grid, start.x, start.z, start.yaw);
    const puppet: Puppet = { walker, lift: 0, pose: pix.pose };
    const director = new Director(puppet);
    /** Dłoń nad głową w deszczu. Nie przerywa ruchu, a powtarza się rzadko. */
    const reflexes = new Reflexes({ who: 'pix', puppet, body: PIX_BODY }, () => pix.parts);
    let rainWait = 6;
    let previous = { ...walker };
    const focus = new Vector3(walker.x, walker.y + FOCUS_HEIGHT, walker.z);
    const aspect = (): number => engine.getRenderWidth() / engine.getRenderHeight();
    const rig = new CameraRig(scene, focus, aspect());
    const postProcessing = createPostProcessing(scene, rig.camera, quality, rig.view);
    await breathe();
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
    /** Kości szukane co klatkę przez rzeczy w dłoni i na plecach. */
    const bones = new Map<string, ReturnType<typeof pix.find>>();
    const findBone = (name: string): ReturnType<typeof pix.find> => {
      if (!bones.has(name)) {
        bones.set(name, pix.find(name));
      }
      return bones.get(name);
    };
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
    /** Moduł Przywróć w dłoniach postaci. */
    const moduleProp = {
      place: (point: Vector3, yaw: number, size: number): void => {
        const { module } = container;
        module.setParent(null);
        module.rotationQuaternion = null;
        module.rotation.set(0, yaw, 0);
        module.position.copyFrom(point);
        module.scaling.setAll(GAME_SCALE.restoreModule * Math.max(0.01, size));
        module.setEnabled(size > 0);
      },
      hide: (): void => {
        container.module.setEnabled(false);
      },
    };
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
      module: moduleProp,
      depart: () =>
        new Promise(() => {
          // Obietnica zostaje otwarta: wieś wczytuje się razem ze stroną.
          ui.leave();
          departure = 0;
        }),
      frame: (shot) => {
        rig.frame(shot);
      },
      workshop: () => bin.openWorkshop(),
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
        panel: flat(homeRoom.get('panel').at(0, 0, 1.4)),
        bench: flat(homeRoom.get('bench').at(0, 0, 1.4)),
        arc: () => bin.arc,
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
        station: () => bin.station,
      },
      ui,
    );

    const { parts } = pix;
    if (parts === undefined) {
      throw new Error('Pix nie ma szkieletu.');
    }
    const rebirth = new Rebirth({
      scene,
      director,
      parts,
      mol: population.mol,
      frame: (shot) => {
        rig.frame(shot);
      },
      fallYaw: () => roomToFall(grid, walker),
      setBlackout: (isOn) => {
        ui.setBlackout(isOn);
      },
      move: (place) => {
        Object.assign(walker, place, { y: floorAt(place.x, place.z) });
        story.arrive();
        bin.bringMolHome();
      },
      freeMol: () => {
        // Patch wstaje od mebla w przyspieszonym tempie, a na ciemnym ekranie tego nie widać.
        population.mol.attend(undefined);
        for (let i = 0; i < MOL_RUSH && population.mol.isOccupied; i++) {
          population.mol.hurry();
          desk.update(MOL_RUSH_STEP, rig.view);
          homeLife.update(MOL_RUSH_STEP);
          homeRoom.update(MOL_RUSH_STEP, rig.view, engine.getRenderHeight());
          population.mol.update(MOL_RUSH_STEP, rig.view);
        }
      },
    });
    const health = new Health({
      state,
      ui,
      run: (action) => {
        void story.run(action);
      },
      save: () => {
        story.save();
      },
      fall: () => {
        bin.interrupt();
        return rebirth.fall();
      },
      rise: async (onWhole) => {
        await rebirth.rise(onWhole);
        story.learn('rebirth');
      },
    });
    /** Tułów Pixa, w który celują MEDUSY. */
    const chest = new Vector3();

    /** Zapis następuje od razu, więc zamknięcie gry nie cofa ani nie powiela bitów. */
    const showBits = (amount: number): void => {
      ui.toast('toast.bits', 'reward', { n: amount });
      ui.refresh();
      story.save();
    };
    const collectBits = (find: BitFind): void => {
      if (collectFind(state, find)) {
        showBits(find.amount);
      }
    };

    const createPrinterQuest = (library: SalvageLibrary): PrinterQuest => new PrinterQuest({
      state,
      props: questProps,
      devices,
      desk: deviceDesk,
      director,
      interactions,
      ui,
      run: (action) => {
        void story.run(action);
      },
      frame: (shot) => {
        rig.frame(shot);
      },
      look: (orbit) => {
        rig.orbit = orbit;
      },
      floorAt,
      learn: () => {
        story.learn();
      },
      actor: () => homeLife.actor,
      library,
      register: (meshes) => {
        lighting.addCharacter(meshes);
        reflections.addCharacter(meshes);
      },
      inkSpot: caves.find(({ id }) => id === 'C03')?.threshold ?? PLACES.suitcase,
      save: () => {
        story.save();
      },
    });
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
      onPayout: ({ amount }) => {
        state.bits += amount;
        showBits(amount);
      },
      onBatteries: (count) => {
        state.batteries += count;
        ui.toast('calc.reward', 'reward', { n: count });
      },
      onPrint: (print) => printerQuest.receive(print),
      talkToPrinter: () => printerQuest.talk(),
    });
    const bin: BinLife = new BinLife({
      scene,
      state,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      material: models.theBin.shells['quality-lab'],
      director,
      interactions,
      ui,
      rig,
      home: homeLife,
      story,
      floorAt,
      surfaceAt: surfaceHeight,
      clearance: (x, z) => grid.clearance(x, z),
      register: (meshes) => {
        lighting.addCharacter(meshes);
        reflections.addCharacter(meshes);
      },
      aspect,
      medusas: population.medusas,
      population,
      props,
      plugTip: () => plug?.getAbsolutePosition().clone() ?? focus.clone(),
      caves,
      exits: [...caves.map(({ threshold }) => threshold), container.lockSpot, PLACES.note],
      canWalkTo: (at) => pathfinder.find(walker, at)?.exact === true,
      pix: { node: pix.node, meshes: pix.meshes, find: findBone },
      atmosphere: () => atmosphere,
      isSmall: quality.name === 'low',
      desk,
      grid,
      onWardenFree: () => {
        pathfinder.setObstacles(population.fixed);
      },
      cave: home,
      container,
      containerPlace: resolvePlacement(layout, grid, CONTAINER),
      module: moduleProp,
      plug: () => plugPose,
    });
    const printerQuest = createPrinterQuest(bin.library);
    for (const light of WING_LIGHTS) {
      lighting.addSource(light);
    }
    const office = new OfficeQuest({
      scene,
      state,
      world,
      library: bin.library,
      bench: bin.bench,
      director,
      interactions,
      rig,
      actor: () => homeLife.actor,
      ui,
      run: (action) => {
        void story.run(action);
      },
      register: (meshes) => {
        lighting.addCharacter(meshes);
        reflections.addCharacter(meshes);
      },
      setLight: (light, isOn) => {
        if (isOn) {
          lighting.addSource(light);
        } else {
          lighting.removeSource(light);
        }
      },
      aspect,
      learn: () => {
        story.learn();
      },
      save: () => {
        story.save();
      },
    });
    ui.bag = bin.bag;
    if (import.meta.env.DEV || import.meta.env.MODE === 'bench') {
      // Narzędzia z konsoli przeglądarki: podgląd urządzeń, zanim wydawanie podłączy misja,
      // i zapis obrazów mapy z bieżących modeli.
      Object.assign(window, {
        kernel: {
          scene,
          rig,
          walker,
          reflections,
          lighting,
          state,
          homeLife,
          story,
          population,
          bin,
          grid,
          printer: printerQuest,
          office,
          interactions,
        },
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
            postProcessing,
          });
          download(files);
          return files;
        },
        kernelBakeAvatar: async () => {
          const [{ bakeAvatar }, { download }] = await Promise.all([
            import('../dev/avatarBaker.js'),
            import('../dev/mapBaker.js'),
          ]);
          const files = await bakeAvatar(engine);
          download(files);
          return files;
        },
      });
    }

    /** Sekundy od otwarcia przejścia. */
    let departure: number | undefined;
    let hasLeft = false;
    /** Wstrząs narasta, ekran gaśnie, a potem wczytuje się wieś. */
    const depart = (elapsed: number): void => {
      if (departure === undefined || hasLeft) {
        return;
      }
      departure += elapsed;
      homeLife.surge = Math.min(1, departure / DEPARTURE.dark);
      rig.shake = homeLife.surge ** 0.7 * (isMotionReduced() ? 0.2 : 1);
      if (departure > DEPARTURE.dark) {
        ui.setBlackout(true);
      }
      if (departure > DEPARTURE.end) {
        hasLeft = true;
        state.escaped = true;
        story.save();
        enterVillage();
        launch('arrive');
      }
    };

    let steeringAge = 0;
    /** Obiekt, do którego Pix właśnie idzie. */
    let selected: Interactable | undefined;
    /** Wciśnięcie wybrało obiekt, więc do puszczenia nie prowadzi już Pixa. */
    let isPressUsed = false;
    /** Kto trzyma obiekt: trasa Pixa, otwarty kafelek albo oba naraz. */
    const holders = new Map<Interactable, Set<'path' | 'tile'>>();
    const hold = (item: Interactable, holder: 'path' | 'tile', isHeld: boolean): void => {
      const all = holders.get(item) ?? new Set();
      const wasHeld = all.size > 0;
      if (isHeld) {
        holders.set(item, all.add(holder));
      } else {
        all.delete(holder);
      }
      if (all.size === 0) {
        holders.delete(item);
      }
      if (wasHeld !== all.size > 0) {
        item.onSelect?.(isHeld);
      }
    };
    const release = (): void => {
      if (selected !== undefined) {
        hold(selected, 'path', false);
        selected = undefined;
      }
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
    /** Obiekt sam decyduje, kiedy postać rusza dalej, bo rozmowa trwa dłużej niż dojście. */
    const perform = (item: Interactable): void => {
      selected = undefined;
      holders.delete(item);
      item.perform();
    };
    /**
     * Prowadzi Pixa do obiektu i odwraca go w jego stronę. Akcję wykonuje tylko wtedy, gdy
     * gracz wybrał ją z kafelka. Do klikniętego przedmiotu albo postaci Pix tylko podchodzi.
     */
    const select = (item: Interactable, acts: boolean, retries = RETRIES): void => {
      if (item !== selected) {
        release();
        selected = item;
        hold(item, 'path', true);
      }
      if (item.approach === undefined) {
        if (acts) {
          perform(item);
        } else {
          release();
        }
        return;
      }
      const route = navigator.goTo(walker, item.approach, () => {
        const spot = item.approach ?? { ...walker };
        if (Math.hypot(spot.x - walker.x, spot.z - walker.z) > ACTION_REACH) {
          if (retries > 0) {
            select(item, acts, retries - 1);
          } else {
            release();
          }
          return;
        }
        // Ostatni krok robi sama scenka, gdy drogę zastawił na przykład Patch.
        const end = grid.clearance(spot.x, spot.z) >= PIX_RADIUS ? spot : { ...walker };
        const turned = director.play(stepTo(puppet, end, spot.yaw, 1));
        if (acts) {
          selected = undefined;
          void turned.then(() => {
            perform(item);
          });
        } else {
          release();
        }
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
      // Z modułem skupiającym jedno dotknięcie Medusy strzela i nie rusza Pixa z miejsca.
      if (isNew && bin.emp.mode === 'beam' && !handsBusy(state)) {
        const target = bin.emp.unitAt(
          {
            x: (point.x / canvas.clientWidth) * 2 - 1,
            y: 1 - (point.y / canvas.clientHeight) * 2,
          },
          aspect(),
          window.matchMedia('(pointer: coarse)').matches,
          (at) => rig.project(at),
        );
        if (target !== undefined) {
          isPressUsed = true;
          stop();
          bin.emp.shoot(target);
          return;
        }
      }
      const hit = intoHall(pointAt(point));
      if (isNew && (bin.radios.point(hit) || bin.orders.point(hit))) {
        isPressUsed = true;
        return;
      }
      if (!isNew && Math.hypot(hit.x - walker.x, hit.z - walker.z) < STEERING_DEAD_ZONE) {
        stop();
        return;
      }
      const closed = world.closedCaves;
      const isHidden = ({ x, z }: Vec2): boolean =>
        closed.some((cave) => isInsideCave(cave, x, z, 0));
      isPressUsed = false;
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
        // W przedmiocie albo postaci nie da się stanąć, więc Pix tylko do nich podchodzi. Akcje wybiera
        // się z kafelków na dole ekranu.
        const item = interactions.pick(hit, isHidden);
        if (item?.approach !== undefined) {
          isPressUsed = true;
          select(item, false);
          return;
        }
        // Kliknięcie w miejsce, do którego nie da się dojść, nie wysyła Pixa gdzie indziej.
        stop();
        marker.showRejected(hit, true);
        return;
      } else {
        marker.showRejected(hit, false);
      }
      showGoal(isNew);
    };
    const tiles = new InteractionTiles(interactions, {
      choose: (item) => {
        select(item, true);
      },
      hold: (item, isHeld) => {
        hold(item, 'tile', isHeld);
      },
    });
    const dash = new Dash();
    const startDash = (): void => {
      if (!input.isActive) {
        return;
      }
      if (handsBusy(state)) {
        ui.toast('toast.tooHeavy');
        return;
      }
      const { x, y } = input.direction;
      if (x !== 0 || y !== 0) {
        dash.start(screenToWorld(x, y));
      } else if (navigator.isActive) {
        // Skok po trasie prowadzi nawigacja i kończy się on u celu.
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

    // Podgląd miejsca na radio chodzi za kursorem. Na telefonie pojawia się pod palcem.
    canvas.addEventListener('pointermove', (event) => {
      if (bin.radios.isPlacing) {
        const { left, top } = canvas.getBoundingClientRect();
        bin.radios.hover(pointAt({ x: event.clientX - left, y: event.clientY - top }));
      }
    });

    // Stopy trzeba ustawić po obliczeniu animacji, a przed przygotowaniem szkieletu.
    scene.onAfterAnimationsObservable.add(() => {
      // W skoku stopy unoszą się razem z ciałem.
      const { lift } = dash;
      pix.placeFeet(walker.velocityX, walker.velocityZ, (x, z) => floorAt(x, z) + lift);
      plugPose = readPlug();
      bin.fitWorn();
    });

    const onFloor = ({ x, z }: Vec2): Vec2 & { y: number } => ({ x, y: floorAt(x, z), z });
    ui.setPlaces({
      home: onFloor(home.threshold),
      edge: onFloor(PLACES.note),
      corner: onFloor(population.guardian.model.node.position),
      container: onFloor(container.lockSpot),
    });
    const owlSpot = (): (Vec2 & { y: number; name: 'map.goal.owl' }) | undefined => {
      const { spot } = bin.owl;
      return spot === undefined ? undefined : { ...spot, y: floorAt(spot.x, spot.z) };
    };
    const updateMap = (): void => {
      const { goal } = story;
      ui.setMap({
        pix: { x: walker.x, y: walker.y, z: walker.z, yaw: walker.yaw },
        goal: goal === undefined ? undefined : onFloor(goal),
        quest: printerQuest.spot ?? office.spot ?? owlSpot(),
        // Medusy pokazuje tylko czynna sowa, a znaczniki bez sygnału bledną.
        medusas: bin.owl.watch.spotted,
        floor: floorAt,
      });
    };

    const markOf = (goal: { x: number; y: number; z: number } | undefined): GoalMark | undefined => {
      if (goal === undefined) {
        return undefined;
      }
      return markPoint(rig.view, walker, goal);
    };

    /** Zakłócenie obrazu tam, gdzie ma spaść złom. Interfejs jest nad płótnem, więc go nie rusza. */
    const glitchAt = new Vector3();
    const showGlitch = (): void => {
      const { at, radius, strength } = bin.drops.glitch;
      glitchAt.set(at.x, at.y + 2, at.z);
      const isCalm = isMotionReduced();
      postProcessing.setGlitch({
        ...rig.project(glitchAt),
        radius: radius / (2 * rig.view.halfHeight),
        strength: strength * (isCalm ? 0.5 : 1),
        time: isCalm ? 0 : atmosphere.time,
        motion: isCalm ? 0 : 1,
      });
    };

    /** Kafelki akcji, zryw i strzałka celu. Znikają, gdy gracz nie steruje Pixem. */
    const updateScreen = (isFree: boolean, elapsed: number): void => {
      const speed = Math.hypot(walker.velocityX, walker.velocityZ);
      const isRunning = dash.isActive || speed > (WALK_SPEED + RUN_SPEED) / 2;
      // Ta sama mapa wysokości zatrzymuje krople na dachach.
      const isInRain = atmosphere.rain > 0 && surfaceHeight(walker.x, walker.z) < walker.y + ROOF_HEIGHT;
      ui.setActivity(
        {
          motion: isRunning ? 'run' : speed > STANDING_SPEED ? 'walk' : 'stand',
          isBusy: !isFree,
          isInRain,
        },
        elapsed,
      );
      // Ręce zajęte rzeczą albo narzędziem zostają na swoim miejscu.
      const areHandsFree = puppet.pose.right.weight === 0 && puppet.pose.left.weight === 0 && Object.values(state.bin.store.all).every(({ at }) => at.in !== 'hands');
      rainWait = Math.max(0, rainWait - elapsed);
      if (isInRain && isFree && speed < STANDING_SPEED && rainWait === 0 && areHandsFree && !reflexes.isActive) {
        rainWait = 45;
        reflexes.react('rain');
      }
      reflexes.update(elapsed, speed > STANDING_SPEED, !isFree);
      ui.setRunning(input.isRunning);
      ui.setDashWait(dash.wait);
      if (!isFree) {
        tiles.suspend();
      }
      ui.setTiles(isFree ? tiles.update(walker) : NO_TILES);
      const { spot } = printerQuest;
      const mark = (at: ReturnType<typeof owlSpot> | typeof spot): GoalMark | undefined =>
        isFree && at !== undefined ? markOf({ ...at, y: at.y + 1 }) : undefined;
      const [printer, owl, room] = [mark(spot), mark(owlSpot()), mark(office.spot)];
      ui.setGoal(isFree ? markOf(story.goal) : undefined, {
        ...(printer === undefined ? {} : { printer }),
        ...(owl === undefined ? {} : { owl }),
        ...(room === undefined ? {} : { office: room }),
      });
      ui.showWaypoint(isFree ? (point) => markPoint(rig.view, walker, point) : undefined);
      ui.setTools(bin.tools);
    };

    const update = (elapsed: number): void => {
      const isAwake = ui.isPlaying && !story.isBusy && !director.isActive;
      // Porażony Pix niczym nie steruje, ale Medusy mogą go trafić.
      const isFree = isAwake && !bin.emp.isShocked;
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
      if (moving !== population.moving || loose !== bin.obstacles) {
        ({ moving } = population);
        loose = bin.obstacles;
        pathfinder.setMoving([...moving, ...loose]);
      }
      const { carried } = bin;
      const gait =
        carried !== undefined
          ? carryGait(PIX_GAIT, carried)
          : input.isRunning
            ? PIX_RUN_GAIT
            : PIX_GAIT;
      if (!isFree) {
        dash.stop();
      }
      let blend = 1;
      if (director.isActive) {
        director.update(elapsed);
        dash.update(elapsed);
        previous = { ...walker };
      } else {
        blend = simulation.advance(elapsed, (dt) => {
          previous = { ...walker };
          // Dojście do celu mogło w poprzednim kroku rozpocząć scenkę.
          if (!director.isActive) {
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
          }
          dash.update(dt);
        });
      }
      if (!navigator.isActive) {
        marker.hideGoal();
      }
      const mix = (from: number, to: number): number => from + (to - from) * blend;
      pix.node.position.set(
        mix(previous.x, walker.x),
        mix(previous.y, walker.y) + puppet.lift + dash.lift,
        mix(previous.z, walker.z),
      );
      pix.node.rotation.y = previous.yaw + shortestAngle(previous.yaw, walker.yaw) * blend;
      // Zryw to skok, więc nogi nie przebierają szybciej niż w biegu.
      const speed = Math.hypot(walker.velocityX, walker.velocityZ);
      pix.animate(Math.min(RUN_SPEED, speed), elapsed);

      focus.copyFrom(pix.node.position);
      focus.y += FOCUS_HEIGHT;
      // Kadr wyprzedza prawdziwy ruch Pixa, a nie kliknięty cel, więc nie skacze po trasie.
      const velocity = director.isActive
        ? { x: 0, z: 0 }
        : { x: walker.velocityX, z: walker.velocityZ };
      rig.shake = bin.drops.shakeFor(walker) * (isMotionReduced() ? 0 : 1);
      depart(elapsed);
      rig.update(focus, elapsed, aspect(), velocity);
      atmosphere.time += elapsed;
      atmosphere.focus.copyFrom(rig.focus);
      atmosphere.look.copyFrom(rig.look);
      atmosphere.hero.copyFrom(focus);
      atmosphere.heroRadius = Math.max(2.2, Math.min(6, rig.view.halfHeight * 0.75));
      atmosphere.viewWidth = rig.view.halfWidth * 2;
      world.update(walker.x, walker.z, elapsed, rig.view);
      scrap.update(atmosphere.time, rig.view, engine.getRenderHeight(), walker);
      container.cull(rig.view);
      office.update(elapsed, rig.view);
      devices.update(atmosphere.time, rig.view, engine.getRenderHeight(), walker);
      container.update(elapsed, walker);
      desk.update(elapsed, rig.view);
      homeLife.update(elapsed);
      homeRoom.update(elapsed, rig.view, engine.getRenderHeight());
      shineHome(atmosphere, homeRoom.lights);
      pix.hasSilhouette =
        desk.user !== 'pix' && !homeLife.isPixSeated && !rebirth.isWorking && rig.orbit === undefined;
      rebirth.update(elapsed);
      health.update(elapsed, ui.isPlaying);
      chest.set(walker.x, walker.y + FOCUS_HEIGHT, walker.z);
      Object.assign(population.medusas.preySpeed, velocity);
      const hits = population.update(
        elapsed,
        atmosphere.time,
        walker,
        // Podczas rozmów i scenek gracz nie może uciec, więc MEDUSY wtedy nie strzelają.
        isAwake ? chest : undefined,
        rig.view,
        engine.getRenderHeight(),
      );
      if (hits > 0) {
        health.hit(HEALTH.laser);
        story.learn('laser');
      }
      ui.setAlert(bin.emp.isShocked && isAwake ? 'shock' : isFree ? population.medusas.alert : 'none');
      bin.update(elapsed, rig.view, {
        speed,
        pace: dash.isActive ? 'dash' : speed > (WALK_SPEED + RUN_SPEED) / 2 ? 'run' : 'quiet',
        isFree,
        hasStarted: ui.hasStarted,
        pixelsHigh: engine.getRenderHeight(),
      });
      showGlitch();
      story.update(elapsed, rig.view, ui.hasStarted);
      questProps.update(elapsed, rig.view, engine.getRenderHeight());
      bits.update(elapsed, atmosphere.time, rig.view, walker, isFree ? collectBits : undefined);
      updateScreen(isFree, elapsed);
      updateMap();
      lighting.update(rig.view, focus, elapsed);
      rain.update(rig.view, atmosphere, engine.getRenderHeight());
      marker.update(elapsed, atmosphere.time);
      reflections.update(rig.view, atmosphere);
      scene.render();
    };

    scene.blockMaterialDirtyMechanism = false;
    update(0);
    await warmUp(scene, [
      ...world.meshes,
      ...scrap.meshes,
      ...population.meshes,
      ...container.meshes,
      ...desk.meshes,
      ...homeRoom.meshes,
      ...props.meshes,
      ...questProps.meshes,
      ...devices.meshes,
      ...bits.meshes,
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
        tiles.suspend();
        ui.setTiles(NO_TILES);
      },
      toggleRun: () => {
        input.isRunLocked = !input.isRunLocked;
      },
      dash: startDash,
      useBattery: () => {
        if (!story.isBusy) {
          health.useBattery();
        }
      },
      useEmp: () => {
        if (ui.isPlaying && !story.isBusy && !director.isActive && !bin.emp.isShocked) {
          bin.useEmp();
        }
      },
      switchEmp: () => {
        if (ui.isPlaying && !story.isBusy) {
          bin.switchEmp();
        }
      },
      toggleOwl: () => {
        if (!story.isBusy) {
          bin.toggleOwl();
        }
      },
      inspect: () => ({ scene, postProcessing, lod: () => 'sterty wg odległości' }),
      setDetail: (detail, scale) => {
        postProcessing.setDetail(detail, scale);
        reflections.isLight = detail === 'light';
      },
      resetCamera,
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

/** Oddaje przeglądarce chwilę między etapami, więc menu i pasek wczytywania się nie zatrzymują. */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve);
  });
}

/** Najwięcej kroków, w których Patch kończy zajęcie, i czas jednego kroku w sekundach. */
const MOL_RUSH = 1200;
const MOL_RUSH_STEP = 0.05;

/** Pix pada najchętniej bokiem do kamery, bo wtedy najlepiej go widać. */
const ACROSS_VIEW = -Math.PI / 4;

/** Kierunek, przy którym za plecami Pixa jest dość podłogi, żeby się położyć. */
function roomToFall(grid: NavGrid, { x, z, yaw }: Vec2 & { yaw: number }): number {
  const side =
    Math.abs(shortestAngle(yaw, ACROSS_VIEW)) <= Math.PI / 2 ? ACROSS_VIEW : ACROSS_VIEW + Math.PI;
  for (const turn of [0, 0.4, -0.4, Math.PI, 0.9, -0.9, 1.6, -1.6, 2.3, -2.3]) {
    const angle = side + turn;
    const isFree = [0.6, 1.1].every(
      (back) => grid.clearance(x - Math.sin(angle) * back, z - Math.cos(angle) * back) > 0.3,
    );
    if (isFree) {
      return angle;
    }
  }
  return yaw;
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
