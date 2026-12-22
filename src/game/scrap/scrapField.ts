import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Vec2 } from '../movement.js';
import type { AtmosphereSource } from '../models.js';
import { SurfacePlugin } from '../surfaceMaterial.js';
import { atlasOf, visibleMeshes, type Atlas, type TheBinModels } from '../theBinModels.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { mergePieces, type Piece } from './mergePieces.js';
import { isMovingPart, MovingParts } from './movingParts.js';
import { EFFECTS, ScrapPlugin } from './scrapPlugin.js';
import type { ScrapItem, ScrapZone } from './zones.js';

/** Najmniejsza liczba pikseli na metr, przy której widać dany wariant. */
export const LEVEL_LIMITS = [70, 34] as const;
/** Powrót do prostszego wariantu wymaga wyraźnie mniejszego obrazu, więc nic nie miga. */
const HYSTERESIS = 0.88;
const VISIBLE = 0x0fffffff;

/** Miejsca obu atlasów bez cieniowania w teksturze ORM. */
const NEUTRAL = { assets: [0.297, 0.422], 'quality-lab': [0.797, 0.016] } as const;

interface Zone {
  /** Siatki kolejnych wariantów. Każda ma tekstury jednego atlasu. */
  levels: readonly (readonly Mesh[])[];
  center: Vector3;
  radius: number;
}

/** Numer wariantu dla gęstości obrazu. `count` to liczba wariantów w danej jakości. */
export function scrapLevel(pixelsPerMetre: number, count: number, current: number): number {
  const limits = LEVEL_LIMITS.slice(LEVEL_LIMITS.length + 1 - count);
  const level = limits.findIndex(
    (limit, index) => pixelsPerMetre >= (current <= index ? limit * HYSTERESIS : limit),
  );
  return level < 0 ? count - 1 : level;
}

/** Macierz elementu sterty w świecie. */
export function itemMatrix({ origin }: ScrapZone, { position, yawDeg }: ScrapItem): Matrix {
  const [x, y, z] = position;
  return Matrix.RotationY((yawDeg * Math.PI) / 180).setTranslationFromFloats(
    origin[0] + x,
    origin[1] + y,
    origin[2] + z,
  );
}

/**
 * Sterty w strefach Z01–Z17. Każda strefa to jedna siatka na atlas w każdym wariancie LOD,
 * a impulsy w przewodach i diody liczy shader. Cienie i odbicia rysuje najprostszy wariant.
 */
export class ScrapField {
  readonly meshes: Mesh[];
  /** Siatki do cieni i odbić w pobliżu kadru. Lista jest odświeżana w miejscu. */
  readonly inView: AbstractMesh[] = [];
  readonly #zones: readonly Zone[];
  readonly #parts: MovingParts;
  #level: number;

  constructor(
    { shapes, shells }: TheBinModels,
    zones: readonly ScrapZone[],
    scene: Scene,
    atmosphere: AtmosphereSource,
  ) {
    for (const shell of Object.values(shells)) {
      // Wtyczki rejestrują się w materiale same.
      new ScrapPlugin(shell);
      new SurfacePlugin(shell, 'scrap', atmosphere);
    }
    const levelsOf = (model: ScrapItem['model']): readonly AssetContainer[] => {
      const levels = shapes.get(model);
      if (levels === undefined) {
        throw new Error(`Brakuje modelu ${model}.`);
      }
      return levels;
    };
    const count = levelsOf('S_Disc_A').length;
    this.#level = count - 1;
    this.#zones = zones.map((zone) => {
      const levels = Array.from({ length: count }, (_, level) => {
        const pieces: Record<Atlas, Piece[]> = { assets: [], 'quality-lab': [] };
        for (const item of zone.instances) {
          const container = levelsOf(item.model)[level];
          if (container !== undefined) {
            pieces[atlasOf(item.model)].push(...readPieces(container, item, zone));
          }
        }
        return (['assets', 'quality-lab'] as const)
          .filter((atlas) => pieces[atlas].length > 0)
          .map((atlas) => {
            const name = `${zone.id} ${atlas} ${String(level)}`;
            // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
            // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
            return mergePieces(name, pieces[atlas], shells[atlas], scene, NEUTRAL[atlas]);
          });
      });
      const boxes = (levels[0] ?? []).map((mesh) => mesh.getBoundingInfo().boundingBox);
      const low = boxes.reduce((min, box) => Vector3.Minimize(min, box.minimumWorld), FAR);
      const high = boxes.reduce(
        (max, box) => Vector3.Maximize(max, box.maximumWorld),
        FAR.negate(),
      );
      return {
        levels,
        center: low.add(high).scale(0.5),
        radius: high.subtract(low).length() / 2,
      };
    });
    this.meshes = this.#zones.flatMap(({ levels }) => levels.flat());
    for (const mesh of this.meshes) {
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
      // O rysowaniu strefy decyduje `update`.
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.setEnabled(false);
    }
    this.#parts = new MovingParts(
      zones.flatMap((zone) =>
        zone.instances.map((item) => ({
          model: item.model,
          container: levelsOf(item.model)[0],
          matrix: itemMatrix(zone, item),
          phase: item.phase,
        })),
      ),
      shells,
      scene,
    );
    this.meshes.push(...this.#parts.meshes);
  }

  /** Siatki do mapy wysokości: kliknięcia, deszcz i trasy MEDUS omijają sterty. */
  get surfaces(): readonly Mesh[] {
    return this.#zones.flatMap(({ levels }) => levels.at(-1) ?? []);
  }

  update(time: number, view: ViewArea, pixelsHigh: number, pix: Vec2): void {
    const count = this.#zones[0]?.levels.length ?? 1;
    this.#level = scrapLevel(pixelsHigh / (view.halfHeight * 2), count, this.#level);
    this.inView.length = 0;
    for (const { levels, center, radius } of this.#zones) {
      const isNear = isNearFrame(view, center, radius);
      for (const [level, meshes] of levels.entries()) {
        const isCaster = level === count - 1;
        const isShown = level === this.#level;
        for (const mesh of meshes) {
          mesh.setEnabled(isNear && (isShown || isCaster));
          // Uproszczony wariant widzą wtedy tylko cienie i odbicia, a nie główna kamera.
          mesh.layerMask = isShown ? VISIBLE : 0;
          if (isNear && isCaster) {
            this.inView.push(mesh);
          }
        }
      }
    }
    this.#parts.update(time, view, pix);
  }
}

const FAR = new Vector3(Infinity, Infinity, Infinity);

function readPieces(container: AssetContainer, item: ScrapItem, zone: ScrapZone): Piece[] {
  const world = itemMatrix(zone, item);
  const isFork = item.model.startsWith('L_Fork');
  const { phase } = item;
  let diode = 0;
  return visibleMeshes(container)
    .filter((mesh) => !isMovingPart(mesh))
    .map((mesh) => {
      const matrix = mesh.computeWorldMatrix(true).multiply(world);
      switch (mesh.material?.name) {
        case 'Signal':
          return {
            mesh,
            matrix,
            effect: isFork
              ? { kind: EFFECTS.forkedWire, phase, time: 12 + 6 * phase }
              : { kind: EFFECTS.wire, phase, time: 7 + 4 * phase },
          };
        case 'StandbyLight':
          return { mesh, matrix, effect: { kind: EFFECTS.standby, phase, time: 0 } };
        case 'Lamp':
          // Trzy diody dysków rozjaśniają się kolejno co pół sekundy.
          return { mesh, matrix, effect: { kind: EFFECTS.drive, phase, time: 0.5 * diode++ } };
        default:
          return { mesh, matrix };
      }
    });
}
