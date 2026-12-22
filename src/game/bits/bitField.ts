import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { GAME_SCALE } from '../gameScale.js';
import type { AtmosphereSource } from '../models.js';
import type { Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import type { StoryState } from '../story/state.js';
import type { TheBinModels } from '../theBinModels.js';
import { isInFrame, type ViewArea } from '../view.js';
import { BIT_FINDS, type BitFind } from './bits.js';
import { CHIP_THICKNESS, ChipHeaps, type ChipHeap, type ChipPose } from './chipHeap.js';

/** Powiększenie chipów na podłodze, żeby było je widać z daleka. */
const SCALE = 0.85 * GAME_SCALE.items;
/** Z tej odległości Pix zbiera garść, przechodząc obok. */
export const PICKUP_RADIUS = 1.1;
/** Garść piętro wyżej albo niżej, za krawędzią platformy, nie daje się zebrać. */
const PICKUP_HEIGHT = 1;
/** Czas lotu chipów do Pixa w sekundach i wysokość łuku w metrach. */
const FLIGHT = { time: 0.38, arc: 0.5, target: 0.5 * GAME_SCALE.pix };
/** Kąt złotego podziału rozkłada chipy równo, bez widocznych rzędów. */
const GOLDEN_ANGLE = 2.39996;

interface Heap extends ChipHeap {
  find: BitFind;
  /** Czas lotu do Pixa. Undefined oznacza, że garść leży na podłodze. */
  flight: number | undefined;
}

/** Chipy rozrzucone po mapie. Pix zbiera je, gdy przechodzi obok. */
export class BitField {
  readonly meshes: readonly Mesh[];
  readonly #heaps: Heap[];
  readonly #chips: ChipHeaps;

  constructor(
    models: TheBinModels,
    scene: Scene,
    atmosphere: AtmosphereSource,
    grid: NavGrid,
    state: StoryState,
  ) {
    this.#chips = new ChipHeaps(models, scene, atmosphere);
    this.#heaps = BIT_FINDS.filter(({ id }) => !state.bitsFound.includes(id)).map((find) => {
      const heap = this.#chips.create(`Bits ${find.id}`, scatter(find));
      heap.node.scaling.setAll(SCALE);
      heap.node.position.set(find.x, grid.floorHeight(find.x, find.z) ?? 0, find.z);
      return { ...heap, find, flight: undefined };
    });
    this.meshes = this.#heaps.flatMap(({ meshes }) => meshes);
  }

  /** `collect` dopisuje garść do stanu gry. Bez niego Pix niczego teraz nie zbiera. */
  update(
    dt: number,
    time: number,
    view: ViewArea,
    pix: Vec2 & { y: number },
    collect: ((find: BitFind) => void) | undefined,
  ): void {
    this.#chips.glow(0.7 + 0.3 * Math.sin(time * 3));
    for (let index = this.#heaps.length - 1; index >= 0; index--) {
      const heap = this.#heaps[index];
      if (heap === undefined) {
        continue;
      }
      const { node, find } = heap;
      if (heap.flight === undefined) {
        const isNear =
          Math.hypot(find.x - pix.x, find.z - pix.z) < PICKUP_RADIUS &&
          Math.abs(node.position.y - pix.y) < PICKUP_HEIGHT;
        if (collect === undefined || !isNear) {
          node.setEnabled(isInFrame(view, node.position, SCALE));
          continue;
        }
        heap.flight = 0;
        collect(find);
      }
      heap.flight += dt;
      const share = Math.min(1, heap.flight / FLIGHT.time);
      if (share === 1) {
        node.setEnabled(false);
        this.#heaps.splice(index, 1);
        continue;
      }
      node.setEnabled(true);
      const ease = share * share;
      node.position.x = find.x + (pix.x - find.x) * ease;
      node.position.z = find.z + (pix.z - find.z) * ease;
      node.position.y = pix.y + FLIGHT.target * ease + FLIGHT.arc * Math.sin(Math.PI * share);
      node.rotation.y = share * 3;
      node.scaling.setAll(SCALE * (1 - 0.85 * ease));
    }
  }
}

/** Układ garści na podłodze. Zależy tylko od jej numeru, więc po wczytaniu gry jest taki sam. */
function scatter({ id, amount }: BitFind): ChipPose[] {
  let seed = 0;
  for (const letter of id) {
    seed = (seed * 31 + letter.charCodeAt(0)) % 9973;
  }
  return Array.from({ length: amount }, (_, index) => {
    const angle = seed + index * GOLDEN_ANGLE;
    const distance = amount === 1 ? 0 : 0.17 * Math.sqrt(index + 0.6);
    const turn = seed * 1.7 + index * 2.1;
    return {
      position: new Vector3(
        distance * Math.sin(angle),
        CHIP_THICKNESS / 2 + 0.012,
        distance * Math.cos(angle),
      ),
      rotation: Quaternion.RotationYawPitchRoll(turn, 0.09 * Math.sin(turn * 3), 0),
    };
  });
}
