import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { BodyPose } from '../animation/bodyPose.js';
import { ease } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import type { Workstation } from '../home/workstation.js';
import { itemsIn } from '../items/store.js';
import { decryptDisk, sealedDisk } from '../items/disk.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';
import { Wire } from '../salvage/salvageModel.js';
import { learnItem } from '../items/knowledge.js';
import type { OwlQuest } from '../owl/owlQuest.js';
import { diagnose } from '../salvage/work.js';
import { findItem, isEmpWhole } from '../story/arc.js';
import type { StoryState } from '../story/state.js';
import type { Choice, StoryUi } from '../story/storyUi.js';
import { t } from '../../i18n/index.js';
import { stepNoun } from '../salvage/bench.js';

/** Gniazdo z boku komputera, w układzie biurka, i kierunek, w którym wchodzi wtyczka. */
const PORT = { x: -0.215, y: 0.6, z: 0.0 } as const;
/** Miejsce dysku na blacie, między komputerem a kubkiem. */
const DISK = { x: -0.34, y: 0.566, z: 0.1 } as const;
/** Na biurku dysk jest większy niż w dłoni, bo biurko widać z daleka. */
const DISK_SIZE = 1.5;
/** Dłuższy bok EMP na blacie, żeby zmieścił się między komputerem a kubkiem. */
const EMP_WIDTH = 0.3;
const AWAY = 0.09;
const UPLOAD_TIME = 4.6;

export interface StationWorld {
  state: StoryState;
  desk: Workstation;
  pose: BodyPose;
  floor: () => number;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'>;
  owl: OwlQuest;
  plug: () => { position: Vector3; rotation: Quaternion };
  /** Kierunek z pleców Pixa, w którym wychodzi przewód. */
  back: () => Vector3;
  save: () => void;
  library: SalvageLibrary;
  scene: Scene;
  material: Material;
  register: (meshes: readonly AbstractMesh[]) => void;
}

type CablePhase = 'rest' | 'out' | 'in' | 'home';

/** Komputer Patcha jako stanowisko diagnostyki i wgrywania gotowego oprogramowania. */
export class Station {
  readonly #world: StationWorld;
  #phase: CablePhase = 'rest';
  #time = 0;
  #from = { position: new Vector3(), rotation: Quaternion.Identity() };
  #home = { position: new Vector3(), rotation: Quaternion.Identity() };
  #waits: { left: number; done: () => void; onShare?: (share: number) => void; total: number }[] = [];

  constructor(world: StationWorld) {
    this.#world = world;
  }

  get #bench(): string | undefined {
    return itemsIn(this.#world.state.bin.store, 'bench')[0]?.[0];
  }

  /** Dodatkowe pozycje w menu komputera. */
  choices(): Choice[] {
    const { bin } = this.#world.state;
    const list: Choice[] = [];
    if (this.#bench !== undefined) {
      list.push({ id: 'diagnose', key: 'station.diagnose' });
    }
    if (sealedDisk(bin) !== undefined) {
      list.push({ id: 'decrypt', key: 'station.decrypt' });
    }
    if (this.#blankEmp !== undefined) {
      list.push({ id: 'flashEmp', key: 'station.flashEmp' });
    }
    if (bin.owl.stage === 'complete') {
      list.push({ id: 'flash', key: 'station.flash' });
    }
    return list;
  }

  async perform(id: string): Promise<void> {
    if (id === 'diagnose') {
      await this.#diagnose();
    } else if (id === 'flash') {
      await this.#flash();
    } else if (id === 'flashEmp') {
      await this.#flashEmp();
    } else if (id === 'decrypt') {
      await this.#decrypt();
    }
  }

  /** Klatka pracy przy biurku. Zwraca false, gdy dłonie mają znieruchomieć. */
  work(dt: number): boolean {
    for (const wait of this.#waits) {
      wait.left -= dt;
      wait.onShare?.(Math.min(1, 1 - Math.max(0, wait.left) / wait.total));
    }
    const finished = this.#waits.filter(({ left }) => left <= 0);
    this.#waits = this.#waits.filter(({ left }) => left > 0);
    for (const { done } of finished) {
      done();
    }
    this.#moveCable(dt);
    this.#moveHand();
    // Podczas wgrywania Pix patrzy na pasek postępu i trzyma dłonie na klawiaturze.
    return this.#phase === 'rest' && this.#hand === undefined;
  }

  /** Dłoń, która zamiast pisać podpina dysk. */
  #hand: { point: Vector3; weight: number } | undefined;

  #moveHand(): void {
    if (this.#hand === undefined) {
      return;
    }
    const { desk, pose } = this.#world;
    const { left } = pose;
    const { point, weight } = this.#hand;
    // Klawiatura ustawiła tę dłoń chwilę wcześniej w tej samej klatce, więc wystarczy ją przesunąć.
    left.point.copyFrom(Vector3.Lerp(left.point, point, weight));
    left.fingers.copyFrom(desk.direction(-0.35, -0.45, -1));
    left.thumb.copyFrom(desk.direction(1, 0.2, 0));
    left.curl = 0.5;
  }

  /**
   * Pix kładzie rzecz obok komputera i podłącza ją przewodem. `work` trwa z podłączonym przewodem,
   * a potem Pix odłącza go i zabiera rzecz z blatu.
   */
  async #wired(item: LooseItem, size: number, work: () => Promise<LooseItem>): Promise<void> {
    const { desk, library, scene, material, register } = this.#world;
    const place = desk.point(DISK.x, DISK.y, DISK.z);
    const front = desk.direction(0, 0, 1);
    const turn = Quaternion.RotationAxis(Vector3.Up(), Math.atan2(front.x, front.z));
    const lay = ({ node }: LooseItem, point: Vector3): void => {
      node.position.copyFrom(point);
      node.rotationQuaternion = turn;
      node.scaling.setAll(size);
    };
    const top = new Vector3(0, item.half.y * 2 * size, 0);
    const hand = { point: new Vector3(), weight: 0 };
    const start = desk.point(-0.12, DISK.y + 0.09, 0.42);
    const back = place.add(desk.direction(0, 0, -1).scale(item.half.z * size));
    const outlet = back.add(new Vector3(0, item.half.y * size, 0));
    const port = this.#portPose(0).position;
    const wire = new Wire('desk cable', [outlet.x, outlet.y, outlet.z, 0.009, 37], null, material, scene);
    const inward = desk.direction(-1, 0, 0);
    wire.mesh.setEnabled(false);
    lay(item, start);
    register([item.mesh, wire.mesh]);
    this.#hand = hand;
    let after = item;
    try {
      const carry = (from: Vector3, to: Vector3, moved: LooseItem, weight: (share: number) => number) => (share: number): void => {
        const point = Vector3.Lerp(from, to, ease(share));
        point.y += 0.05 * Math.sin(Math.PI * share);
        lay(moved, point);
        hand.point.copyFrom(point).addInPlace(top);
        hand.weight = weight(share);
      };
      await this.#during(1, carry(start, place, item, (share) => Math.min(1, share * 4)));
      cue('carry.drop', place);
      wire.mesh.setEnabled(true);
      await this.#during(0.9, (share) => {
        const end = Vector3.Lerp(outlet, port, ease(share));
        end.y += 0.06 * Math.sin(Math.PI * share);
        wire.update(end, inward);
        hand.point.copyFrom(end);
      });
      cue('step.plug', port);
      await this.#during(0.4, (share) => {
        hand.weight = 1 - ease(share);
      });
      this.#hand = undefined;
      desk.screen.show('typing', { author: 'pix' });
      await this.#during(1.3);
      after = await work();
      if (after !== item) {
        // Po pracy na blacie leży już inny egzemplarz, na przykład dysk bez kłódki.
        item.node.setEnabled(false);
        register([after.mesh]);
        lay(after, place);
      }
      await this.#during(1);
      this.#hand = hand;
      hand.point.copyFrom(port);
      await this.#during(0.4, (share) => {
        hand.weight = ease(share);
      });
      await this.#during(0.6, (share) => {
        const end = Vector3.Lerp(port, outlet, ease(share));
        wire.update(end, inward);
        hand.point.copyFrom(end);
      });
      wire.mesh.setEnabled(false);
      await this.#during(0.8, carry(place, start, after, (share) => Math.min(1, (1 - share) * 3)));
    } finally {
      this.#hand = undefined;
      library.discard(item);
      if (after !== item) {
        library.discard(after);
      }
      wire.mesh.dispose(false, false);
    }
  }

  async #decrypt(): Promise<void> {
    const { state, desk, ui, save, library } = this.#world;
    const { bin } = state;
    const uid = sealedDisk(bin);
    if (uid === undefined) {
      return;
    }
    await this.#wired(await library.sample('sealedDisk'), DISK_SIZE, async () => {
      const open = await library.sample('openDisk');
      await this.#during(UPLOAD_TIME, (share) => {
        desk.screen.report({ title: t('station.decrypting'), rows: [], progress: share });
      });
      // Kłódka znika w chwili, w której dysk naprawdę staje się zwykły.
      decryptDisk(bin, uid);
      save();
      desk.screen.report({ title: t('station.decrypted'), rows: [{ text: t('item.openDisk'), isOk: true }] });
      ui.refresh();
      return open;
    });
    ui.toast('toast.found', 'reward', { x: t('item.openDisk') });
    await ui.say([{ speaker: 'system', key: 'station.diskReady' }]);
  }

  /** Złożony EMP bez programu, gdziekolwiek Pix go trzyma. */
  get #blankEmp(): string | undefined {
    const { store, emp } = this.#world.state.bin;
    const uid = findItem(store, 'emp');
    return emp.isFlashed || uid === undefined || !isEmpWhole(store, uid) ? undefined : uid;
  }

  /** Gotowy program trafia do EMP przewodem z komputera Patcha. */
  async #flashEmp(): Promise<void> {
    const { state, desk, ui, save, library } = this.#world;
    const uid = this.#blankEmp;
    if (uid === undefined) {
      return;
    }
    const item = await library.sample('emp');
    await this.#wired(item, EMP_WIDTH / (2 * Math.max(item.half.x, item.half.z)), async () => {
      await this.#during(UPLOAD_TIME, (share) => {
        desk.screen.report({ title: t('station.uploading'), rows: [], progress: share });
      });
      state.bin.emp.isFlashed = true;
      learnItem(state.bin, 'emp', 3);
      save();
      desk.screen.report({ title: t('station.uploaded'), rows: [{ text: t('item.emp'), isOk: true }] });
      ui.refresh();
      return item;
    });
    await ui.say([{ speaker: 'system', key: 'station.empReady' }]);
  }

  #during(seconds: number, onShare?: (share: number) => void): Promise<void> {
    return new Promise((done) => {
      this.#waits.push({ left: seconds, total: seconds, done, ...(onShare === undefined ? {} : { onShare }) });
    });
  }

  #portPose(away: number): { position: Vector3; rotation: Quaternion } {
    const { desk } = this.#world;
    const inward = desk.direction(1, 0, 0);
    const position = desk.point(PORT.x, PORT.y, PORT.z).subtract(inward.scale(away));
    // Bolce wtyczki wskazują lokalną oś +Y.
    const rotation = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), inward, rotation);
    return { position, rotation };
  }

  /** Przewód Pixa sam sięga do gniazda, tak jak przy szafie połączeniowej. */
  #moveCable(dt: number): void {
    const { tail } = this.#world.pose;
    if (this.#phase === 'rest') {
      return;
    }
    this.#time += dt;
    tail.leave.copyFrom(this.#world.back());
    tail.floor = this.#world.floor() + 0.04;
    const slide = (goal: { position: Vector3; rotation: Quaternion }, seconds: number, arch: number): number => {
      const share = Math.min(1, this.#time / seconds);
      const part = ease(share);
      tail.point.copyFrom(Vector3.Lerp(this.#from.position, goal.position, part));
      tail.point.y += Math.sin(Math.PI * part) * arch;
      tail.rotation.copyFrom(Quaternion.Slerp(this.#from.rotation, goal.rotation, part));
      return share;
    };
    if (this.#phase === 'out') {
      tail.weight = Math.min(1, this.#time / 0.35);
      if (slide(this.#portPose(AWAY), 1, 0.2) >= 1) {
        this.#enter('in');
      }
    } else if (this.#phase === 'in') {
      slide(this.#portPose(0), 0.35, 0);
    } else if (slide(this.#home, 0.9, 0.16) >= 1) {
      tail.weight = Math.max(0, tail.weight - dt / 0.35);
      if (tail.weight === 0) {
        this.#phase = 'rest';
      }
    }
  }

  #enter(phase: CablePhase): void {
    const { tail } = this.#world.pose;
    this.#from = { position: tail.point.clone(), rotation: tail.rotation.clone() };
    this.#phase = phase;
    this.#time = 0;
  }

  async #plugIn(): Promise<void> {
    const { pose, plug } = this.#world;
    const rest = plug();
    this.#home = { position: rest.position.clone(), rotation: rest.rotation.clone() };
    pose.tail.point.copyFrom(rest.position);
    pose.tail.rotation.copyFrom(rest.rotation);
    this.#enter('out');
    await this.#during(1.5);
    cue('step.plug', this.#portPose(0).position);
  }

  async #diagnose(): Promise<void> {
    const { state, desk, ui, owl } = this.#world;
    const { store } = state.bin;
    const uid = this.#bench;
    const def = uid === undefined ? undefined : store.all[uid]?.def;
    if (uid === undefined || def === undefined) {
      return;
    }
    desk.screen.show('typing', { author: 'pix' });
    await this.#during(1.6);
    if (def === 'owlBody') {
      const parts = owl.parts;
      desk.screen.report({
        title: t('station.owlTitle'),
        rows: parts.map(({ part, isFitted }) => ({ text: t(`owl.part.${part}`), isOk: isFitted })),
      });
      await this.#during(1.8);
      const missing = parts.filter(({ isFitted }) => !isFitted).map(({ part }) => t(`owl.part.${part}`));
      const isFirst = owl.diagnose();
      owl.check();
      await ui.say([
        { speaker: 'system', key: missing.length === 0 ? 'station.owlReady' : 'station.owlMissing', values: { x: missing.join(', ') } },
      ]);
      const { hint } = owl;
      if (hint !== undefined) {
        await ui.say([{ speaker: 'pix', key: hint.text }]);
      }
      if (isFirst) {
        ui.refresh();
      }
      return;
    }
    const { missing, broken, loose, works } = diagnose(store, uid);
    learnItem(state.bin, def, 2);
    const kindOf = (path: string): string => stepNoun(def as Parameters<typeof stepNoun>[0], path.split('/').at(-1) ?? path);
    desk.screen.report({
      title: t(`item.${def}`),
      rows: works
        ? [{ text: t('station.ok'), isOk: true }]
        : [...missing, ...broken, ...loose].slice(0, 8).map((path) => ({ text: kindOf(path), isOk: false })),
    });
    await this.#during(1.2);
    await ui.say([
      works
        ? { speaker: 'system', key: 'station.works' }
        : { speaker: 'system', key: 'station.fails', values: { x: [...missing, ...broken, ...loose].slice(0, 6).map(kindOf).join(', ') } },
    ]);
  }

  /** Pix podłącza się własnym przewodem i przepuszcza program do sowy leżącej na stole obok. */
  async #flash(): Promise<void> {
    const { state, desk, ui, save } = this.#world;
    const { store, owl } = state.bin;
    const uid = this.#bench;
    if (uid === undefined || store.all[uid]?.def !== 'owlBody') {
      await ui.say([{ speaker: 'system', key: 'station.onBench' }]);
      return;
    }
    desk.screen.show('typing', { author: 'pix' });
    await this.#during(1.2);
    await this.#plugIn();
    await this.#during(UPLOAD_TIME, (share) => {
      desk.screen.report({ title: t('station.uploading'), rows: [], progress: share });
    });
    owl.stage = 'flashed';
    learnItem(state.bin, 'owlFirmware', 3);
    save();
    this.#enter('home');
    await this.#during(1.4);
    desk.screen.report({ title: t('station.uploaded'), rows: [{ text: t('item.owlFirmware'), isOk: true }] });
    ui.refresh();
    await ui.say([{ speaker: 'system', key: 'station.flashed' }]);
  }
}
