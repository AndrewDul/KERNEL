import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { WATER_LEVEL } from './climate.js';
import type { GroundArrays, WaterArrays } from './groundArrays.js';
import { SECTOR } from './worldFile.js';

export { SECTOR } from './worldFile.js';
export { CELL } from './groundArrays.js';

export interface Ground {
  terrain: Mesh;
  water: Mesh | undefined;
}

export function buildGround(
  scene: Scene,
  ground: GroundArrays,
  terrainMaterial: Material,
  waterMaterial: Material,
): Ground {
  const { id, x, z, low, high, positions, normals, indices, water } = ground;
  const terrain = createMesh(`teren ${id}`, scene, positions, indices);
  const engine = scene.getEngine();
  terrain.setVerticesBuffer(new VertexBuffer(engine, normals, VertexBuffer.NormalKind, false));
  addColours(engine, terrain, 'vSplat0', ground.splatA);
  addColours(engine, terrain, 'vSplat1', ground.splatB);
  setBounds(terrain, [x, low, z], [x + SECTOR, high, z + SECTOR]);
  terrain.material = terrainMaterial;
  terrain.receiveShadows = true;
  return {
    terrain,
    water: water && buildWater(scene, ground, water, waterMaterial),
  };
}

/** Tafla wody leży tylko tam, gdzie teren jest poniżej jej poziomu, z niewielkim zapasem. */
function buildWater(
  scene: Scene,
  { id, x, z }: GroundArrays,
  { positions, flow, indices }: WaterArrays,
  material: Material,
): Mesh {
  const water = createMesh(
    `woda ${id}`,
    scene,
    positions,
    indices,
  );
  water.setVerticesBuffer(
    new VertexBuffer(
      scene.getEngine(),
      flow,
      'wFlow',
      false,
      false,
      4,
      false,
      0,
      4,
    ),
  );
  setBounds(
    water,
    [x, WATER_LEVEL - 0.1, z],
    [x + SECTOR, WATER_LEVEL + 0.1, z + SECTOR],
  );
  water.material = material;
  return water;
}

function createMesh(
  name: string,
  scene: Scene,
  positions: Float32Array,
  indices: Uint16Array,
): Mesh {
  const mesh = new Mesh(name, scene);
  mesh.setVerticesBuffer(
    new VertexBuffer(scene.getEngine(), positions, VertexBuffer.PositionKind, false),
  );
  mesh.setIndices(indices, positions.length / 3);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

/** Barwy albo udziały zapisane w bajtach i czytane w shaderze jako 0–1. */
export function addColours(
  engine: AbstractEngine,
  mesh: Mesh,
  kind: string,
  data: Uint8Array,
): void {
  mesh.setVerticesBuffer(
    new VertexBuffer(
      engine,
      data,
      kind,
      false,
      false,
      4,
      false,
      0,
      4,
      VertexBuffer.UNSIGNED_BYTE,
      true,
      true,
    ),
  );
}

export function setBounds(
  mesh: Mesh,
  low: readonly [number, number, number],
  high: readonly [number, number, number],
): void {
  mesh.setBoundingInfo(new BoundingInfo(Vector3.FromArray(low), Vector3.FromArray(high)));
  mesh.doNotSyncBoundingInfo = true;
}
