import { VILLAGE_ITEMS, type ItemId, type VillageItem } from '../items/defs.js';

type Turn = readonly [x: number, y: number, z: number];

/** Z którego modelu bierze się wygląd rzeczy i jak ona stoi poza stołem. Kąty w stopniach. */
export interface Look {
  model: string;
  /** Węzeł w modelu, gdy rzecz jest częścią urządzenia. */
  only?: string;
  /** Obrót na ziemi i w rękach. Na stole urządzenie leży otwieraną stroną do góry. */
  stand?: Turn;
  /** Obrót, kierunek i wysokość kamery na ikonie. */
  icon?: Turn;
  yaw?: number;
  tilt?: number;
  /** Modele części są małe, więc na ziemi rysują się większe. */
  scale?: number;
}

const part = (model: string, only: string, look: Partial<Look> = {}): Look => ({ model, only, ...look });
const whole = (model: string, look: Partial<Look> = {}): Look => ({ model, ...look });

export const LOOKS: Readonly<Record<ItemId, Look>> = {
  pc: whole('pc', { stand: [0, 0, 90], icon: [0, 0, 90], yaw: 35 }),
  tv: whole('tv', { stand: [90, 180, 0], icon: [90, 180, 0], yaw: 25, tilt: 20 }),
  laptop: whole('laptop', { tilt: 50 }),
  phone: whole('phone', { tilt: 55, yaw: 25 }),
  server: whole('server', { yaw: 35 }),
  monitor: whole('monitor', { stand: [90, 180, 0], icon: [90, 180, 0], yaw: 25, tilt: 20 }),
  camera: whole('camera', { yaw: -50 }),
  radio: whole('radio', { stand: [90, 180, 0], icon: [90, 180, 0], yaw: 25, tilt: 20 }),
  hdd: whole('hdd', { tilt: 42 }),
  robotWreck: whole('robotWreck', { yaw: 15, tilt: 55 }),
  droneWreck: whole('droneWreck', { yaw: 25, tilt: 45 }),
  printer: whole('printer', { yaw: 30 }),
  psu: whole('psu', {}),
  keyboard: whole('keyboard', { tilt: 50, yaw: 25 }),
  motherboard: whole('motherboard', { tilt: 50 }),

  cpu: part('motherboard', 'cpu', { tilt: 45, scale: 1.8 }),
  ram: part('motherboard', 'ram', { yaw: 25, tilt: 20, scale: 1.5 }),
  sodimm: part('laptop', 'memory', { yaw: 25, tilt: 50, scale: 1.5 }),
  gpu: part('pc', 'gpu', { yaw: -55 }),
  controllerCard: part('server', 'controller', { yaw: 55, tilt: 20 }),
  controlBoard: part('tv', 'control', { tilt: 48 }),
  lcdPanel: part('monitor', 'matrix', { tilt: 48 }),
  laptopDisplay: part('laptop', 'display', { tilt: 48 }),
  backlight: part('monitor', 'light', { tilt: 48 }),
  cameraModule: part('phone', 'camera', { tilt: 55, scale: 2 }),
  imageSensor: part('camera', 'sensor', { yaw: -65, tilt: 20, scale: 1.5 }),
  microphone: part('phone', 'mic', { tilt: 45, scale: 2.4 }),
  speaker: part('radio', 'speaker', { tilt: 38 }),
  receiver: part('radio', 'receiver', { tilt: 42 }),
  antenna: part('radio', 'antenna', { yaw: 10, tilt: 25 }),
  chips: part('motherboard', 'chips', { tilt: 48, scale: 1.4 }),
  connectors: part('motherboard', 'ports', { yaw: 205, tilt: 28, scale: 1.3 }),
  capacitors: part('psu', 'caps', { tilt: 28, scale: 1.7 }),
  cables: part('psu', 'wires', { yaw: 55, tilt: 28, scale: 1.4 }),
  harness: part('tv', 'wires', { yaw: 25, tilt: 48, scale: 1.4 }),
  switches: part('keyboard', 'switches', { tilt: 50, yaw: 25 }),
  keyController: part('keyboard', 'controller', { tilt: 48, scale: 1.4 }),
  cooler: part('motherboard', 'cooler', { tilt: 30, scale: 1.2 }),
  fan: part('psu', 'fan', { tilt: 42, scale: 1.2 }),
  lens: part('camera', 'lens', { yaw: -50, tilt: 25, scale: 1.2 }),
  spindleMotor: part('hdd', 'motor', { tilt: 40, scale: 1.9 }),
  magnets: part('hdd', 'magnets', { tilt: 48, yaw: 15, scale: 1.7 }),
  platters: part('hdd', 'platters', { tilt: 48, scale: 1.4 }),
  stepper: part('printer', 'motor', { tilt: 25, scale: 1.6 }),
  guideRail: part('printer', 'rail', { yaw: 25, tilt: 32 }),
  belt: part('printer', 'belt', { yaw: 20, tilt: 55 }),
  tvCasing: part('tv', 'back', { tilt: 42 }),
  tvStand: part('tv', 'stand', { icon: [90, 180, 0], yaw: 25, tilt: 25, stand: [90, 180, 0] }),
  robotLimb: part('robotWreck', 'arm', { yaw: 15, tilt: 45 }),
  robotSensor: part('robotWreck', 'eye', { tilt: 48, scale: 1.7 }),
  servo: part('robotWreck', 'servo', { tilt: 28, scale: 1.3 }),
  droneMotor: part('droneWreck', 'motor1', { tilt: 35 }),
  stabilizer: part('droneWreck', 'stabilizer', { tilt: 38, scale: 1.3 }),
  powerModule: part('tv', 'power', { tilt: 40 }),
  laptopBattery: whole('laptopBattery', { tilt: 48 }),
  cell: part('laptopBattery', 'cell1', { tilt: 30, yaw: 35, scale: 1.8 }),
  bms: part('industrialPack', 'bms', { tilt: 48, scale: 1.5 }),
  robotPack: whole('robotPack', { tilt: 42 }),
  dronePack: whole('dronePack', { tilt: 45 }),
  oldPowerbank: whole('oldPowerbank', { tilt: 48 }),
  industrialPack: whole('industrialPack', { tilt: 40 }),
  upsPack: whole('upsPack', { tilt: 40 }),
  vaultPack: whole('vaultPack', { tilt: 38 }),
  strongPack: whole('strongPack', { tilt: 38 }),
  guardPlug: part('vaultPack', 'guardPlug', { tilt: 40, yaw: 25, scale: 1.4 }),
  screws: whole('screws', { tilt: 45, scale: 1.8 }),
  pulseCore: part('emp', 'core', { tilt: 25, yaw: 40 }),
  pulseStabilizer: part('emp', 'stabilizer', { tilt: 25, yaw: 40 }),
  empCasing: part('emp', 'casing', { tilt: 25, yaw: 40 }),
  focusMatrix: part('empFocus', 'matrix', { tilt: 30, yaw: 25 }),
  focusRing: part('empFocus', 'ring', { tilt: 30, yaw: 25 }),
  focusBracket: part('empFocus', 'bracket', { tilt: 30, yaw: 25 }),
  molLegOldL: whole('molLegOldL', { stand: [90, 0, 0], tilt: 15, yaw: 35 }),
  molLegOldR: whole('molLegOldR', { stand: [90, 0, 0], tilt: 15, yaw: -35 }),
  molLegL: whole('molLegL', { stand: [90, 0, 0], tilt: 15, yaw: 35 }),
  molLegR: whole('molLegR', { stand: [90, 0, 0], tilt: 15, yaw: -35 }),
  legAdapter: whole('legAdapter', { tilt: 35, scale: 1.4 }),
  terminal: whole('terminal'),
  vaultBay: whole('vaultBay'),
  molHips: whole('molHips'),
  inkCartridge: whole('inkCartridge', { tilt: 35, yaw: 30, scale: 1.3 }),
  phoneBattery: part('phone', 'battery', { tilt: 48, yaw: 25, scale: 1.2 }),
  ssd: part('laptop', 'disk', { tilt: 48, scale: 1.2 }),

  multimeter: whole('multimeter', { tilt: 55, yaw: 20 }),
  powerbank: whole('powerbank', { tilt: 50, yaw: 28 }),
  schemBattery: whole('schemBattery', { tilt: 65, yaw: 18, scale: 1.6 }),
  schemPowerbankA: whole('schemPowerbankA', { tilt: 65, yaw: 18, scale: 1.6 }),
  schemPowerbankB: whole('schemPowerbankB', { tilt: 65, yaw: 18, scale: 1.6 }),
  schemEmpA: whole('schemEmpA', { tilt: 65, yaw: 18, scale: 1.6 }),
  schemEmpB: whole('schemEmpB', { tilt: 65, yaw: 18, scale: 1.6 }),
  schemEmpC: whole('schemEmpC', { tilt: 65, yaw: 18, scale: 1.6 }),
  schemBody: whole('schemBody', { tilt: 65, yaw: 18, scale: 1.6 }),
  sealedDisk: whole('sealedDisk', { tilt: 50 }),
  openDisk: whole('openDisk', { tilt: 50 }),
  crate: whole('crate', { tilt: 30, yaw: 35, scale: 1.3 }),
  owlFirmware: whole('owlFirmware', { tilt: 50 }),
  ghostProgram: whole('ghostProgram', { tilt: 25 }),
  oldDisc: whole('oldDisc', { tilt: 50, scale: 1.4 }),

  // Osobne modele z własnymi teksturami, zbudowane w tools/hero.
  owlBody: whole('owl', { stand: [90, 0, 0], icon: [90, 0, 0], tilt: 12, yaw: 28 }),
  owlWingL: part('owl', 'wingL', { stand: [80, 0, 0], icon: [0, 0, 0], tilt: 35, yaw: 60 }),
  owlWingR: part('owl', 'wingR', { stand: [80, 0, 0], icon: [0, 0, 0], tilt: 35, yaw: -60 }),
  emp: whole('emp', { stand: [90, 0, 0], icon: [90, 0, 0], tilt: 22, yaw: 38 }),
  empFocus: whole('empFocus', { tilt: 30, yaw: 25 }),

  // Rzeczy ze wsi mają modele w public/assets/village. Położone w Koszu są zapakowane w skrzynkę.
  ...(Object.fromEntries(
    VILLAGE_ITEMS.map((id) => [id, whole('crate', { tilt: 30, yaw: 35 })]),
  ) as Record<VillageItem, Look>),
};
