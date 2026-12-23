import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { ViewArea } from '../view.js';
import type { Climate } from './climate.js';
import type { PlantBed } from './plantBeds.js';
import { distanceToView, type SectorContent } from './sectors.js';
import { addColours, SECTOR } from './terrain.js';
import { loadObjects } from './villageObjects.js';
import { loadWorldFile, type WorldFile } from './worldFile.js';

/** Bok kwadratu, który pokazuje się albo znika w całości. */
const PATCH = 8;
const PATCHES = SECTOR / PATCH;
/** Kwadraty włączają się, zanim wejdą w kadr. */
const MARGIN = 2;
/** Jaka część kęp zostaje przy największym oddaleniu i o ile te pozostałe rosną. */
const FAR_SHARE = 0.55;
const FAR_GROW = 0.32;
interface PlantsMeta {
  plants: { name: string; height: number }[];
}

interface Field {
  minX: number;
  minZ: number;
  beds: Map<string, PlantBed>;
}

/** Jeden gatunek: siatka kępy i bufory widocznych egzemplarzy. */
class Species {
  readonly mesh: Mesh;
  readonly height: number;
  readonly #scene: Scene;
  #place = new Float32Array(0);
  #look = new Uint8Array(0);
  #buffers: VertexBuffer[] = [];

  constructor(
    scene: Scene,
    file: WorldFile<PlantsMeta>,
    name: string,
    height: number,
    material: Material,
  ) {
    this.#scene = scene;
    this.height = height;
    const engine = scene.getEngine();
    const mesh = new Mesh(`roślina ${name}`, scene);
    const positions = file.get(`${name}.p`, 'Float32');
    mesh.setVerticesBuffer(
      new VertexBuffer(engine, positions, VertexBuffer.PositionKind, false),
    );
    mesh.setVerticesBuffer(
      new VertexBuffer(
        engine,
        file.get(`${name}.n`, 'Int8'),
        VertexBuffer.NormalKind,
        false,
        false,
        4,
        false,
        0,
        3,
        VertexBuffer.BYTE,
        true,
        true,
      ),
    );
    addColours(engine, mesh, 'vTint', file.get(`${name}.c`, 'Uint8'));
    addColours(engine, mesh, 'vSway', file.get(`${name}.s`, 'Uint8'));
    mesh.setIndices(file.get(`${name}.i`, 'Uint16'), positions.length / 3);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.freezeWorldMatrix();
    mesh.setEnabled(false);
    this.mesh = mesh;
  }

  /** Składa widoczne kwadraty w jeden ciągły bufor. */
  show(parts: readonly { bed: PlantBed; patch: number }[], share: number): void {
    let count = 0;
    const lengths = parts.map(({ bed, patch }) => {
      const size = (bed.starts[patch + 1] ?? 0) - (bed.starts[patch] ?? 0);
      const used = Math.ceil(size * share);
      count += used;
      return used;
    });
    this.mesh.setEnabled(count > 0);
    if (count === 0) {
      this.mesh.forcedInstanceCount = 0;
      return;
    }
    if (count * 4 > this.#place.length) {
      this.#allocate(Math.ceil(count * 1.4));
    }
    let at = 0;
    for (const [index, { bed, patch }] of parts.entries()) {
      const used = lengths[index] ?? 0;
      const from = (bed.starts[patch] ?? 0) * 4;
      this.#place.set(bed.place.subarray(from, from + used * 4), at);
      this.#look.set(bed.look.subarray(from, from + used * 4), at);
      at += used * 4;
    }
    const [place, look] = this.#buffers;
    place?.updateDirectly(this.#place.subarray(0, at), 0);
    look?.updateDirectly(this.#look.subarray(0, at), 0);
    this.mesh.forcedInstanceCount = count;
  }

  #allocate(capacity: number): void {
    const engine = this.#scene.getEngine();
    this.#place = new Float32Array(capacity * 4);
    this.#look = new Uint8Array(capacity * 4);
    const make = (data: Float32Array | Uint8Array, kind: string): VertexBuffer => {
      const isFloat = data instanceof Float32Array;
      return new VertexBuffer(
        engine,
        data,
        kind,
        true,
        false,
        isFloat ? 16 : 4,
        true,
        0,
        4,
        isFloat ? VertexBuffer.FLOAT : VertexBuffer.UNSIGNED_BYTE,
        !isFloat,
        true,
        1,
      );
    };
    this.#buffers = [make(this.#place, 'vPlace'), make(this.#look, 'vLook')];
    for (const buffer of this.#buffers) {
      this.mesh.setVerticesBuffer(buffer);
    }
  }
}

export function loadPlants(): Promise<WorldFile<PlantsMeta>> {
  return loadWorldFile<PlantsMeta>('rosliny.dat');
}

/** Łąki, kwiaty, zboża i trzciny. Każdy gatunek rysuje się jednym poleceniem. */
export class Flora {
  readonly #species = new Map<string, Species>();
  readonly #fields = new Set<Field>();
  readonly #density: number;
  /** Studio graficzne zmniejsza nimi gęstość trawy i kwiatów. */
  grass = 1;
  flowers = 1;
  /** Suma kontrolna widocznych kwadratów. Napisy tworzyłyby śmieci w każdej klatce. */
  #key = NaN;
  #isDirty = false;

  constructor(
    scene: Scene,
    file: WorldFile<PlantsMeta>,
    material: Material,
    density: number,
  ) {
    this.#density = density;
    for (const { name, height } of file.meta.plants) {
      this.#species.set(name, new Species(scene, file, name, height, material));
    }
  }

  readonly load = async (sector: string): Promise<SectorContent> => {
    const { minX, minZ, plants } = await loadObjects(sector, this.#density);
    const field: Field = { minX, minZ, beds: plants };
    this.#fields.add(field);
    this.#isDirty = true;
    return {
      dispose: () => {
        this.#fields.delete(field);
        this.#isDirty = true;
      },
    };
  };

  /** Liczba rysowanych kęp, do testów i narzędzi. */
  get count(): number {
    return [...this.#species.values()].reduce(
      (sum, { mesh }) => sum + (mesh.isEnabled() ? mesh.forcedInstanceCount : 0),
      0,
    );
  }

  update(view: ViewArea, climate: Climate): void {
    const { calm, plants } = climate;
    plants.share = this.#density * this.grass * (1 - calm * (1 - FAR_SHARE));
    plants.grow = 1 + calm * FAR_GROW + (1 - this.#density) * 0.3;
    // Shader zmniejsza kępy płynnie. Bufor tylko pomija te, które i tak już zniknęły.
    const step = Math.ceil(plants.share * 8) / 8;
    const visible: { field: Field; patch: number }[] = [];
    let key = step * 8 + 1 + this.flowers * 0.137;
    for (const field of this.#fields) {
      if (distanceToView(view, field) > MARGIN) {
        continue;
      }
      for (let patch = 0; patch < PATCHES * PATCHES; patch++) {
        const corner = {
          minX: field.minX + (patch % PATCHES) * PATCH,
          minZ: field.minZ + Math.floor(patch / PATCHES) * PATCH,
        };
        if (distanceToView(view, corner, PATCH) < MARGIN) {
          visible.push({ field, patch });
          key = (key * 31 + (corner.minX + 512) * 1024 + corner.minZ + 512) % 9007199254;
        }
      }
    }
    if (key === this.#key && !this.#isDirty) {
      return;
    }
    this.#key = key;
    this.#isDirty = false;
    for (const [name, species] of this.#species) {
      const parts = visible.flatMap(({ field, patch }) => {
        const bed = field.beds.get(name);
        return bed === undefined ? [] : [{ bed, patch }];
      });
      species.show(parts, name.startsWith('trawa') ? step : this.flowers);
    }
  }
}
