import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import { describe, expect, it } from 'vitest';
import { BodyPoser, createBodyPose } from '../src/game/animation/bodyPose.js';

/** Najprostszy szkielet z kośćmi, których szuka BodyPoser: nazwa, rodzic i położenie. */
const BONES: readonly (readonly [string, string, number, number, number])[] = [
  ['Torso', '', 0, 1, 0], ['Head', 'Torso', 0, 0.5, 0],
  ...(['L', 'R'] as const).flatMap((side) => {
    const s = side === 'L' ? 1 : -1;
    return [
      [`UpperArm_${side}`, 'Torso', 0.3 * s, 0.3, 0], [`Elbow_${side}`, `UpperArm_${side}`, 0, -0.3, 0], [`Wrist_${side}`, `Elbow_${side}`, 0, -0.3, 0],
      [`Thumb_1_${side}`, `Wrist_${side}`, 0, -0.03, 0.05],
      ...['Index', 'Middle', 'Ring'].flatMap((name) => [[`${name}_1_${side}`, `Wrist_${side}`, 0, -0.08, 0], [`${name}_2_${side}`, `${name}_1_${side}`, 0, -0.05, 0]] as [string, string, number, number, number][]),
      [`Thigh_${side}`, '', 0.15 * s, 0.9, 0], [`Knee_${side}`, `Thigh_${side}`, 0, -0.45, 0], [`Ankle_${side}`, `Knee_${side}`, 0, -0.4, 0],
    ] as [string, string, number, number, number][];
  }),
];

describe('poza ciała', () => {
  it('głowa zachowuje zadany obrót w każdej klatce, zamiast wirować', () => {
    const scene = new Scene(new NullEngine());
    const root = new TransformNode('root', scene);
    const nodes = new Map<string, TransformNode>();
    for (const [name, parent, x, y, z] of BONES) {
      const node = new TransformNode(name, scene);
      node.rotationQuaternion = Quaternion.Identity();
      node.position.set(x, y, z);
      node.parent = nodes.get(parent) ?? root;
      nodes.set(name, node);
    }
    root.computeWorldMatrix(true);
    const poser = new BodyPoser(root, nodes);
    const head = nodes.get('Head');
    const pose = createBodyPose();
    // Sam skręt głowy, bez pochylenia ciała. Właśnie wtedy macierze kości były nieświeże.
    pose.headYaw = 0.4;
    pose.headPitch = 0.2;
    const seen: number[] = [];
    for (let frame = 0; frame < 30; frame++) {
      poser.restore();
      poser.apply(pose);
      for (const node of nodes.values()) {
        node.computeWorldMatrix(true);
      }
      seen.push(2 * Math.acos(Math.min(1, Math.abs(head?.rotationQuaternion?.w ?? 0))));
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(1e-3);
    expect(seen[0]).toBeGreaterThan(0.3);
  });
});
