import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TextKey } from '../../i18n/index.js';
import type { Director } from '../animation/director.js';
import { during, type Script } from '../animation/script.js';
import { vendingPayout } from '../bits/bits.js';
import type { Shot } from '../cameraRig.js';
import { GAME_SCALE } from '../gameScale.js';
import type { InteractionKind, Interactions } from '../interactions.js';
import type { StoryUi } from '../story/storyUi.js';
import {
  DEVICES,
  DEVICE_SHAPES,
  deviceApproach,
  type DeviceConfig,
  type DeviceModel,
} from './devices.config.js';
import { TALK_TIME, type Devices } from './devices.js';
import { CALCULATOR_REWARD, playPuzzle } from './calculatorPuzzle.js';
import type { DeviceDesk, Payout, VendingId } from './ledger.js';

export interface DeviceWorld {
  devices: Devices;
  desk: DeviceDesk;
  interactions: Interactions;
  director: Director;
  ui: Pick<StoryUi, 'say' | 'ask' | 'toast'>;
  /** Zwykłe baterie za zagadkę kalkulatora. */
  onBatteries?: (count: number) => void;
  /** Wykonuje jedną akcję naraz i zapisuje po niej grę. */
  run: (action: () => Promise<void>) => void;
  frame: (shot?: Shot) => void;
  /** Bity odebrane z automatu. */
  onPayout?: (payout: Payout) => void;
  /** Wydruk odcięty w drukarce. */
  onPrint?: (id: string) => Promise<void>;
  /** Rozmowa z drukarką. Bez niej drukarka tylko rusza głowicą. */
  talkToPrinter?: () => Promise<void>;
}

/** Komentarz Pixa przy ekranie i cisza przed nim, żeby gracz zdążył zobaczyć obraz. */
const REMARKS: Partial<Record<DeviceModel, { key: TextKey; pause: number }>> = {
  CRT_99: { key: 'device.crt99', pause: 0.3 },
  CRT_404: { key: 'device.crt404', pause: 0.3 },
  CRT_Update: { key: 'device.crtUpdate', pause: 0.8 },
  LCD_Broken: { key: 'device.lcd', pause: 0.3 },
};

const KINDS: Partial<Record<DeviceModel, InteractionKind>> = {
  NPC_Printer: 'npc',
  NPC_Calculator: 'npc',
  Vending: 'vending-machine',
};

const NAMES: Readonly<Record<DeviceModel, TextKey>> = {
  NPC_Printer: 'name.printer',
  NPC_Calculator: 'name.calculator',
  Vending: 'name.vending',
  CRT_99: 'name.monitor',
  CRT_404: 'name.monitor',
  CRT_Update: 'name.monitor',
  LCD_Broken: 'name.brokenScreen',
};

/** Zasięg przycisku akcji i rozmiar kadru podczas oglądania urządzenia. */
const REACH = 1.35 * GAME_SCALE.pix;
const SHOT_SIZE = 3.3 * GAME_SCALE.pix;
/** Automat myśli chwilę, zanim odmówi. */
const REFUSAL = { delay: 0.25, time: 0.9 };
/** Kadr zostaje przy automacie, aż wszystkie chipy spadną na tacę. */
const PAYOUT_TIME = 2;

/** Dodaje do gry podejścia, przyciski akcji i zachowania dziewięciu urządzeń. */
export function addDeviceInteractions(world: DeviceWorld): void {
  for (const config of DEVICES) {
    const { height, look } = DEVICE_SHAPES[config.model];
    const y = world.devices.floor(config.id);
    world.interactions.add({
      id: config.id,
      kind: KINDS[config.model] ?? 'monitor',
      subject: { id: config.id, name: NAMES[config.model] },
      x: config.x,
      y: y + height / 2,
      z: config.z,
      pickRadius: 0.35 + height / 2,
      reach: REACH,
      approach: deviceApproach(config),
      label: () => labelOf(world, config),
      perform: () => {
        world.run(() => {
          const { x, z } = world.director.puppet.walker;
          world.frame({
            center: new Vector3((config.x + x) / 2, y + look.y, (config.z + z) / 2),
            size: SHOT_SIZE,
          });
          return use(world, config);
        });
      },
    });
  }
}

function labelOf(
  { desk, devices }: DeviceWorld,
  { id, model }: DeviceConfig,
): TextKey | undefined {
  switch (model) {
    case 'NPC_Printer': {
      const print = desk.printing(devices.time);
      if (print === undefined) {
        return 'prompt.talk';
      }
      return print.phase === 'ready' ? 'prompt.tear' : undefined;
    }
    case 'NPC_Calculator':
      return 'prompt.talk';
    case 'Vending':
      switch (desk.payoutPhase(id as VendingId, devices.time)) {
        case undefined:
          return 'prompt.vending';
        case 'tray':
          return 'prompt.takeChip';
        default:
          return undefined;
      }
    default:
      return 'prompt.inspect';
  }
}

async function use(world: DeviceWorld, { id, model }: DeviceConfig): Promise<void> {
  const { devices, desk, director, ui } = world;
  switch (model) {
    case 'NPC_Printer': {
      const print = desk.tear(devices.time);
      if (print !== undefined) {
        await director.play(during(0.8));
        await world.onPrint?.(print);
        return;
      }
      if (world.talkToPrinter !== undefined) {
        await world.talkToPrinter();
        return;
      }
      devices.talk(id);
      await director.play(during(TALK_TIME.NPC_Printer));
      return;
    }
    case 'NPC_Calculator':
      await playPuzzle({
        ui,
        think: async () => {
          devices.talk(id);
          await director.play(during(TALK_TIME.NPC_Calculator * 0.7));
        },
        isSolved: () => desk.isRedeemed(CALCULATOR_REWARD.id),
        reward: () => {
          const isFirst = desk.redeem(CALCULATOR_REWARD.id);
          if (isFirst) {
            world.onBatteries?.(CALCULATOR_REWARD.batteries);
          }
          return isFirst;
        },
      });
      return;
    case 'Vending': {
      const machine = id as VendingId;
      if (desk.payoutPhase(machine, devices.time) === 'tray') {
        const payout = desk.take(machine, devices.time);
        if (payout !== undefined) {
          world.onPayout?.(payout);
        }
        await director.play(during(0.4));
        return;
      }
      devices.press(machine);
      const payout = vendingPayout(machine);
      if (payout !== undefined && !desk.isRedeemed(payout.id)) {
        desk.dispense(machine, payout, devices.time);
        await director.play(during(PAYOUT_TIME));
        return;
      }
      // Pusty automat nic nie wydaje, tylko zapala diodę odmowy.
      await director.play(refuse(desk, machine, devices));
      ui.toast(payout === undefined ? 'toast.vendingZero' : 'toast.vendingEmpty');
      return;
    }
    default: {
      const remark = REMARKS[model];
      if (remark !== undefined) {
        await director.play(during(remark.pause));
        await ui.say([{ speaker: 'pix', key: remark.key }]);
      }
    }
  }
}

function* refuse(desk: DeviceDesk, machine: VendingId, devices: Devices): Script {
  yield* during(REFUSAL.delay);
  desk.reject(machine, devices.time);
  yield* during(REFUSAL.time - REFUSAL.delay);
}
