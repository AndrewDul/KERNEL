import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { AtmosphereSource } from '../models.js';
import type { Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import { sinceEvent, smooth } from '../scrap/timing.js';
import type { TheBinModels } from '../theBinModels.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { DeviceBody, DeviceSource } from './deviceModel.js';
import { DeviceScreen, hasScreen } from './deviceScreen.js';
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
  chip: DeviceBody;
  spawn: Vector3;
  exit: Vector3;
}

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
  #pressedAt = -Infinity;

  constructor(
    config: DeviceConfig,
    desk: DeviceDesk,
    y: number,
    createBody: (name: string, model: DeviceModel | 'Chip') => DeviceBody,
    pointOf: (name: string) => Vector3,
    scene: Scene,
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
    if (config.model === 'Vending') {
      const chip = createBody(`${config.id} chip`, 'Chip');
      chip.node.parent = this.body.node;
      this.#tray = {
        chip,
        spawn: pointOf('ChipSpawn'),
        exit: pointOf('ChipExit'),
      };
    }
  }

  get meshes(): readonly AbstractMesh[] {
    return [...this.body.meshes, ...(this.#tray?.chip.meshes ?? [])];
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
      this.#tray?.chip.show(undefined);
      return;
    }
    body.show(pixelsPerMetre);
    const talk = now - this.#talkedAt;
    switch (config.model) {
      case 'NPC_Printer':
        this.#updatePrinter(now, talk < TALK_TIME.NPC_Printer ? talk : 0);
        break;
      case 'NPC_Calculator':
        this.#updateCalculator(now, talk < TALK_TIME.NPC_Calculator ? talk : undefined);
        break;
      case 'Vending':
        this.#updateVending(now, pixelsPerMetre);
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
    if (print === undefined) {
      body.pose('Feed', 0);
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

  #updateVending(now: number, pixelsPerMetre: number): void {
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
    const { chip, spawn, exit } = this.#tray;
    if (payout === undefined || payout < DEVICE_TIMES.fall) {
      chip.show(undefined);
      return;
    }
    chip.show(pixelsPerMetre);
    const { x, y, z } = chipDrop(payout, spawn, exit);
    chip.node.position.set(x, y, z);
    chip.node.rotation.x = Math.max(0, 1 - (payout - DEVICE_TIMES.fall) * 2.8) * 0.6;
  }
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
    const sources = new Map<DeviceModel | 'Chip', DeviceSource>();
    const sourceOf = (model: DeviceModel | 'Chip'): DeviceSource => {
      const source = sources.get(model) ?? new DeviceSource(model, models);
      sources.set(model, source);
      return source;
    };
    this.#devices = new Map(
      DEVICES.map((config) => {
        const device = new Device(
          config,
          desk,
          grid.floorHeight(config.x, config.z) ?? 0,
          (name, model) => new DeviceBody(name, sourceOf(model), models, scene, atmosphere),
          (name) => sourceOf(config.model).point(name),
          scene,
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

  /** Wysokość podłogi pod urządzeniem. */
  floor(id: DeviceId): number {
    return this.#find(id).body.node.position.y;
  }

  /** Zaczyna rozmowę: głowica drukarki się rusza, a kalkulator myśli. */
  talk(id: DeviceId): void {
    this.#find(id).talk(this.#time);
  }

  /** Wciska przycisk automatu. */
  press(id: VendingId): void {
    this.#find(id).press(this.#time);
  }

  update(time: number, view: ViewArea, pixelsHigh: number, pix: Vec2): void {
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
