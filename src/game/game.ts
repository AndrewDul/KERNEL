import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Atmosphere } from './atmosphere.js';
import { CameraRig } from './cameraRig.js';
import { Character } from './character.js';
import { loadLayout } from './files.js';
import { FixedStep } from './fixedStep.js';
import { loadGameModels } from './gameModels.js';
import { pickGround, type GroundHit } from './groundPick.js';
import { GameInput, type Point } from './input.js';
import { Interactions } from './interactions.js';
import { readCaves, readLocalLights } from './layout.js';
import { Lighting } from './lighting.js';
import { warmUp } from './warmUp.js';
import {
  createWalker,
  PIX_RADIUS,
  screenToWorld,
  shortestAngle,
  stepWalker,
} from './movement.js';
import type { NavGrid } from './navGrid.js';
import { Navigator } from './navigator.js';
import { Pathfinder } from './pathfinder.js';
import { CONTAINER } from './population.config.js';
import { Population, resolvePlacement } from './population.js';
import { createPostProcessing } from './postprocess.js';
import { RestoreContainer } from './props/restoreContainer.js';
import type { Quality } from './quality.js';
import { Rain } from './rain.js';
import { Reflections } from './reflections.js';
import { PIX_START } from './start.js';
import type { SurfaceMap } from './surfaceMap.js';
import { TargetMarker } from './targetMarker.js';
import { BinWorld, createNavGrid } from './world.js';

/** Punkt, na który patrzy kamera, jest na wysokości tułowia. */
const FOCUS_HEIGHT = 0.5;
/** Najkrótszy odstęp między wyznaczeniami trasy podczas prowadzenia, w sekundach. */
const STEERING_INTERVAL = 0.1;
/** Bliżej Pixa niż ta odległość prowadzenie go nie rusza, więc nie drepcze w miejscu. */
const STEERING_DEAD_ZONE = 0.25;

/** Promień w metrach, w którym otwarcie kontenera zmienia przejścia. */
const CONTAINER_REFRESH = 7;

/** Szerokość łagodnego brzegu podłogi w teksturze dla shaderów, w komórkach po 20 cm. */
const EDGE_CELLS = 2;

export interface Game {
  update: (elapsed: number) => void;
  dispose: () => void;
}

export async function createGame(
  engine: AbstractEngine,
  canvas: HTMLCanvasElement,
  quality: Quality,
  onProgress: (fraction: number) => void,
): Promise<Game> {
  const scene = new Scene(engine);
  // Układ glTF i współrzędne z The_Bin_layout.json są prawoskrętne.
  scene.useRightHandedSystem = true;
  scene.skipPointerMovePicking = true;

  try {
    const [layout, models] = await Promise.all([
      loadLayout(),
      loadGameModels(scene, quality, onProgress),
    ]);

    const mapSize = layout.grid.size_uv[0];
    const grid = createNavGrid(models.collision, mapSize);
    models.collision.dispose();
    const floorAt = (x: number, z: number): number => grid.floorHeight(x, z) ?? 0;
    const caves = readCaves(layout);
    const world = new BinWorld(models.map, models.mapCopies, caves);
    const surfaceHeight = (x: number, z: number): number => world.surface.height(x, z);
    const reflections = new Reflections(scene, quality, world.inView);

    // Materiały postaci i kontenera czytają stan otoczenia, który powstaje dopiero poniżej.
    const ambience: { current?: Atmosphere } = {};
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
      world.surface.addMesh(mesh);
    }
    grid.addStructure(container.shape.structure);

    const population = new Population(
      models.population,
      scene,
      () => ambience.current,
      layout,
      caves,
      grid,
      surfaceHeight,
      PIX_RADIUS,
    );
    const pathfinder = new Pathfinder(grid, mapSize);
    pathfinder.setObstacles(population.fixed);
    pathfinder.setMoving(population.moving);
    const navigator = new Navigator(pathfinder);
    const interactions = new Interactions();
    interactions.add(container.interactable);

    const atmosphere = new Atmosphere(
      world.spill,
      createSurfaceTexture(scene, world.surface, grid),
      reflections.mirrors,
    );
    ambience.current = atmosphere;
    world.show(atmosphere);
    const lighting = await Lighting.create(
      scene,
      quality,
      readLocalLights(layout),
      world.inView,
    );

    const pix = new Character('Pix', models.pix, scene, () => atmosphere);
    for (const { meshes } of [pix, population, container]) {
      lighting.addCharacter(meshes);
      reflections.addCharacter(meshes);
    }

    const walker = createWalker(grid, PIX_START.x, PIX_START.z, PIX_START.yaw);
    let previous = { ...walker };
    const focus = new Vector3(walker.x, walker.y + FOCUS_HEIGHT, walker.z);
    const aspect = (): number => engine.getRenderWidth() / engine.getRenderHeight();
    const rig = new CameraRig(scene, focus, aspect());
    createPostProcessing(scene, rig.camera, quality, rig.view);
    const rain = new Rain(scene, quality, atmosphere);
    const marker = new TargetMarker(scene);
    const simulation = new FixedStep(1 / 60);

    const pointAt = (point: Point): GroundHit =>
      pickGround(
        rig.view,
        (point.x / canvas.clientWidth) * 2 - 1,
        1 - (point.y / canvas.clientHeight) * 2,
        // Odsłonięte wnętrze klika się przez dach, którego akurat nie widać.
        (x, z) =>
          world.isOpenInterior(x, z) || container.isOpenInterior(x, z)
            ? floorAt(x, z)
            : surfaceHeight(x, z),
      );

    let steeringAge = 0;
    /** Wciśnięcie trafiło w obiekt z akcją od razu, więc do puszczenia nie prowadzi Pixa. */
    let isPressUsed = false;
    const stop = (): void => {
      navigator.cancel();
      marker.hideGoal();
    };
    /** Wysyła Pixa we wskazane miejsce. `isNew` odróżnia kliknięcie od ciągłego prowadzenia. */
    const aim = (point: Point, isNew: boolean): void => {
      steeringAge = 0;
      const hit = pointAt(point);
      if (!isNew && Math.hypot(hit.x - walker.x, hit.z - walker.z) < STEERING_DEAD_ZONE) {
        stop();
        return;
      }
      const item = isNew ? interactions.pick(hit) : undefined;
      isPressUsed = item !== undefined && item.approach === undefined;
      if (item !== undefined && item.approach === undefined) {
        stop();
        if (container.blocksDoors(walker)) {
          // Pix najpierw schodzi z drogi skrzydłom, a kontener otwiera się, gdy stanie obok.
          navigator.goTo(walker, container.safeSpot, item.perform);
        } else {
          item.perform();
        }
        return;
      }
      const route = navigator.goTo(walker, item?.approach ?? hit, () => {
        if (item?.approach !== undefined) {
          walker.yaw = item.approach.yaw;
          item.perform();
        }
      });
      if (route?.exact === true) {
        marker.hideRejected();
      } else {
        marker.showRejected(hit, isNew);
      }
      const goal = navigator.goal;
      if (goal !== undefined) {
        marker.showGoal(
          { x: goal.x, y: floorAt(goal.x, goal.z), z: goal.z },
          floorNormal(grid, goal.x, goal.z),
          isNew,
        );
      }
    };
    const input = new GameInput(canvas, {
      onTarget: (point) => {
        aim(point, true);
      },
      onCancel: stop,
      onZoom: (factor) => {
        rig.zoomBy(factor, aspect());
      },
    });

    // Stopy trzeba ustawić po obliczeniu animacji, a przed przygotowaniem szkieletu.
    scene.onAfterAnimationsObservable.add(() => {
      pix.placeFeet(walker.velocityX, walker.velocityZ, floorAt);
    });

    const update = (elapsed: number): void => {
      input.update(elapsed);
      isPressUsed &&= input.isPressed;
      steeringAge += elapsed;
      const keys = input.direction;
      const usesKeyboard = keys.x !== 0 || keys.y !== 0;
      if (usesKeyboard) {
        navigator.cancel();
      } else if (input.held !== undefined && !isPressUsed && steeringAge >= STEERING_INTERVAL) {
        aim(input.held, false);
      }
      const manual = screenToWorld(keys.x, keys.y);
      const blend = simulation.advance(elapsed, (dt) => {
        previous = { ...walker };
        const direction = usesKeyboard ? manual : navigator.steer(walker, dt);
        stepWalker(walker, direction, grid, pathfinder.obstacles, dt);
      });
      if (!navigator.isActive) {
        marker.hideGoal();
      }
      const mix = (from: number, to: number): number => from + (to - from) * blend;
      pix.node.position.set(
        mix(previous.x, walker.x),
        mix(previous.y, walker.y),
        mix(previous.z, walker.z),
      );
      pix.node.rotation.y = previous.yaw + shortestAngle(previous.yaw, walker.yaw) * blend;
      pix.animate(Math.hypot(walker.velocityX, walker.velocityZ), elapsed);

      focus.copyFrom(pix.node.position);
      focus.y += FOCUS_HEIGHT;
      rig.update(focus, elapsed, aspect());
      atmosphere.time += elapsed;
      atmosphere.focus.copyFrom(rig.focus);
      atmosphere.hero.copyFrom(focus);
      atmosphere.heroRadius = Math.max(2.2, Math.min(6, rig.view.halfHeight * 0.75));
      atmosphere.viewWidth = rig.view.halfWidth * 2;
      world.update(walker.x, walker.z, elapsed, rig.view);
      container.update(elapsed, walker);
      population.update(elapsed, atmosphere.time, walker, rig.view, engine.getRenderHeight());
      lighting.update(rig.view, focus, elapsed);
      rain.update(rig.view, atmosphere, engine.getRenderHeight());
      marker.update(elapsed, atmosphere.time);
      reflections.update(rig.view, atmosphere);
      scene.render();
    };

    update(0);
    await warmUp(scene, [...world.meshes, ...population.meshes, ...container.meshes]);
    return {
      update,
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
