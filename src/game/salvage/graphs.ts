import type { DeviceKind, ItemId } from '../items/defs.js';

/**
 * Czynność przy urządzeniu. Każda ma stan „zamocowane” albo „zdjęte” i własny węzeł modelu:
 * `screw` śruba, `bolt` sworzeń pod klucz, `plug` wtyczka, `latch` zatrzask, `solder` lut,
 * `cover` osłona, `part` podzespół.
 */
export type StepKind = 'screw' | 'bolt' | 'plug' | 'latch' | 'solder' | 'cover' | 'part';
export type Tool = 'screwdriver' | 'wrench' | 'iron' | 'hand';

export interface Step {
  id: string;
  kind: StepKind;
  /** Osłony i części, które zakrywają to miejsce. Muszą być zdjęte przy obu kierunkach pracy. */
  behind: readonly string[];
  /** Mocowania, przewody i części, które trzymają ten element. Najpierw schodzą one. */
  held: readonly string[];
  /** Co Pix odzyskuje. Tylko osłony mogą niczego nie dawać. */
  item?: ItemId;
  /** Liczba śrub albo zatrzasków. Węzły nazywają się wtedy `id_1`, `id_2`… */
  count: number;
}

export type Graph = readonly Step[];
/** Pakiety z ogniwami, które Pix otwiera i sprawdza miernikiem. */
export const PACKS = ['laptopBattery', 'robotPack', 'dronePack', 'oldPowerbank', 'industrialPack', 'upsPack'] as const;
export type PackKind = (typeof PACKS)[number];
/** Rzeczy z grafem: urządzenia, pakiety ogniw, konstrukcje i stałe miejsca napraw. */
export type GraphOwner =
  | DeviceKind
  | PackKind
  | 'owlBody'
  | 'emp'
  | 'empFocus'
  | 'vaultPack'
  | 'strongPack'
  | 'terminal'
  | 'vaultBay'
  | 'molHips';

interface Links {
  behind?: readonly string[];
  held?: readonly string[];
  count?: number;
}
const step = (kind: StepKind) => (id: string, { behind = [], held = [], count = 1 }: Links = {}): Step => ({
  id,
  kind,
  behind,
  held,
  count,
});
const screw = step('screw');
const bolt = step('bolt');
const plug = step('plug');
const latch = step('latch');
const solder = step('solder');
const cover = step('cover');
const part = (id: string, item: ItemId, links: Links = {}): Step => ({ ...step('part')(id, links), item });

const PANEL = { behind: ['panel'] };
const BACK = { behind: ['back'] };
const LID = { behind: ['lid'] };
const BOTTOM = { behind: ['bottom'] };
const CHEST = { behind: ['chest'] };
const HOOD = { behind: ['hood'] };

const PACK_LID = { behind: ['packLid'] };
const cells = (count: number): Step[] =>
  Array.from({ length: count }, (_, index) => part(`cell${String(index + 1)}`, 'cell', PACK_LID));
/** Zatrzaski, klapa na zawiasie i ogniwa. Większe pakiety mają też moduł zarządzania energią. */
const pack = (count: number, hasManager = false): Graph => [
  latch('packLatch', { count: 2 }),
  cover('packLid', { held: ['packLatch'] }),
  ...cells(count),
  ...(hasManager ? [plug('bmsPlug', PACK_LID), part('bms', 'bms', { ...PACK_LID, held: ['bmsPlug'] })] : []),
];
const guardPack: Graph = [
  ...pack(8, true),
  part('wireA', 'cables', PACK_LID),
  part('wireB', 'cables', PACK_LID),
  screw('plugScrews', { ...PACK_LID, count: 2 }),
  part('guardPlug', 'guardPlug', { ...PACK_LID, held: ['plugScrews', 'wireA', 'wireB'] }),
];
/** Jedna noga Patcha. Nowa siada dopiero na adapterze i serwie, a przewód wpina się na końcu. */
const hip = (side: 'L' | 'R'): Graph => [
  plug(`drive${side}`),
  bolt(`bolts${side}`, { count: 2 }),
  part(`wire${side}`, 'cables', { held: [`drive${side}`] }),
  part(`leg${side}`, `molLegOld${side}`, { held: [`drive${side}`, `bolts${side}`, `wire${side}`] }),
  part(`servo${side}`, 'servo', { held: [`leg${side}`] }),
  part(`adapter${side}`, 'legAdapter', { held: [`leg${side}`, `servo${side}`] }),
];

/** Osobny graf dla każdego urządzenia. Kolejność jest tylko porządkiem listy w menu. */
export const GRAPHS: Readonly<Record<GraphOwner, Graph>> = {
  pc: [
    screw('panelScrews', { count: 2 }),
    cover('panel', { held: ['panelScrews'] }),
    plug('diskData', PANEL),
    plug('diskPower', PANEL),
    screw('diskScrews', { ...PANEL, count: 2 }),
    part('disk', 'hdd', { ...PANEL, held: ['diskData', 'diskPower', 'diskScrews'] }),
    plug('gpuPower', PANEL),
    screw('gpuScrew', PANEL),
    latch('gpuLatch', PANEL),
    part('gpu', 'gpu', { ...PANEL, held: ['gpuPower', 'gpuScrew', 'gpuLatch'] }),
    plug('boardPower', PANEL),
    plug('cpuPower', PANEL),
    plug('frontCable', PANEL),
    screw('boardScrews', { ...PANEL, count: 4 }),
    part('board', 'motherboard', {
      ...PANEL,
      held: ['boardPower', 'cpuPower', 'frontCable', 'diskData', 'gpu', 'boardScrews'],
    }),
    screw('psuScrews', { ...PANEL, count: 2 }),
    part('psu', 'psu', {
      ...PANEL,
      held: ['boardPower', 'cpuPower', 'diskPower', 'gpuPower', 'psuScrews'],
    }),
    part('wires', 'cables', {
      ...PANEL,
      held: ['diskData', 'frontCable'],
    }),
  ],
  tv: [
    bolt('standBolts', { count: 2 }),
    part('stand', 'tvStand', { held: ['standBolts'] }),
    screw('backScrews', { count: 4 }),
    { ...cover('back', { held: ['backScrews', 'stand'] }), item: 'tvCasing' },
    plug('powerWire', BACK),
    plug('panelWire', BACK),
    plug('lightWire', BACK),
    part('wires', 'harness', { ...BACK, held: ['powerWire', 'panelWire', 'lightWire'] }),
    screw('controlScrews', { ...BACK, count: 2 }),
    part('control', 'controlBoard', { ...BACK, held: ['powerWire', 'panelWire', 'controlScrews'] }),
    screw('powerScrews', { ...BACK, count: 2 }),
    part('power', 'powerModule', { ...BACK, held: ['powerWire', 'lightWire', 'powerScrews'] }),
    latch('frameLatches', { behind: ['back', 'control', 'power'], count: 4 }),
    part('light', 'backlight', {
      behind: ['back', 'control', 'power'],
      held: ['frameLatches', 'lightWire'],
    }),
    part('matrix', 'lcdPanel', { behind: ['back', 'light'], held: ['panelWire'] }),
  ],
  laptop: [
    screw('bottomScrews', { count: 4 }),
    cover('bottom', { held: ['bottomScrews'] }),
    plug('batteryPlug', BOTTOM),
    part('battery', 'laptopBattery', { ...BOTTOM, held: ['batteryPlug'] }),
    latch('memoryClips', { ...BOTTOM, count: 2 }),
    part('memory', 'sodimm', { ...BOTTOM, held: ['memoryClips'] }),
    screw('diskScrew', BOTTOM),
    part('disk', 'ssd', { ...BOTTOM, held: ['diskScrew'] }),
    latch('lidLatches', { count: 2 }),
    cover('lid', { held: ['lidLatches'] }),
    plug('cameraPlug', LID),
    part('camera', 'cameraModule', { ...LID, held: ['cameraPlug'] }),
    plug('displayCable', BOTTOM),
    screw('hingeScrews', { ...BOTTOM, count: 2 }),
    part('display', 'laptopDisplay', {
      behind: ['bottom', 'lid'],
      held: ['displayCable', 'hingeScrews', 'camera'],
    }),
  ],
  phone: [
    latch('backSeal'),
    cover('back', { held: ['backSeal'] }),
    screw('shieldScrews', { ...BACK, count: 2 }),
    cover('shield', { ...BACK, held: ['shieldScrews'] }),
    plug('batteryPlug', { behind: ['back', 'shield'] }),
    part('battery', 'phoneBattery', { ...BACK, held: ['batteryPlug'] }),
    plug('cameraPlug', { behind: ['back', 'shield'] }),
    part('camera', 'cameraModule', { ...BACK, held: ['cameraPlug'] }),
    screw('speakerScrews', { ...BACK, count: 2 }),
    part('speaker', 'speaker', { ...BACK, held: ['speakerScrews'] }),
    solder('micSolder', BACK),
    part('mic', 'microphone', { ...BACK, held: ['micSolder'] }),
  ],
  server: [
    latch('diskLatch1'),
    part('disk1', 'hdd', { held: ['diskLatch1'] }),
    latch('diskLatch2'),
    part('disk2', 'hdd', { held: ['diskLatch2'] }),
    latch('lidLatch'),
    cover('lid', { held: ['lidLatch'] }),
    latch('ramClips', { ...LID, count: 2 }),
    part('ram1', 'ram', { ...LID, held: ['ramClips'] }),
    part('ram2', 'ram', { ...LID, held: ['ramClips'] }),
    screw('sinkScrews', { ...LID, count: 4 }),
    part('sink', 'cooler', { ...LID, held: ['sinkScrews'] }),
    latch('cpuLever1', { behind: ['lid', 'sink'] }),
    part('cpu1', 'cpu', { behind: ['lid', 'sink'], held: ['cpuLever1'] }),
    latch('cpuLever2', { behind: ['lid', 'sink'] }),
    part('cpu2', 'cpu', { behind: ['lid', 'sink'], held: ['cpuLever2'] }),
    plug('controllerCable', LID),
    screw('controllerScrew', LID),
    part('controller', 'controllerCard', { ...LID, held: ['controllerCable', 'controllerScrew'] }),
  ],
  monitor: [
    bolt('standBolts', { count: 2 }),
    cover('stand', { held: ['standBolts'] }),
    screw('backScrews', { count: 4 }),
    cover('back', { held: ['backScrews', 'stand'] }),
    plug('panelWire', BACK),
    plug('lightWire', BACK),
    screw('boardScrews', { ...BACK, count: 2 }),
    part('board', 'controlBoard', { ...BACK, held: ['panelWire', 'lightWire', 'boardScrews'] }),
    latch('frameLatches', { behind: ['back', 'board'], count: 2 }),
    part('light', 'backlight', { behind: ['back', 'board'], held: ['frameLatches', 'lightWire'] }),
    part('matrix', 'lcdPanel', { behind: ['back', 'light'], held: ['panelWire'] }),
  ],
  camera: [
    latch('lensLock'),
    part('lens', 'lens', { held: ['lensLock'] }),
    screw('bodyScrews', { count: 4 }),
    cover('body', { held: ['bodyScrews'] }),
    plug('sensorPlug', { behind: ['body'] }),
    plug('batteryPlug', { behind: ['body'] }),
    part('wires', 'cables', { behind: ['body'], held: ['sensorPlug', 'batteryPlug'] }),
    screw('sensorScrews', { behind: ['body', 'lens'], count: 2 }),
    part('sensor', 'imageSensor', { behind: ['body', 'lens'], held: ['sensorPlug', 'sensorScrews'] }),
  ],
  radio: [
    screw('antennaScrew'),
    part('antenna', 'antenna', { held: ['antennaScrew'] }),
    screw('backScrews', { count: 4 }),
    cover('back', { held: ['backScrews'] }),
    plug('speakerPlug', BACK),
    screw('speakerScrews', { ...BACK, count: 3 }),
    part('speaker', 'speaker', { ...BACK, held: ['speakerPlug', 'speakerScrews'] }),
    screw('receiverScrews', { ...BACK, count: 2 }),
    part('receiver', 'receiver', { ...BACK, held: ['speakerPlug', 'receiverScrews'] }),
  ],
  hdd: [
    screw('lidScrews', { count: 4 }),
    cover('lid', { held: ['lidScrews'] }),
    screw('armScrew', LID),
    part('magnets', 'magnets', { ...LID, held: ['armScrew'] }),
    screw('clampScrews', { ...LID, count: 3 }),
    part('platters', 'platters', { behind: ['lid', 'magnets'], held: ['clampScrews'] }),
    screw('motorScrews', { behind: ['lid', 'platters'], count: 2 }),
    part('motor', 'spindleMotor', { behind: ['lid', 'platters'], held: ['motorScrews'] }),
  ],
  robotWreck: [
    bolt('armBolts', { count: 2 }),
    plug('armPlug'),
    part('arm', 'robotLimb', { held: ['armBolts', 'armPlug'] }),
    bolt('legBolts', { count: 2 }),
    plug('legPlug'),
    part('leg', 'robotLimb', { held: ['legBolts', 'legPlug'] }),
    screw('eyeScrews', { count: 2 }),
    plug('eyePlug', CHEST),
    part('eye', 'robotSensor', { held: ['eyeScrews', 'eyePlug'] }),
    latch('chestLatches', { count: 2 }),
    cover('chest', { held: ['chestLatches'] }),
    plug('servoPlug', CHEST),
    screw('servoScrews', { ...CHEST, count: 2 }),
    part('servo', 'servo', { ...CHEST, held: ['servoPlug', 'servoScrews'] }),
    part('pack', 'robotPack', CHEST),
  ],
  droneWreck: [
    screw('motorScrews1', { count: 2 }),
    part('motor1', 'droneMotor', { held: ['motorScrews1'] }),
    screw('motorScrews2', { count: 2 }),
    part('motor2', 'droneMotor', { held: ['motorScrews2'] }),
    latch('hoodLatches', { count: 2 }),
    cover('hood', { held: ['hoodLatches'] }),
    plug('stabilizerPlug', HOOD),
    screw('stabilizerScrews', { ...HOOD, count: 2 }),
    part('stabilizer', 'stabilizer', { ...HOOD, held: ['stabilizerPlug', 'stabilizerScrews'] }),
    plug('cameraPlug', HOOD),
    screw('cameraScrews', { count: 2 }),
    part('camera', 'cameraModule', { held: ['cameraPlug', 'cameraScrews'] }),
    part('pack', 'dronePack', HOOD),
  ],
  printer: [
    latch('hoodLatches', { count: 2 }),
    cover('hood', { held: ['hoodLatches'] }),
    latch('beltTension', HOOD),
    part('belt', 'belt', { ...HOOD, held: ['beltTension'] }),
    screw('railScrews', { ...HOOD, count: 2 }),
    part('rail', 'guideRail', { ...HOOD, held: ['railScrews', 'belt'] }),
    plug('motorPlug', HOOD),
    screw('motorScrews', { ...HOOD, count: 2 }),
    part('motor', 'stepper', { ...HOOD, held: ['motorPlug', 'motorScrews', 'belt'] }),
  ],
  psu: [
    screw('caseScrews', { count: 4 }),
    cover('case', { held: ['caseScrews'] }),
    plug('fanPlug', { behind: ['case'] }),
    screw('fanScrews', { behind: ['case'], count: 4 }),
    part('fan', 'fan', { behind: ['case'], held: ['fanPlug', 'fanScrews'] }),
    solder('capSolder', { behind: ['case', 'fan'] }),
    part('caps', 'capacitors', { behind: ['case', 'fan'], held: ['capSolder'] }),
    solder('wireSolder', { behind: ['case', 'fan'] }),
    part('wires', 'cables', { behind: ['case', 'fan'], held: ['wireSolder'] }),
  ],
  keyboard: [
    cover('keycaps'),
    screw('plateScrews', { behind: ['keycaps'], count: 4 }),
    solder('switchSolder', { behind: ['keycaps'] }),
    part('switches', 'switches', { behind: ['keycaps'], held: ['switchSolder', 'plateScrews'] }),
    plug('controllerPlug', { behind: ['keycaps', 'switches'] }),
    screw('controllerScrews', { behind: ['keycaps', 'switches'], count: 2 }),
    part('controller', 'keyController', {
      behind: ['keycaps', 'switches'],
      held: ['controllerPlug', 'controllerScrews'],
    }),
  ],
  motherboard: [
    latch('ramClips', { count: 2 }),
    part('ram', 'ram', { held: ['ramClips'] }),
    plug('coolerPlug'),
    screw('coolerScrews', { count: 4 }),
    part('cooler', 'cooler', { held: ['coolerPlug', 'coolerScrews'] }),
    latch('cpuLever', { behind: ['cooler'] }),
    part('cpu', 'cpu', { behind: ['cooler'], held: ['cpuLever'] }),
    solder('chipSolder'),
    part('chips', 'chips', { held: ['chipSolder'] }),
    solder('portSolder'),
    part('ports', 'connectors', { held: ['portSolder'] }),
    solder('capSolder'),
    part('caps', 'capacitors', { held: ['capSolder'] }),
  ],
  owlBody: [
    latch('hatchLatch'),
    // Klapa brzucha zostaje na zawiasie, więc `cover` tylko ją odchyla.
    cover('hatch', { held: ['hatchLatch'] }),
    latch('ramClip', { behind: ['hatch'] }),
    part('ram', 'ram', { behind: ['hatch'], held: ['ramClip'] }),
    latch('diskClip', { behind: ['hatch'] }),
    part('disk', 'ssd', { behind: ['hatch'], held: ['diskClip'] }),
    bolt('wingBoltL'),
    part('wingL', 'owlWingL', { held: ['wingBoltL'] }),
    bolt('wingBoltR'),
    part('wingR', 'owlWingR', { held: ['wingBoltR'] }),
  ],
  laptopBattery: pack(3),
  robotPack: pack(4, true),
  dronePack: pack(2),
  oldPowerbank: pack(2),
  industrialPack: pack(6, true),
  upsPack: pack(6, true),
  vaultPack: guardPack,
  strongPack: guardPack,
  terminal: [
    latch('doorLatch'),
    cover('door', { held: ['doorLatch'] }),
    part('wireA', 'cables', { behind: ['door'] }),
    part('wireB', 'cables', { behind: ['door'] }),
    latch('ramClips', { behind: ['door'], count: 2 }),
    part('ram', 'ram', { behind: ['door'], held: ['ramClips'] }),
    latch('sinkClips', { behind: ['door'], count: 2 }),
    part('sink', 'cooler', { behind: ['door'], held: ['sinkClips'] }),
    screw('boardScrews', { behind: ['door'], count: 4 }),
    part('board', 'motherboard', {
      behind: ['door'],
      held: ['boardScrews', 'sink', 'ram', 'wireA', 'wireB'],
    }),
  ],
  vaultBay: [
    screw('bayScrews', { count: 2 }),
    cover('bayDoor', { held: ['bayScrews'] }),
    latch('bayLatch', { behind: ['bayDoor'] }),
    part('pack', 'vaultPack', { behind: ['bayDoor'], held: ['bayLatch'] }),
  ],
  molHips: [...hip('L'), ...hip('R')],
  empFocus: [
    screw('bracketScrews', { count: 3 }),
    part('bracket', 'focusBracket', { held: ['bracketScrews'] }),
    part('micro', 'keyController', { held: ['bracket'] }),
    part('matrix', 'focusMatrix', { held: ['bracket', 'micro'] }),
    part('ring', 'focusRing', { held: ['bracket', 'micro', 'matrix'] }),
  ],
  emp: [
    screw('casingScrews', { count: 4 }),
    part('casing', 'empCasing', { held: ['casingScrews'] }),
    part('wireA', 'cables', { behind: ['casing'] }),
    part('wireB', 'cables', { behind: ['casing'] }),
    part('cell', 'cell', { behind: ['casing'] }),
    part('controller', 'controlBoard', { behind: ['casing'], held: ['wireB'] }),
    part('stabilizer', 'pulseStabilizer', { behind: ['casing'], held: ['controller'] }),
    part('module', 'powerModule', { behind: ['casing'], held: ['wireA', 'cell'] }),
    part('core', 'pulseCore', { behind: ['casing'], held: ['casing', 'module', 'stabilizer', 'controller', 'wireA', 'wireB'] }),
    screw('focusScrews', { count: 3 }),
    part('focus', 'empFocus', { held: ['focusScrews'] }),
  ],
};

/** Czynności dostępne także wtedy, gdy część siedzi w większym urządzeniu. */
export const EXPOSED: Readonly<Partial<Record<GraphOwner, readonly string[]>>> = {
  motherboard: ['ramClips', 'ram', 'coolerPlug', 'coolerScrews', 'cooler', 'cpuLever', 'cpu'],
};

/** Inne rzeczy, które pasują w to miejsce. Sowa przyjmuje pamięć i dysk z różnych urządzeń. */
export const ALSO_FITS: Readonly<Record<string, readonly ItemId[]>> = {
  'owlBody ram': ['sodimm'],
  'owlBody disk': ['hdd', 'openDisk'],
  'emp controller': ['controllerCard'],
  'emp wireA': ['harness'],
  'emp wireB': ['harness'],
  'terminal wireA': ['harness'],
  'terminal wireB': ['harness'],
  'vaultPack wireA': ['harness'],
  'vaultPack wireB': ['harness'],
  'strongPack wireA': ['harness'],
  'strongPack wireB': ['harness'],
  'vaultBay pack': ['strongPack'],
  'molHips legL': ['molLegL'],
  'molHips legR': ['molLegR'],
  'molHips wireL': ['harness'],
  'molHips wireR': ['harness'],
};

/** Gniazda na części: nazwa miejsca i wszystko, co do niego pasuje. */
export function graphItemsFor(owner: GraphOwner): { id: string; accepts: readonly ItemId[] }[] {
  return GRAPHS[owner].flatMap(({ id, item }) =>
    item === undefined ? [] : [{ id, accepts: [item, ...(ALSO_FITS[`${owner} ${id}`] ?? [])] }],
  );
}

export const TOOL_OF: Readonly<Record<StepKind, Tool>> = {
  screw: 'screwdriver',
  bolt: 'wrench',
  solder: 'iron',
  plug: 'hand',
  latch: 'hand',
  cover: 'hand',
  part: 'hand',
};

/** Śruby, które Pix odzyskuje z tej czynności i musi mieć, żeby ją cofnąć. */
export const screwsIn = ({ kind, count }: Step): number => (kind === 'screw' ? count : 0);

export const isPack = (id: ItemId): id is PackKind => (PACKS as readonly string[]).includes(id);

export function hasGraph(id: ItemId): id is GraphOwner {
  return Object.hasOwn(GRAPHS, id);
}

/**
 * Błędy grafu: nieznane nazwy, cykle i kroki nieosiągalne przy rozbieraniu albo składaniu.
 * Pusta lista oznacza, że każdą część da się wyjąć i włożyć z powrotem.
 */
export function graphErrors(graph: Graph): string[] {
  const errors: string[] = [];
  const ids = new Set(graph.map(({ id }) => id));
  if (ids.size !== graph.length) {
    errors.push('powtórzone nazwy');
  }
  for (const { id, kind, behind, held, item } of graph) {
    for (const other of [...behind, ...held]) {
      if (!ids.has(other)) {
        errors.push(`${id}: nie ma ${other}`);
      }
    }
    if (kind === 'part' && item === undefined) {
      errors.push(`${id}: część bez przedmiotu`);
    }
  }
  const off = new Set<string>();
  const settle = (ready: (step: Step) => boolean, mark: (id: string) => void): void => {
    for (let hasChanged = true; hasChanged; ) {
      hasChanged = false;
      for (const item of graph) {
        if (ready(item)) {
          mark(item.id);
          hasChanged = true;
        }
      }
    }
  };
  settle(
    ({ id, behind, held }) => !off.has(id) && [...behind, ...held].every((other) => off.has(other)),
    (id) => off.add(id),
  );
  errors.push(...[...ids].filter((id) => !off.has(id)).map((id) => `${id}: nie da się zdjąć`));
  settle(
    ({ id, behind }) =>
      off.has(id) &&
      behind.every((other) => off.has(other)) &&
      graph.every((other) => !other.held.includes(id) || !off.has(other.id)) &&
      // Osłona wraca dopiero wtedy, gdy nic pod nią nie czeka na montaż.
      graph.every((other) => !other.behind.includes(id) || !off.has(other.id)),
    (id) => off.delete(id),
  );
  errors.push(...[...off].map((id) => `${id}: nie da się założyć`));
  return errors;
}
