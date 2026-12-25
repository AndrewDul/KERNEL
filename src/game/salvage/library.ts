import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { downloadEarly, parseModel, type ModelFile } from '../files.js';
import type { ItemId } from '../items/defs.js';
import { itemInSlot, type ItemStore } from '../items/store.js';
import { GRAPHS, hasGraph } from './graphs.js';
import { HeroLook, heroOf, type Hero } from './heroMaterial.js';
import type { AtmosphereSource } from '../models.js';
import { LOOKS } from './looks.js';
import { mergeSalvage, SalvageModel, type NodeInfo } from './salvageModel.js';
import { workSteps, type WorkStep } from './work.js';

/** Rzecz w świecie, w rękach albo na tacce: jedna siatka, która stoi spodem w początku układu. */
export interface LooseItem {
  node: TransformNode;
  mesh: Mesh;
  /** Połowy wymiarów po ustawieniu, w metrach. */
  half: Vector3;
}

/** Czy element pokazuje właśnie tę rzecz, która siedzi w jego miejscu. */
export function isFitted(store: ItemStore, step: WorkStep | undefined, fits: string | undefined): boolean {
  if (fits === undefined || step === undefined) {
    return true;
  }
  const uid = itemInSlot(store, step.owner, step.step.id);
  return uid !== undefined && store.all[uid]?.def === fits;
}

/** Kroki, których elementy mają się rysować: założone, nieschowane pod osłoną i z właścicielem. */
export function shownSteps(
  store: ItemStore,
  uid: string,
  hidesCovered = true,
): (step: string, info: NodeInfo) => boolean {
  const item = store.all[uid];
  if (item?.isOpen === true) {
    return (step) => step !== 'lid';
  }
  if (item === undefined || !hasGraph(item.def)) {
    return () => true;
  }
  const steps = new Map(workSteps(store, uid).map((step) => [step.path, step]));
  const covers = new Set(GRAPHS[item.def].filter(({ kind }) => kind === 'cover').map(({ id }) => id));
  const isOn = (path: string): boolean => steps.get(path)?.isOff !== true;
  return (path, { of, fits }) => {
    const step = steps.get(path);
    if (!isOn(path) || (of !== undefined && !isOn(of)) || !isFitted(store, step, fits)) {
      return false;
    }
    return !hidesCovered || step?.behind.some((id) => covers.has(id) && isOn(id)) !== true;
  };
}

/** Modele z odzysku. Pliki pobierają się dopiero wtedy, gdy rzecz pojawia się w grze. */
export class SalvageLibrary {
  readonly #scene: Scene;
  readonly #material: Material;
  readonly #sources = new Map<string, Promise<AssetContainer>>();
  readonly #ready = new Map<string, AssetContainer>();

  readonly #heroes = new Map<Hero, Promise<{ look: HeroLook; material: Material }>>();
  readonly #atmosphere: AtmosphereSource | undefined;
  readonly #isSmall: boolean;

  /** `isSmall` wybiera tekstury 1024 dla telefonu. */
  constructor(scene: Scene, material: Material, atmosphere?: AtmosphereSource, isSmall = false) {
    this.#scene = scene;
    this.#material = material;
    this.#atmosphere = atmosphere;
    this.#isSmall = isSmall;
  }

  #hero(hero: Hero): Promise<{ look: HeroLook; material: Material }> {
    const loading =
      this.#heroes.get(hero) ??
      (async () => {
        const look = new HeroLook(this.#scene, hero, this.#isSmall, this.#atmosphere);
        await look.ready;
        // Uszkodzona sowa ma zgaszone oczy, a EMP świeci od zawsze.
        const material = look.createMaterial(`${hero} salvage`, hero === 'emp' ? 1.1 : 0);
        return { look, material: material as unknown as Material };
      })();
    this.#heroes.set(hero, loading);
    loading.catch(() => {
      this.#heroes.delete(hero);
    });
    return loading;
  }

  async look(hero: Hero): Promise<HeroLook> {
    return (await this.#hero(hero)).look;
  }

  /** Atlas Quality Lab albo własne tekstury sowy i EMP. */
  async #materialOf(model: string): Promise<Material> {
    const hero = heroOf(model);
    return hero === undefined ? this.#material : (await this.#hero(hero)).material;
  }

  /** `level` 0 to bogate wnętrze do zbliżenia, a 1 lżejszy model do świata. */
  load(model: string, level: 0 | 1 | 2): Promise<AssetContainer> {
    const file = `salvage/${model}_LOD${String(level)}.glb`;
    const loading =
      this.#sources.get(file) ??
      downloadEarly(file as ModelFile)
        .then((bytes) => parseModel(new Uint8Array(bytes), this.#scene))
        .then((container) => {
          this.#ready.set(file, container);
          return container;
        });
    this.#sources.set(file, loading);
    loading.catch(() => {
      this.#sources.delete(file);
    });
    return loading;
  }

  /** Dobiera modele w tle, żeby pierwsze podniesienie nie czekało na plik. */
  async prepare(ids: Iterable<ItemId>): Promise<void> {
    await Promise.all([...new Set([...ids].map((id) => LOOKS[id].model))].map((model) => this.load(model, 1)));
  }

  /** Pełny model do pracy przy stole. */
  async work(def: ItemId): Promise<SalvageModel> {
    const { model } = LOOKS[def];
    const [source, material] = await Promise.all([this.load(model, 0), this.#materialOf(model)]);
    return new SalvageModel(def, source, material, this.#scene);
  }

  /** Rzecz jako jedna siatka. Urządzenie wygląda tak, jak je gracz zostawił. */
  async loose(store: ItemStore, uid: string): Promise<LooseItem> {
    const def = store.all[uid]?.def;
    if (def === undefined) {
      throw new Error(`Nie ma rzeczy ${uid}.`);
    }
    return this.#build(def, uid, shownSteps(store, uid));
  }

  /** Wygląd rzeczy, której jeszcze nie ma w magazynie, na przykład spadającego złomu. */
  sample(def: ItemId): Promise<LooseItem> {
    const { model } = LOOKS[def];
    const graph = hasGraph(def) ? GRAPHS[def] : [];
    const covers = new Set(graph.filter(({ kind }) => kind === 'cover').map(({ id }) => id));
    return this.#build(def, `${model} sample`, (path) =>
      graph.find(({ id }) => id === path.split('/')[0])?.behind.some((id) => covers.has(id)) !== true,
    );
  }

  /** Rekwizyt, który nie jest rzeczą z katalogu: narzędzie, tacka albo wieko skrzyni (`only`). */
  async prop(model: string, only?: string): Promise<LooseItem> {
    const mesh = mergeSalvage(model, await this.load(model, 0), this.#material, this.#scene, () => true, only);
    if (mesh === undefined) {
      throw new Error(`Model ${model} nie ma siatek.`);
    }
    const node = new TransformNode(model, this.#scene);
    mesh.parent = node;
    mesh.refreshBoundingInfo();
    return { node, mesh, half: mesh.getBoundingInfo().boundingBox.extendSize.clone() };
  }

  /** Rekwizyt z ruchomymi częściami: każdy podany węzeł zostaje osobnym przegubem. */
  async jointed(
    model: string,
    names: readonly string[],
  ): Promise<{ root: TransformNode; joints: ReadonlyMap<string, TransformNode>; meshes: Mesh[] }> {
    const { root, nodes, meshes } = new SalvageModel(model, await this.load(model, 0), this.#material, this.#scene);
    const joints = new Map(
      names.flatMap((name) => {
        const node = nodes.get(name)?.node;
        return node === undefined ? [] : [[name, node] as const];
      }),
    );
    return { root, joints, meshes };
  }

  /** Urządzenie na stałym miejscu: jedna siatka w układzie modelu, bez przesuwania do środka. */
  async still(store: ItemStore, uid: string, level: 0 | 1 = 0): Promise<LooseItem> {
    const def = store.all[uid]?.def;
    if (def === undefined) {
      throw new Error(`Nie ma rzeczy ${uid}.`);
    }
    const { model } = LOOKS[def];
    const [source, material] = await Promise.all([this.load(model, level), this.#materialOf(model)]);
    const mesh = mergeSalvage(def, source, material, this.#scene, shownSteps(store, uid));
    const node = new TransformNode(def, this.#scene);
    if (mesh === undefined) {
      throw new Error(`Model ${model} nie ma siatek.`);
    }
    mesh.parent = node;
    return { node, mesh, half: new Vector3() };
  }

  async #build(
    def: ItemId,
    name: string,
    isShown: (step: string, info: NodeInfo) => boolean,
  ): Promise<LooseItem> {
    const { model, only, stand = [0, 0, 0], scale = 1 } = LOOKS[def];
    const [source, material] = await Promise.all([this.load(model, 1), this.#materialOf(model)]);
    const mesh = mergeSalvage(
      name,
      source,
      material,
      this.#scene,
      // Osobna część pokazuje się cała, bo nie leży już pod żadną osłoną.
      only === undefined ? isShown : () => true,
      only,
    );
    if (mesh === undefined) {
      throw new Error(`Model ${model} nie ma siatek.`);
    }
    const [x, y, z] = stand.map((angle) => (angle * Math.PI) / 180) as [number, number, number];
    mesh.rotationQuaternion = Quaternion.RotationYawPitchRoll(y, x, z);
    mesh.scaling.setAll(scale);
    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo();
    const { minimumWorld: low, maximumWorld: high } = mesh.getBoundingInfo().boundingBox;
    const node = new TransformNode(name, this.#scene);
    mesh.position.set(-(low.x + high.x) / 2, -low.y, -(low.z + high.z) / 2);
    mesh.parent = node;
    return { node, mesh, half: high.subtract(low).scaleInPlace(0.5) };
  }

  /** Czy model jest już wczytany, więc rzecz pokaże się bez zwłoki. */
  isReady(def: ItemId): boolean {
    return this.#ready.has(`salvage/${LOOKS[def].model}_LOD1.glb`);
  }

  discard({ node }: LooseItem): void {
    node.dispose(false, false);
  }
}
