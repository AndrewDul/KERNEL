/** Kategorie plecaka w kolejności filtrów. */
export const CATEGORIES = [
  'electronics',
  'mechanics',
  'robots',
  'tools',
  'devices',
  'weapons',
  'armour',
  'energy',
  'schematics',
  'software',
  'media',
  'story',
  'collectibles',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Piętnaście typów urządzeń do rozbierania. */
export const DEVICE_KINDS = [
  'pc',
  'tv',
  'laptop',
  'phone',
  'server',
  'monitor',
  'camera',
  'radio',
  'hdd',
  'robotWreck',
  'droneWreck',
  'printer',
  'psu',
  'keyboard',
  'motherboard',
] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export interface ItemDef {
  category: Category;
  /** Cena sprawnej sztuki w Bits, robocza. */
  price: number;
  /** Duży sprzęt, który Pix niesie oburącz zamiast chować do plecaka. */
  isBig?: true;
  /** Egzemplarz z własną historią i częściami. Nigdy nie łączy się w stosy. */
  isWhole?: true;
  /** Jedyna taka rzecz w grze. Nie da się jej sprzedać ani wyrzucić. */
  isUnique?: true;
  /** Część zużywana przy naprawie tej rzeczy. Bez niej rzeczy nie da się naprawić. */
  repair?: 'capacitors' | 'cables' | 'servo';
}

const part = (category: Category, price: number, repair?: ItemDef['repair']): ItemDef => ({
  category,
  price,
  ...(repair === undefined ? {} : { repair }),
});
const device = (price: number, isBig = false): ItemDef => ({
  category: 'devices',
  price,
  isWhole: true,
  ...(isBig ? { isBig: true } : {}),
});
const unique = (category: Category): ItemDef => ({ category, price: 0, isUnique: true });

/** Katalog wszystkich rzeczy z odzysku i konstrukcji. Klucze trafiają do zapisu gry. */
const DEFS = {
  pc: device(14, true),
  tv: device(12, true),
  laptop: device(10),
  phone: device(6),
  server: device(18, true),
  monitor: device(8, true),
  camera: device(6),
  radio: device(5),
  hdd: device(4),
  robotWreck: { ...device(16, true), category: 'robots' },
  droneWreck: { ...device(12, true), category: 'robots' },
  printer: device(9, true),
  psu: device(4),
  keyboard: device(3),
  motherboard: { ...device(6), category: 'electronics' },

  cpu: part('electronics', 4, 'capacitors'),
  ram: part('electronics', 3, 'capacitors'),
  sodimm: part('electronics', 3, 'capacitors'),
  gpu: part('electronics', 6, 'capacitors'),
  controllerCard: part('electronics', 4, 'capacitors'),
  controlBoard: part('electronics', 3, 'capacitors'),
  lcdPanel: part('electronics', 4),
  laptopDisplay: part('electronics', 4),
  backlight: part('electronics', 2, 'cables'),
  cameraModule: part('electronics', 3, 'cables'),
  imageSensor: part('electronics', 3),
  microphone: part('electronics', 1),
  speaker: part('electronics', 2, 'cables'),
  receiver: part('electronics', 3, 'capacitors'),
  antenna: part('electronics', 1),
  chips: part('electronics', 2),
  connectors: part('electronics', 1),
  capacitors: part('electronics', 1),
  cables: part('electronics', 1),
  harness: part('electronics', 1),
  switches: part('electronics', 2),
  keyController: part('electronics', 2, 'capacitors'),

  cooler: part('mechanics', 2, 'cables'),
  fan: part('mechanics', 1, 'cables'),
  lens: part('mechanics', 3),
  spindleMotor: part('mechanics', 2, 'cables'),
  magnets: part('mechanics', 2),
  platters: part('mechanics', 2),
  stepper: part('mechanics', 3, 'cables'),
  guideRail: part('mechanics', 2),
  belt: part('mechanics', 1),
  tvCasing: part('mechanics', 2),
  tvStand: part('mechanics', 1),

  robotLimb: part('robots', 5, 'servo'),
  robotSensor: part('robots', 4, 'cables'),
  servo: part('robots', 3),
  droneMotor: part('robots', 3, 'cables'),
  stabilizer: part('robots', 4, 'capacitors'),
  owlWingL: { ...unique('robots') },
  owlWingR: { ...unique('robots') },
  owlBody: { ...unique('robots'), isWhole: true, isBig: true },

  powerModule: part('energy', 3, 'capacitors'),
  /** Ogniwo: sprawne albo martwe. Stan widać dopiero na mierniku. */
  cell: part('energy', 2),
  /** Moduł zarządzania energią z większych pakietów. */
  bms: part('energy', 4, 'capacitors'),
  // Pakiety ogniw. Każdy to osobny egzemplarz z własnymi ogniwami.
  laptopBattery: { ...part('energy', 3), isWhole: true },
  robotPack: { ...part('energy', 5), isWhole: true },
  dronePack: { ...part('energy', 3), isWhole: true },
  oldPowerbank: { ...part('energy', 3), isWhole: true },
  industrialPack: { ...part('energy', 7), isWhole: true },
  upsPack: { ...part('energy', 7), isWhole: true },
  /** Akumulator VAULT-07 i mocniejszy pakiet, który Pix zrobi dopiero we wsi. */
  vaultPack: { ...unique('energy'), isWhole: true },
  strongPack: { ...unique('energy'), isWhole: true },
  guardPlug: unique('energy'),
  phoneBattery: part('energy', 2),

  /** Śrubka z rozbieranego sprzętu. Wraca do otworu albo służy przy innej naprawie. */
  screws: part('mechanics', 1),

  // Części pierwszej broni i jej modułu skupiającego.
  pulseCore: part('electronics', 5, 'cables'),
  pulseStabilizer: part('electronics', 4, 'cables'),
  empCasing: part('mechanics', 3),
  focusMatrix: part('electronics', 5, 'capacitors'),
  focusRing: part('mechanics', 3),
  focusBracket: part('mechanics', 2),

  // Nogi Patcha. Stare zostają na pamiątkę, a nowe trafiają się w złomie transportowym.
  molLegOldL: unique('robots'),
  molLegOldR: unique('robots'),
  molLegL: unique('robots'),
  molLegR: unique('robots'),
  legAdapter: part('robots', 3),

  // Stałe urządzenia świata. Nigdy nie trafiają do plecaka.
  terminal: { ...unique('devices'), isWhole: true, isBig: true },
  vaultBay: { ...unique('robots'), isWhole: true, isBig: true },
  molHips: { ...unique('robots'), isWhole: true, isBig: true },

  inkCartridge: unique('story'),
  multimeter: unique('tools'),
  emp: { ...unique('weapons'), isWhole: true },
  empFocus: { ...unique('weapons'), isWhole: true },
  powerbank: { ...unique('armour'), isWhole: true },

  schemBattery: unique('schematics'),
  schemPowerbankA: unique('schematics'),
  schemPowerbankB: unique('schematics'),
  schemEmpA: unique('schematics'),
  schemEmpB: unique('schematics'),
  schemEmpC: unique('schematics'),
  schemBody: unique('schematics'),

  owlFirmware: unique('software'),
  ghostProgram: { category: 'software', price: 5 },
  ssd: part('media', 4, 'capacitors'),
  /** Każdy dysk to osobny egzemplarz, bo później będzie pamiętał, co na nim wgrano. */
  sealedDisk: { ...part('media', 2), isWhole: true },
  openDisk: { ...part('media', 5), isWhole: true },
  /** Zostaje na ziemi. Pix otwiera ją na miejscu i zabiera zawartość. */
  crate: { ...part('electronics', 0), isWhole: true },
  oldDisc: part('collectibles', 3),

  // Wieś: wędkarstwo.
  rodBasic: part('tools', 6),
  rodFast: part('tools', 12),
  rodStrong: part('tools', 20),
  baitWorm: part('tools', 1),
  baitSpoon: part('tools', 2),
  baitGlow: part('tools', 3),
  fishRoach: part('collectibles', 2),
  fishCarp: part('collectibles', 5),
  fishPike: part('collectibles', 8),
  fishEel: part('collectibles', 10),
  /** Ciężki silnik z dna. Podnosi go tylko wciągarka na łódce. */
  sunkenEngine: part('mechanics', 26),
  // Wieś: części ciała Pixa. Zdjęte wracają do plecaka, a zamontowana jest w miejscu `pix`.
  bodyHeadScout: { ...part('robots', 26), isWhole: true },
  bodyTorsoCargo: { ...part('robots', 24), isWhole: true },
  bodyArmGrip: { ...part('robots', 14), isWhole: true },
  bodyLegTrail: { ...part('robots', 16), isWhole: true },
  /** Żywica do drukarki w pracowni. */
  printResin: part('mechanics', 3),
  // Wieś: ulepszenia łódki.
  boatMotor: { ...part('mechanics', 22), isWhole: true },
  boatBattery: { ...part('energy', 16), isWhole: true },
  boatLight: { ...part('electronics', 8), isWhole: true },
  boatSonar: { ...part('electronics', 18), isWhole: true },
  boatChest: { ...part('mechanics', 9), isWhole: true },
  boatWinch: { ...part('mechanics', 15), isWhole: true },
  boatHull: { ...part('armour', 14), isWhole: true },
} as const satisfies Record<string, ItemDef>;

export type ItemId = keyof typeof DEFS;
/** Rzeczy z rozdziału 2. */
export const VILLAGE_ITEMS = [
  'rodBasic', 'rodFast', 'rodStrong', 'baitWorm', 'baitSpoon', 'baitGlow', 'fishRoach', 'fishCarp', 'fishPike', 'fishEel', 'sunkenEngine',
  'bodyHeadScout', 'bodyTorsoCargo', 'bodyArmGrip', 'bodyLegTrail', 'printResin',
  'boatMotor', 'boatBattery', 'boatLight', 'boatSonar', 'boatChest', 'boatWinch', 'boatHull',
] as const satisfies readonly ItemId[];
export type VillageItem = (typeof VILLAGE_ITEMS)[number];
export const ITEM_DEFS: Readonly<Record<ItemId, ItemDef>> = DEFS;
export const ITEM_IDS = Object.keys(DEFS) as ItemId[];

export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(DEFS, value);
}

export function isDeviceKind(id: ItemId): id is DeviceKind {
  return (DEVICE_KINDS as readonly string[]).includes(id);
}
