import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { VENDING_BITS } from '../bits/bits.js';
import { CHIP_THICKNESS, ChipHeaps, type ChipHeap } from '../bits/chipHeap.js';
import type { AtmosphereSource } from '../models.js';
import type { Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import { sinceEvent, smooth } from '../scrap/timing.js';
import type { TheBinModels } from '../theBinModels.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { DeviceBody, DeviceSource } from './deviceModel.js';
import { DeviceScreen, hasScreen } from './deviceScreen.js';
import { PrinterPaper } from './printerPaper.js';
import {
  DEVICES,
  DEVICE_SHAPES,
  deviceFootprint,
  deviceYaw,
  type DeviceConfig,
  type DeviceId,
  type DeviceModel,
} from './devices.config.js';
import { chipDrop, DEVICE_TIMES, type DeviceDesk, type VendingId } from './ledger.js';

/** Z tej odległości urządzenie zauważa Pixa. Druga wartość zapobiega wahaniu na granicy. */
const NOTICE = { near: 4.5, far: 5.5 };
/** Czas rozmowy z drukarką i liczenia kalkulatora w sekundach. */
export const TALK_TIME = { NPC_Printer: 3.6, NPC_Calculator: 2.5 };

interface Tray {
  /** Kolejne warstwy chipów. Automat, który daje zero bitów, nie ma żadnej. */
  layers: readonly ChipHeap[];
  spawn: Vector3;
  exit: Vector3;
}

/** Na tacy mieści się tyle chipów obok siebie, w takim odstępie. */
const ROW = { count: 5, gap: 0.184 };
/** Odstęp między spadającymi warstwami w sekundach. */
const LAYER_DELAY = 0.14;

/** Jedno z dziewięciu urządzeń z własnym czasem rozmowy, światłami i ekranem. */
class Device {
  readonly config: DeviceConfig;
  readonly body: DeviceBody;
  readonly #tray: Tray | undefined;
  readonly #screen: DeviceScreen | undefined;
  readonly #desk: DeviceDesk;
  #isNear = false;
  #enteredAt = -Infinity;
  #talkedAt = -Infinity;
  /** Rozmowa w oknie dialogu trwa tyle, ile czyta gracz. */
  isTalking = false;
  #pressedAt = -Infinity;
  /** Papier drukarki: rysunek, zapasowy arkusz i lampka tuszu. */
  readonly paper: PrinterPaper | undefined;
  /** Chwila klipu Feed, w której papier utknął. Undefined oznacza pusty wylot. */
  heldAt: number | undefined;

  constructor(
    config: DeviceConfig,
    desk: DeviceDesk,
    y: number,
    createBody: (name: string, model: DeviceModel) => DeviceBody,
    pointOf: (name: string) => Vector3,
    scene: Scene,
    heaps: ChipHeaps,
    atmosphere: AtmosphereSource,
  ) {
    this.config = config;
    this.#desk = desk;
    this.body = createBody(config.id, config.model);
    this.body.node.position.set(config.x, y, config.z);
    this.body.node.rotation.y = deviceYaw(config);
    if (hasScreen(config.model)) {
      this.#screen = new DeviceScreen(config.model, config.phase, scene);
      const material = this.body.material('Screen');
      material.emissiveTexture = this.#screen.texture;
      material.emissiveColor = Color3.White();
      material.emissiveIntensity = 1.15;
    }
    if (config.model === 'NPC_Printer') {
      const material = this.body.material('Paper');
      this.paper = new PrinterPaper(
        this.body.node,
        { meshes: this.body.meshes.filter((mesh) => (mesh.material as unknown) === material), material },
        scene,
        atmosphere,
      );
    }
    if (config.model === 'Vending') {
      const amount = VENDING_BITS[config.id as VendingId];
      this.#tray = {
        layers: createLayers(config.id, amount, heaps, this.body.node),
        spawn: pointOf('ChipSpawn'),
        exit: pointOf('ChipExit'),
      };
    }
  }

  get meshes(): readonly AbstractMesh[] {
    return [
      ...this.body.meshes,
      ...(this.paper?.meshes ?? []),
      ...(this.#tray?.layers ?? []).flatMap(({ meshes }) => meshes),
    ];
  }

  talk(now: number): void {
    this.#talkedAt = now;
  }

  press(now: number): void {
    this.#pressedAt = now;
  }

  update(now: number, pix: Vec2, view: ViewArea, pixelsPerMetre: number): void {
    const { config, body } = this;
    const distance = Math.hypot(pix.x - config.x, pix.z - config.z);
    const isNear = distance < (this.#isNear ? NOTICE.far : NOTICE.near);
    if (isNear && !this.#isNear) {
      this.#enteredAt = now;
    }
    this.#isNear = isNear;
    const middle = DEVICE_SHAPES[config.model].height / 2;
    const { x, y, z } = body.node.position;
    if (!isNearFrame(view, { x, y: y + middle, z }, 0.5 + middle)) {
      // Urządzenie poza kadrem nic nie liczy, a po powrocie jest od razu w dobrej chwili.
      body.show(undefined);
      this.#tray?.layers.forEach(({ node }) => {
        node.setEnabled(false);
      });
      return;
    }
    body.show(pixelsPerMetre);
    const talk = now - this.#talkedAt;
    switch (config.model) {
      case 'NPC_Printer':
        this.#updatePrinter(now, this.isTalking || talk < TALK_TIME.NPC_Printer ? talk : 0);
        break;
      case 'NPC_Calculator':
        this.#updateCalculator(now, talk < TALK_TIME.NPC_Calculator ? talk : undefined);
        break;
      case 'Vending':
        this.#updateVending(now);
        break;
      default:
        this.#screen?.update(now + config.phase * 2.5);
    }
  }

  #updatePrinter(now: number, talk: number): void {
    const { body, config } = this;
    body.pose('Blink', sinceEvent(now, config.phase, 4, 9));
    body.pose('Wake', now - this.#enteredAt);
    const print = this.#desk.printing(now);
    body.pose('Tear', 0);
    body.part('Sheet').setEnabled(print !== undefined || this.heldAt !== undefined);
    if (print === undefined) {
      body.pose('Feed', this.heldAt ?? 0);
      body.pose('Talk', talk % 1.2);
    } else if (print.phase === 'cut') {
      body.pose('Feed', DEVICE_TIMES.feed);
      body.pose('Tear', print.time);
    } else {
      body.pose('Feed', print.time);
    }
  }

  #updateCalculator(now: number, talk: number | undefined): void {
    const { body } = this;
    this.#screen?.update(now, talk);
    body.pose('KeyTap', talk ?? 0);
    body.pose('EyesLook', now - this.#enteredAt);
    // Przez 1,5 s skaczą trzy kropki, a potem w ciągu sekundy wracają oczy.
    const level = talk === undefined ? 1 : smooth(talk - 1.5);
    body.light('Eyes', level);
    for (const eye of ['Eye_L', 'Eye_R']) {
      body.part(eye).setEnabled(level > 0);
    }
  }

  #updateVending(now: number): void {
    const { body, config } = this;
    const machine = config.id as VendingId;
    const dim = sinceEvent(now, config.phase, 7, 17);
    body.light('WeakLamp', 0.32 - 0.09 * (smooth(dim / 0.35) - smooth((dim - 0.35) / 0.86)));
    body.light('Reject', this.#desk.isRejecting(machine, now) ? 0.77 : 0.025);
    const payout = this.#desk.payoutTime(machine, now);
    body.pose('Press', now - this.#pressedAt);
    body.pose('Motor', payout ?? 0);
    body.pose('Flap', payout ?? 0);
    if (this.#tray === undefined) {
      return;
    }
    const { layers, spawn, exit } = this.#tray;
    for (const [index, { node }] of layers.entries()) {
      const time = (payout ?? 0) - index * LAYER_DELAY;
      node.setEnabled(payout !== undefined && time >= DEVICE_TIMES.fall);
      const { x, y, z } = chipDrop(time, spawn, exit);
      node.position.set(x, y + index * CHIP_THICKNESS, z);
      node.rotation.x = Math.max(0, 1 - (time - DEVICE_TIMES.fall) * 2.8) * 0.6;
    }
  }
}

/** Dzieli wypłatę na warstwy po pięć chipów, ułożone obok siebie na tacy. */
function createLayers(
  id: DeviceId,
  amount: number,
  heaps: ChipHeaps,
  parent: DeviceBody['node'],
): ChipHeap[] {
  return Array.from({ length: Math.ceil(amount / ROW.count) }, (_, layer) => {
    const count = Math.min(ROW.count, amount - layer * ROW.count);
    const heap = heaps.create(
      `${id} chips ${String(layer + 1)}`,
      Array.from({ length: count }, (_, index) => ({
        position: new Vector3((index - (count - 1) / 2) * ROW.gap, 0, 0),
        rotation: Quaternion.RotationAxis(Vector3.Up(), ((index + layer) % 4) * (Math.PI / 2)),
      })),
    );
    heap.node.parent = parent;
    heap.node.setEnabled(false);
    return heap;
  });
}

/** Dziewięć urządzeń The Bin: drukarka, kalkulator, trzy automaty i cztery ekrany. */
export class Devices {
  readonly meshes: readonly AbstractMesh[];
  readonly surfaces: readonly AbstractMesh[];
  readonly #devices: ReadonlyMap<DeviceId, Device>;
  readonly #desk: DeviceDesk;
  /** Czas gry, w którym liczą się animacje i wypłaty. */
  #time = 0;

  constructor(
    models: TheBinModels,
    scene: Scene,
    atmosphere: AtmosphereSource,
    grid: NavGrid,
    desk: DeviceDesk,
  ) {
    this.#desk = desk;
    const sources = new Map<DeviceModel, DeviceSource>();
    const sourceOf = (model: DeviceModel): DeviceSource => {
      const source = sources.get(model) ?? new DeviceSource(model, models);
      sources.set(model, source);
      return source;
    };
    const heaps = new ChipHeaps(models, scene, atmosphere);
    heaps.glow(0.9);
    this.#devices = new Map(
      DEVICES.map((config) => {
        const device = new Device(
          config,
          desk,
          grid.floorHeight(config.x, config.z) ?? 0,
          (name, model) => new DeviceBody(name, sourceOf(model), models, scene, atmosphere),
          (name) => sourceOf(config.model).point(name),
          scene,
          heaps,
          atmosphere,
        );
        return [config.id, device];
      }),
    );
    this.meshes = [...this.#devices.values()].flatMap(({ meshes }) => meshes);
    this.surfaces = [...this.#devices.values()].flatMap(({ body }) => body.surfaces);
  }

  get time(): number {
    return this.#time;
  }

  /** Papier drukarki NPC. */
  get paper(): PrinterPaper {
    const { paper } = this.#find('NPC_PRINTER');
    if (paper === undefined) {
      throw new Error('Drukarka nie ma papieru.');
    }
    return paper;
  }

  /** Zatrzymuje papier w mechanizmie w podanej chwili klipu Feed. */
  holdPaper(at: number | undefined): void {
    this.#find('NPC_PRINTER').heldAt = at;
  }

  /** Wysokość podłogi pod urządzeniem. */
  floor(id: DeviceId): number {
    return this.#find(id).body.node.position.y;
  }

  /** Zaczyna rozmowę: głowica drukarki się rusza, a kalkulator myśli. */
  talk(id: DeviceId): void {
    this.#find(id).talk(this.#time);
  }

  /** Urządzenie mówi, dopóki okno rozmowy jest otwarte. */
  keepTalking(id: DeviceId, isTalking: boolean): void {
    const device = this.#find(id);
    device.isTalking = isTalking;
    device.talk(isTalking ? this.#time : -Infinity);
  }

  /** Wciska przycisk automatu. */
  press(id: VendingId): void {
    this.#find(id).press(this.#time);
  }

  update(time: number, view: ViewArea, pixelsHigh: number, pix: Vec2): void {
    this.paper.update(Math.min(0.1, Math.max(0, time - this.#time)));
    this.#time = time;
    this.#desk.update(time);
    for (const device of this.#devices.values()) {
      device.update(time, pix, view, pixelsHigh / (view.halfHeight * 2));
    }
  }

  #find(id: DeviceId): Device {
    const device = this.#devices.get(id);
    if (device === undefined) {
      throw new Error(`Nie ma urządzenia ${id}.`);
    }
    return device;
  }
}

/** Dodaje do siatki ruchu kolizje urządzeń. Każde ma jedną bryłę z pliku modelu. */
export function addDeviceCollisions(grid: NavGrid): void {
  for (const config of DEVICES) {
    const { halfX, halfZ } = DEVICE_SHAPES[config.model];
    grid.addStructure({
      x: config.x,
      z: config.z,
      radius: Math.hypot(halfX, halfZ),
      solids: [deviceFootprint(config)],
      floorAt: () => undefined,
    });
  }
}
