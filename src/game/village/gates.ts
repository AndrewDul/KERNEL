import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Interactable, Interactions } from '../interactions.js';
import type { Vec2 } from '../movement.js';
import { distanceToBox, toWorld, type BoxFootprint, type Structure } from '../structures.js';
import { isNearFrame, type ViewArea } from '../view.js';
import type { VillageMaterials } from './materials.js';
import type { SectorContent } from './sectors.js';
import { buildPart, loadModel } from './villageGlb.js';
import type { GatePlan } from './world.js';

/** Zawias w układzie furtki i połowa szerokości skrzydła, jak w tools/village/props.py. */
const HINGE_X = -1.27;
const LEAF_HALF = 1.265;
const LEAF_DEPTH = 0.06;
/** Skrzydło otwiera się do wnętrza posesji i staje tuż za kątem prostym. */
const OPEN_ANGLE = 1.72;
const SWING_TIME = 0.9;
const REACH = 2.2;
/** Odstęp, przy którym zamykające się skrzydło nie uderzy Pixa. */
const SAFE = 0.72;
const FAR_ZOOM = 26;

/** Miejsce skrzydła na mapie ruchu przy otwarciu od 0 do 1. */
export function leafBox(plan: Pick<GatePlan, 'x' | 'z' | 'yaw'>, open: number): BoxFootprint {
  const yaw = (plan.yaw * Math.PI) / 180;
  const angle = open * OPEN_ANGLE;
  const hinge = { x: plan.x, z: plan.z, yaw };
  const centre = toWorld(
    hinge,
    HINGE_X + Math.cos(angle) * LEAF_HALF,
    -Math.sin(angle) * LEAF_HALF,
  );
  return { ...centre, yaw: yaw + angle, halfX: LEAF_HALF, halfZ: LEAF_DEPTH };
}

export class Gate {
  readonly plan: GatePlan;
  readonly structure: Structure;
  isOpen: boolean;
  /** Bieżące położenie skrzydła od 0 (zamknięte) do 1. */
  swing: number;

  constructor(plan: GatePlan, isOpen: boolean) {
    this.plan = plan;
    this.isOpen = isOpen;
    this.swing = isOpen ? 1 : 0;
    this.structure = {
      x: plan.x,
      z: plan.z,
      radius: 3.9,
      solids: [leafBox(plan, this.swing)],
      floorAt: () => undefined,
    };
  }

  /** Miejsce klamki na bieżącym położeniu skrzydła. */
  handle(): Vec2 {
    const swing = this.swing * this.swing * (3 - 2 * this.swing);
    const { x, z, yaw } = leafBox(this.plan, swing);
    const far = LEAF_HALF * 0.82;
    return { x: x + Math.cos(yaw) * far, z: z - Math.sin(yaw) * far };
  }

  /** Kolizja przestawia się od razu, a skrzydło dogania ją animacją. */
  toggle(): void {
    this.isOpen = !this.isOpen;
    this.structure.solids = [leafBox(this.plan, this.isOpen ? 1 : 0)];
  }

  /** Czy skrzydło po przestawieniu nie trafi w Pixa. */
  isFree(pix: Vec2): boolean {
    return [0, 0.25, 0.5, 0.75, 1].every(
      (open) => distanceToBox(leafBox(this.plan, open), pix.x, pix.z) > SAFE,
    );
  }
}

interface GateBody {
  gate: Gate;
  node: TransformNode;
  levels: Mesh[][];
  leaves: Mesh[];
}

/** Furtki posesji. Stan każdej zapisuje się pod jej stałym identyfikatorem. */
export class Gates {
  readonly all: readonly Gate[];
  /** Scenka z dłonią na klamce. Bez niej furtka przestawia się od razu. */
  touch: ((gate: Gate) => void) | undefined;
  readonly #scene: Scene;
  readonly #materials: VillageMaterials;
  readonly #firstLod: number;
  readonly #bodies = new Set<GateBody>();

  constructor(
    scene: Scene,
    plans: readonly GatePlan[],
    materials: VillageMaterials,
    firstLod: number,
    saved: Readonly<Record<string, boolean>>,
  ) {
    this.#scene = scene;
    this.#materials = materials;
    this.#firstLod = firstLod;
    this.all = plans.map((plan) => new Gate(plan, saved[plan.id] ?? plan.open));
  }

  /** Furtki przestawione przez gracza. */
  get state(): Record<string, boolean> {
    return Object.fromEntries(
      this.all
        .filter(({ plan, isOpen }) => isOpen !== plan.open)
        .map(({ plan, isOpen }) => [plan.id, isOpen]),
    );
  }

  addInteractions(
    interactions: Interactions,
    pix: () => Vec2,
    onToggle: (gate: Gate) => void,
  ): void {
    for (const gate of this.all) {
      const { id, x, y, z } = gate.plan;
      const item: Interactable = {
        id: `${id}/przestaw`,
        kind: 'door',
        subject: { id, name: 'object.gate' },
        x,
        y: y + 0.6,
        z,
        pickRadius: 1.1,
        reach: REACH,
        label: () => (gate.isOpen ? 'prompt.gateClose' : 'prompt.gateOpen'),
        perform: () => {
          if (this.touch !== undefined) {
            this.touch(gate);
          } else if (gate.isFree(pix())) {
            gate.toggle();
            onToggle(gate);
          }
        },
      };
      interactions.add(item);
    }
  }

  readonly load = async (sector: string): Promise<SectorContent | undefined> => {
    const gates = this.all.filter(({ plan }) => plan.sector === sector);
    if (gates.length === 0) {
      return undefined;
    }
    const models = await Promise.all(
      [0, 1].map((level) => loadModel(`furtka_LOD${String(Math.max(level, this.#firstLod))}`)),
    );
    const bodies = gates.map((gate): GateBody => {
      const { id, x, y, z, yaw } = gate.plan;
      const node = new TransformNode(id, this.#scene);
      node.position.set(x, y, z);
      node.rotation.y = (yaw * Math.PI) / 180;
      const leaves: Mesh[] = [];
      const levels = models.map((model) =>
        model.parts.map((part) => {
          const mesh = buildPart(
            `${id}/${part.name}`,
            part,
            this.#scene,
            this.#materials.solid,
          );
          mesh.parent = node;
          mesh.position.fromArray(part.pivot);
          if (part.hinge !== 0) {
            leaves.push(mesh);
          }
          return mesh;
        }),
      );
      return { gate, node, levels, leaves };
    });
    for (const body of bodies) {
      this.#bodies.add(body);
    }
    return {
      dispose: () => {
        for (const body of bodies) {
          this.#bodies.delete(body);
          body.node.dispose();
        }
      },
    };
  };

  readonly casters = (): AbstractMesh[] =>
    [...this.#bodies].flatMap(({ node, levels }) =>
      node.isEnabled() ? levels.flat().filter((mesh) => mesh.isEnabled()) : [],
    );

  update(elapsed: number, view: ViewArea): void {
    for (const gate of this.all) {
      const goal = gate.isOpen ? 1 : 0;
      const step = elapsed / SWING_TIME;
      gate.swing += Math.min(step, Math.max(-step, goal - gate.swing));
    }
    const level = view.halfHeight * 2 > FAR_ZOOM ? 1 : 0;
    for (const { gate, node, levels, leaves } of this.#bodies) {
      const { x, y, z } = gate.plan;
      const isVisible = isNearFrame(view, { x, y, z }, 4);
      node.setEnabled(isVisible);
      if (!isVisible) {
        continue;
      }
      for (const [index, meshes] of levels.entries()) {
        for (const mesh of meshes) {
          mesh.setEnabled(index === level);
        }
      }
      const { swing } = gate;
      const angle = swing * swing * (3 - 2 * swing) * OPEN_ANGLE;
      for (const mesh of leaves) {
        mesh.rotation.y = angle;
      }
    }
  }
}
