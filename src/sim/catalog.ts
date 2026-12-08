import type {
  CarbId,
  CompareSnapshot,
  EngineConfig,
  EngineTuningFlags,
  ExhaustId,
  FaceliftStyle,
  FuelId,
  GearboxSpec,
  HeadId,
  InductionId,
  MudflapStyle,
  PartStyleConfig,
  PedalFeel,
  VehicleConfig,
} from './types';

export const FUEL_RON: Record<FuelId, number> = {
  ai80: 80,
  ai92: 92,
  ai93: 93,
  ai95: 95,
  ai98: 98,
};

export const FUEL_LABELS: Record<FuelId, string> = {
  ai80: 'АИ-80',
  ai92: 'АИ-92',
  ai93: 'АИ-93',
  ai95: 'АИ-95',
  ai98: 'АИ-98',
};

export function fuelFromRon(ron: number): FuelId {
  const order: FuelId[] = ['ai80', 'ai92', 'ai93', 'ai95', 'ai98'];
  for (const id of order) {
    if (FUEL_RON[id] >= ron - 0.35) return id;
  }
  return 'ai98';
}

export const ENGINE_CONSTANTS = {
  rodLengthMm: 134.4,
  deckRadiusMm: 59.97,
  pinDiameterMm: 22,
  cylinderOilSumL: 5.2,
  curbMassKg: 1040,
  frontalAreaM2: 1.93,
  cdStock: 0.47,
  crr: 0.013,
  drivetrainEff: 0.86,
  airDensitySeaLevel: 1.225,
  gasketThicknessMm: 1.25,
  gasketBoreOversizeMm: 3.5,
  fuelDensityKgL: 0.745,
} as const;

export const ROAD_FRICTION: Record<'dry' | 'wet' | 'ice' | 'gravel', number> = {
  dry: 0.88,
  wet: 0.62,
  ice: 0.18,
  gravel: 0.56,
};

export interface PistonSetOption {
  label: string;
  stroke: number | null;
  dia: number | null;
  domeCc: number;
  domeDesc: string;
}

export const PISTON_SETS: PistonSetOption[] = [
  { label: 'Родные', stroke: null, dia: null, domeCc: 0, domeDesc: 'пара под свой ход — дно без сюрпризов' },
  { label: '1.5 (70)', stroke: 70, dia: 82, domeCc: 1.75, domeDesc: '412: купол-вытеснитель (+1.5…+2 см³, под АИ-93)' },
  { label: '1.7 (74.8)', stroke: 74.8, dia: 85, domeCc: -2.75, domeDesc: '3317: лужа со смещением (−2.5…−3 см³)' },
  { label: '1.8 (80)', stroke: 80, dia: 85, domeCc: -11, domeDesc: '3318: огромная лужа (−10…−12 см³, под 76/80)' },
  { label: '2.0 (80)', stroke: 80, dia: 88, domeCc: -10, domeDesc: '248: лужа под низкое сжатие (поршень Ø88, серийный ход 80)' },
];

export function matchPistonSet(nativeStroke: number | null | undefined, bore: number): PistonSetOption {
  const key = nativeStroke ?? null;
  const matches = PISTON_SETS.filter((p) => p.stroke === key);
  if (matches.length === 0) return PISTON_SETS[0];
  if (matches.length === 1) return matches[0];
  return matches.find((p) => p.dia === null || Math.abs(p.dia - bore) <= 0.6) ?? matches[0];
}

export function defaultPistonDomeCc(nativeStroke: number | null | undefined, bore: number): number {
  return matchPistonSet(nativeStroke, bore).domeCc;
}

export function defaultPistonDiaMm(nativeStroke: number | null | undefined, bore: number): number {
  return matchPistonSet(nativeStroke, bore).dia ?? bore;
}

export function closestPistonSetStroke(bore: number, stroke: number): number | null {
  const matches = PISTON_SETS.filter((p) => p.dia !== null && Math.abs(p.dia - bore) <= 0.6);
  if (matches.length === 0) return null;
  matches.sort((a, b) => Math.abs((a.stroke ?? 0) - stroke) - Math.abs((b.stroke ?? 0) - stroke));
  return matches[0].stroke ?? null;
}

export interface HeadOption {
  id: HeadId;
  name: string;
  short: string;
  valves: string;
  portMm: number;
  ports: string;
  ampH: number;
  flowFactor: number;
  ronShift: number;
  note: string;
}

export const HEAD_OPTIONS: HeadOption[] = [
  {
    id: '412',
    name: 'ГБЦ-412 (штатная)',
    short: 'ГБЦ-412',
    valves: '38 / 34',
    portMm: 33,
    ports: '33/31',
    ampH: 0,
    flowFactor: 0.62,
    ronShift: 0,
    note: 'Клапаны 38.0 (38.2) / 34.0 мм, каналы с коллектора 33/31 мм: хороша до ~4500 об/мин — на моторах 1.7–2.0 начинает душить верха.',
  },
  {
    id: '248',
    name: 'ГБЦ-248 (клапаны 39.5 + портинг)',
    short: 'ГБЦ-248',
    valves: '39.5 / 34',
    portMm: 35,
    ports: '35/31',
    ampH: 0.05,
    flowFactor: 0.85,
    ronShift: -0.5,
    note: 'Клапаны 39.5 / 34 мм, каналы 35/31 мм и доработанный коллектор: +5–7 % наполнения на верхах, камера компактнее.',
  },
];

export interface CarbOption {
  id: CarbId;
  name: string;
  short: string;
  diff: string;
  primaryVenturiMm?: number;
  secondaryVenturiMm?: number;
  secondaryMechanical?: boolean;
  secondaryStartsAt?: number;
  capacityLrpm: number;
  choke: number;
  note: string;
}

export const CARB_OPTIONS: CarbOption[] = [
  {
    id: 'k126n',
    name: 'К-126Н (ранний Комби до 1982 г.)',
    short: 'К-126Н',
    diff: '24×23',
    primaryVenturiMm: 24,
    secondaryVenturiMm: 23,
    secondaryMechanical: true,
    secondaryStartsAt: 0.6,
    capacityLrpm: 8.1,
    choke: 0.16,
    note: 'К-126Н с механической второй камерой: первичная заслонка Ø24 мм, вторичная открывается после 60% хода газа.',
  },
  {
    id: 'daaz2140',
    name: 'ДААЗ-2140 (штатный с 1982 г.)',
    short: 'ДААЗ-2140',
    diff: '22×25',
    capacityLrpm: 8.6,
    choke: 0.14,
    note: 'Штатный карб поздних «Комби»: диффузоры 22×25 при смесительных 28/32 мм. Стоку 1.5 хватает, на 1.7–2.0 после ~4700 — рестриктор.',
  },
  {
    id: 'solex21073',
    name: 'Солекс 21073',
    short: 'Солекс 21073',
    diff: '24×24',
    capacityLrpm: 9.95,
    choke: 0.055,
    note: 'Типовой апгрейд 1.7: раскрывает мотор до 5500–6000 об/мин.',
  },
  {
    id: 'solex21041',
    name: 'Солекс 21041',
    short: 'Солекс 21041',
    diff: '24×26',
    capacityLrpm: 10.5,
    choke: 0.05,
    note: 'Самые большие диффузоры из одиночных: топ для 1.8–2.0.',
  },
];

export const INDUCTION_OPTIONS: { id: InductionId; name: string; short: string; note: string }[] = [
  {
    id: 'carb',
    name: 'Карбюратор',
    short: 'Карбюратор',
    note: 'Диффузоры работают рестриктором на верхах — предел потока зависит от объёма мотора.',
  },
  {
    id: 'injector',
    name: 'Инжектор / ресивер',
    short: 'Инжектор',
    note: 'Январь 5.1/7.2 или ресивер: рестрикция диффузоров снята, смесь считается точнее (+4 % наполнения), отсечку можно поднять.',
  },
  {
    id: 'itb',
    name: '4 дросселя (ITB)',
    short: '4 дросселя',
    note: 'Отдельный дроссель на цилиндр: отклик мгновенный, наполнение максимальное (+7 %), гоночный рык на впуске.',
  },
];

export const EXHAUST_OPTIONS: { id: ExhaustId; name: string; short: string; note: string }[] = [
  {
    id: 'stock',
    name: 'Штатный чугунный коллектор',
    short: 'Штатный',
    note: 'Душит продувку цилиндров на оборотах выше ~4000–5000 (зависит от объёма и трубы).',
  },
  {
    id: '421',
    name: 'Паук 4-2-1',
    short: 'Паук 4-2-1',
    note: 'Расширяет полку момента в середине: +3–5 % наполнения там, где машина ездит. Оптимум для города.',
  },
  {
    id: '41',
    name: 'Паук 4-1',
    short: 'Паук 4-1',
    note: 'Спортивный верховой выхлоп: жирнее верха, но низы чуть хуже — для моторов, крутящихся выше 4500.',
  },
];

export const EXHAUST_PIPES = [43, 51, 63] as const;

export const COOLING_OPTIONS = [
  {
    id: 0,
    name: 'Штатный радиатор (мех. вентилятор)',
    short: 'Сток',
    coolMul: 1,
    fanOnC: 92,
    fanPower: 40,
    note: 'Крыльчатка на валу помпы — обдув зависит от оборотов, в пробке на жаре её не хватает. Термостат 80–91 °C.',
  },
  {
    id: 1,
    name: 'Усиленный радиатор (медь, +ряд)',
    short: 'Радиатор+',
    coolMul: 1.22,
    fanOnC: 92,
    fanPower: 40,
    note: 'Трёхрядная медная сота: теплоотвод +22% — на трассе температура стоит, в пробке растёт медленнее.',
  },
  {
    id: 2,
    name: 'Радиатор + электровентилятор',
    short: '+ эл.вент.',
    coolMul: 1.22,
    fanOnC: 87,
    fanPower: 55,
    note: 'Электровентилятор включается по датчику в соте при 87 °C. Самый надёжный рецепт от перегрева в городе.',
  },
];

export const DEFAULT_CUSTOM_GEARS = [3.5, 2.05, 1.35, 1, 0.82];

export const GEARBOX_OPTIONS: GearboxSpec[] = [
  {
    id: 'izh2125_4',
    name: 'ИЖ-2125 «Комби» — родная 4МТ',
    short: 'Ижевская 4-ступка',
    gears: [3.494, 2.042, 1.334, 1],
    reverse: 3.388,
    defaultFd: 4.22,
    note: 'Ряд КПП-412: 1-я 3.494, 2-я 2.042, 3-я 1.334, 4-я прямая; задняя 3.388. Главная пара 4.22.',
  },
  {
    id: 'izh2126_5',
    name: 'Ода 2126 — омская 5МТ (свап)',
    short: 'Омская 5-ступка',
    gears: [3.75, 2.05, 1.37, 1, 0.82],
    reverse: 3.75,
    defaultFd: 4.22,
    note: 'Коробка от «Оды» 2126: средние ряды, комфортная 5-я 0.82.',
  },
  {
    id: 'vaz2107_4',
    name: 'ВАЗ-2107 — 4МТ «классика»',
    short: 'ВАЗ-2107 4-ступка',
    gears: [3.667, 2.1, 1.361, 1],
    reverse: 3.53,
    defaultFd: 4.3,
    note: 'Классический ряд Жигулей: короткая 1-я 3.667, прямая 4-я.',
  },
  {
    id: 'vaz2107_5',
    name: 'ВАЗ-2107 — 5МТ («классика 5-ст»)',
    short: 'ВАЗ-2107 5-ступка',
    gears: [3.667, 2.1, 1.361, 1, 0.819],
    reverse: 3.53,
    defaultFd: 4.22,
    note: 'Пятиступка классики (3.667/2.1/1.361/1.0/0.819, R 3.53) в паре с ГП 4.22 — свап проекта G-Funk Cruiser.',
  },
  {
    id: 'polonez_5',
    name: 'FSO Polonez — 5МТ (свап)',
    short: 'Polonez 5-ступка',
    gears: [3.833, 2.091, 1.357, 1, 0.803],
    reverse: 3.8,
    defaultFd: 4.1,
    note: 'Польская коробка: 1–3 близки к ижевским, 5-я 0.803; для трассы владельцы ставят ГП 3.89–3.91.',
  },
  {
    id: 'sierra_type9_5',
    name: 'Ford Sierra Type 9 (5МТ задний привод)',
    short: 'Ford Sierra Type 9',
    gears: [3.65, 1.97, 1.37, 1, 0.82],
    reverse: 3.66,
    defaultFd: 3.89,
    note: 'Заднеприводная 5-ступка Ford Sierra Type 9 (3.65/1.97/1.37/1.0/0.82) — классический продольный свап на УЗАМ через переходную плиту.',
  },
  {
    id: 'aisin_a42dl',
    name: 'Aisin A42DL / AW70 (4-АКПП гидроавтомат)',
    short: 'Aisin 4-АКПП',
    type: 'at',
    gears: [2.45, 1.45, 1, 0.705],
    reverse: 2.22,
    defaultFd: 4.22,
    hasLockup: true,
    converterStall: 2100,
    torqueRatio: 1.85,
    note: 'Чистый гидроавтомат Aisin без ЭБУ: 3-я прямая (1.0), 4-я Overdrive 0.705 — ~2630–2790 об/мин при 100 км/ч.',
  },
  {
    id: 'getrag_240',
    name: 'BMW Getrag 240 (5МТ от BMW E30 / M10)',
    short: 'BMW Getrag 5-ст',
    gears: [3.717, 2.019, 1.316, 1, 0.805],
    reverse: 3.45,
    defaultFd: 4.22,
    note: 'Немецкая 5-ступка от BMW E30 M10: чёткие спортивные ходы, 5-я 0.805.',
  },
  {
    id: 'custom',
    name: 'Кастомная КПП — свои ряды',
    short: 'Кастом КПП',
    gears: [...DEFAULT_CUSTOM_GEARS],
    reverse: 3.53,
    defaultFd: 4.1,
    note: 'Ручной ввод до пяти передач и главной пары.',
  },
];

export const FINAL_DRIVE_OPTIONS = [
  { ratio: 3.7, origin: 'ВАЗ', note: 'Мост ВАЗ-2106 (3.70) — сверхдлинная трассовая пара (свап)' },
  { ratio: 3.89, origin: 'АЗЛК/ИЖ', note: 'Редуктор М-2140 SL / поздний ИЖ (3.89, 35:9)' },
  { ratio: 3.91, origin: 'АЗЛК', note: 'Скоростной редуктор Москвич-2140 (3.91, 43:11)' },
  { ratio: 4.1, origin: 'ВАЗ', note: 'Мост ВАЗ-2103 (4.10) — универсальный свап' },
  { ratio: 4.22, origin: 'ИЖ штат', note: 'Родной редуктор ИЖ-2125 / М-412 (4.22, 38:9)' },
  { ratio: 4.3, origin: 'ВАЗ', note: 'Мост ВАЗ-2101 (4.30) — тяговая классика' },
  { ratio: 4.44, origin: 'ВАЗ', note: 'Мост ВАЗ-2102 (4.44) — короткая раллийная пара' },
  { ratio: 4.55, origin: 'ИЖ/427', note: 'Грузовой редуктор ИЖ-2715 / М-427 (4.55, 41:9)' },
] as const;

export const FINAL_DRIVES = [3.7, 3.89, 3.91, 4.1, 4.22, 4.3, 4.44, 4.55] as const;

export const TIRE_OPTIONS = [
  { id: '165_70_13', name: '165/80 R13 (штат)', radius: 0.283 },
  { id: '175_70_13', name: '175/70 R13', radius: 0.297 },
  { id: '185_70_13', name: '185/70 R13', radius: 0.311 },
  { id: '175_70_14', name: '175/70 R14 (G-Funk)', radius: 0.286 },
] as const;

export const MASTER_CYLINDERS = [
  {
    id: 'vaz2108',
    name: 'ГТЦ ВАЗ-2108 (Ø 20.64 мм)',
    diameterMm: 20.64,
    firstChamberStrokeMm: 15,
    brakeMul: 0.82,
    note: 'Диаметр мал: первой камеры не хватает на 8 поршней Girling — педаль проваливается.',
  },
  {
    id: 'niva2123',
    name: 'ГТЦ Шеви-Нива 2123 (Ø 22.2 мм)',
    diameterMm: 22.2,
    firstChamberStrokeMm: 18,
    brakeMul: 0.96,
    note: 'Ход педали нормативный (45–55 мм), умеренное усилие — золотая середина для города.',
  },
  {
    id: 'gaz3110',
    name: 'ГТЦ штат М-2140 (25.0) / ГАЗ (25.4)',
    diameterMm: 25.4,
    firstChamberStrokeMm: 18,
    brakeMul: 1.0,
    note: 'Заводской объём М-2140 (Ø 25.0) и ГАЗ-3110 (Ø 25.4): короткая информативная педаль (35–40 мм).',
  },
] as const;

export const SUSP_DROPS = [
  {
    id: 'stock',
    name: 'Заводская высота (сток)',
    clearanceMm: 173,
    ujointDeg: 1.5,
    ok: 'Клиренс под балкой 173 мм, углы крестовин 1.5° — заводская геометрия.',
  },
  {
    id: 'drop35',
    name: 'Дроп −35 мм (параллельные проставки)',
    clearanceMm: 138,
    ujointDeg: 4.2,
    warn: 'ВНИМАНИЕ: Излом хвостовика моста 4.2°! Вибрация и гул кардана на скорости 75–90 км/ч.',
  },
  {
    id: 'drop35wedge',
    name: 'Дроп −35 мм (клиновидные проставки 2.5°)',
    clearanceMm: 138,
    ujointDeg: 1.8,
    ok: 'Углы крестовин скомпенсированы (1.8°), кардан сбалансирован, трансмиссия тихая.',
  },
] as const;

export const AERO_PRESETS = [
  { label: 'Москвич-2141', cd: 0.35, note: '0.35 — один из лучших Cx в СССР' },
  { label: 'ИЖ-2125 «Комби»', cd: 0.47, note: '0.47 — покатая дверь задка «Комби» (по ТХ ПО «Ижмаш»)' },
  { label: 'Фургон / УАЗ', cd: 0.56, note: '0.56 — расчётный худший случай' },
] as const;

export function makeDefaultTuning(overrides?: Partial<EngineTuningFlags>): EngineTuningFlags {
  return {
    sportCam: overrides?.sportCam === true,
    twinCarb: overrides?.twinCarb === true,
    lightPistons: overrides?.lightPistons === true,
    lightFlywheel: overrides?.lightFlywheel === true,
  };
}

export function normalizeEngineConfig(partial: Partial<EngineConfig>): EngineConfig {
  return {
    bore: partial.bore ?? 82,
    stroke: partial.stroke ?? 70,
    chamber: partial.chamber ?? 40.5,
    pistonNativeStroke: partial.pistonNativeStroke ?? null,
    deckClearMm: partial.deckClearMm ?? null,
    headMillMm: partial.headMillMm ?? 0,
    pistonDomeCc: partial.pistonDomeCc ?? null,
    headId: partial.headId ?? '412',
    carbId: partial.carbId ?? 'daaz2140',
    camDuration: partial.camDuration ?? (partial.tuning?.sportCam ? 290 : 260),
    camLift: partial.camLift ?? (partial.tuning?.sportCam ? 10.8 : 9.5),
    camPhaseShift: partial.camPhaseShift ?? 0,
    induction: partial.induction ?? 'carb',
    throttleMm: partial.throttleMm ?? 54,
    exhaust: partial.exhaust ?? 'stock',
    exhaustMm: partial.exhaustMm ?? 43,
    coolingLevel: partial.coolingLevel ?? 0,
    redlineOverride: partial.redlineOverride ?? null,
    powerScale: partial.powerScale,
    tuning: makeDefaultTuning(partial.tuning),
  };
}

export interface EnginePreset {
  id: string;
  name: string;
  desc: string;
  cfg: EngineConfig;
}

export const ENGINE_PRESETS: EnginePreset[] = [
  {
    id: 'uzam412',
    name: 'УЗАМ-412 (1.5 л)',
    desc: 'Штатный мотор «Комби» и ИЖ-412: 75 л.с. @ 5800, 114 Н·м @ 3800, верховой короткоходный характер.',
    cfg: normalizeEngineConfig({
      bore: 82,
      stroke: 70,
      chamber: 40.5,
      headId: '412',
      carbId: 'k126n',
      powerScale: 0.945,
    }),
  },
  {
    id: 'folk17',
    name: 'G-Funk 1.7 (блок 1.5 + фрез. ГБЦ)',
    desc: 'Блок 1.5 + колено 74.8 + гильзы 85 мм + фрезеровка ГБЦ 1.2 мм под АИ-92. Недоход 0.00, 9.26:1, ~96 л.с., 146 Н·м.',
    cfg: normalizeEngineConfig({
      bore: 85,
      stroke: 74.8,
      chamber: 46.2,
      pistonNativeStroke: 74.8,
      deckClearMm: 0,
      headMillMm: 1.2,
      pistonDomeCc: -2.75,
      headId: '412',
      carbId: 'solex21073',
      exhaust: '421',
      exhaustMm: 51,
      camDuration: 276,
      camLift: 10.2,
      camPhaseShift: 6,
      coolingLevel: 2,
      redlineOverride: 6000,
      powerScale: 0.976,
    }),
  },
  {
    id: 'uzam3317',
    name: 'УЗАМ-3317 (1.7 л)',
    desc: 'Поздний 1.7 от «Оды» 2126: больше момента в середине, паспортные ~85 л.с. под АИ-92.',
    cfg: normalizeEngineConfig({
      bore: 85,
      stroke: 74.8,
      chamber: 44.5,
      pistonNativeStroke: 74.8,
      headId: '412',
      carbId: 'solex21073',
      powerScale: 1.0,
    }),
  },
  {
    id: 'uzam_hybrid_17_15',
    name: 'Гибрид: поршни 1.7 на колене 1.5',
    desc: '85-мм поршни на колене 70 мм: недоход 2.4 мм, сжатие падает до ~7.3:1. Неубиваем, но вялый.',
    cfg: normalizeEngineConfig({
      bore: 85,
      stroke: 70,
      chamber: 39.5,
      pistonNativeStroke: 74.8,
      powerScale: 0.915,
    }),
  },
  {
    id: 'vaz2106',
    name: 'ВАЗ-2106 (1.6 л)',
    desc: 'Классический длинноходный свап 79×80 мм — уверенная тяга с низов.',
    cfg: normalizeEngineConfig({
      bore: 79,
      stroke: 80,
      chamber: 45.5,
      powerScale: 1.016,
    }),
  },
  {
    id: 'vaz21083',
    name: 'ВАЗ-21083 (1.5 л)',
    desc: 'Высокофорсированный мотор 82×71 мм, степень сжатия ~9.9:1, крутильный характер.',
    cfg: normalizeEngineConfig({
      bore: 82,
      stroke: 71,
      chamber: 35,
      powerScale: 0.93,
    }),
  },
  {
    id: 'uzam3318',
    name: 'УЗАМ-3318 (1.8 л)',
    desc: 'Гильзы 85 мм + колено 80 мм: длинный ход, ~95 л.с. под АИ-92.',
    cfg: normalizeEngineConfig({
      bore: 85,
      stroke: 80,
      chamber: 46.5,
      pistonNativeStroke: 80,
      carbId: 'solex21073',
      powerScale: 1.04,
    }),
  },
  {
    id: 'uzam3320',
    name: 'УЗАМ-3320 / 248 (2.0 л)',
    desc: 'Гильзы 88 мм + колено 80 мм + ГБЦ-248: 112+ л.с. и мощная тяга во всём диапазоне.',
    cfg: normalizeEngineConfig({
      bore: 88,
      stroke: 80,
      chamber: 47,
      pistonNativeStroke: 80,
      headId: '248',
      carbId: 'solex21041',
      exhaust: '421',
      exhaustMm: 51,
      powerScale: 1.09,
    }),
  },
  {
    id: 'custom',
    name: 'Кастом / гибрид',
    desc: 'Свободная сборка: любые гильзы, колено, распредвал, питание и выпуск.',
    cfg: normalizeEngineConfig({
      bore: 82,
      stroke: 76,
      chamber: 41,
      powerScale: 1.0,
    }),
  },
];

export interface BodyColorOption {
  id: string;
  name: string;
  light: string;
  mid: string;
  dark: string;
}

export const BODY_COLORS: BodyColorOption[] = [
  { id: 'orange106', name: 'Оранжевый (код 106)', light: '#f49a52', mid: '#e2761d', dark: '#8f4a10' },
  { id: 'yellow102', name: 'Жёлтый (код 102)', light: '#eed36a', mid: '#d9ae32', dark: '#8f6f1a' },
  { id: 'blue407', name: 'Светло-голубой (407)', light: '#b6d6e4', mid: '#84b3c8', dark: '#4a7b93' },
  { id: 'beige101', name: 'Бежевый (101)', light: '#f0e3c4', mid: '#d9c496', dark: '#9b8558' },
  { id: 'white', name: 'Ярко-белый', light: '#f4f6ef', mid: '#d8ded2', dark: '#9aa396' },
  { id: 'izhgreen', name: 'Ижевский зелёный', light: '#57a46d', mid: '#37754c', dark: '#1d462e' },
  { id: 'corrida', name: '«Коррида»', light: '#c74c39', mid: '#9c2f25', dark: '#5f1a13' },
  { id: 'graphite', name: 'Графит', light: '#5f6662', mid: '#3b423e', dark: '#1a1f1c' },
];

export const PART_STYLE_DEFAULT: PartStyleConfig = {
  head: 'izh-ref',
  grille: 'izh-ref',
  tail: 'vert',
  wheel: 'izh-cap',
  paint: 'ral',
  rimR: 205,
  hBord: 22,
  tBord: 7,
  mudflaps: 'stock',
  roofRack: false,
  rallyFog: false,
  strutBrace: false,
};

export const PART_STYLE_OPTIONS = {
  head: [
    { id: 'izh-ref', label: 'ФГ-122 / FER (1973)', hint: 'Прямоугольные фары ГДР FER в глубоких хром-очках' },
    { id: 'round-82', label: 'Круглая ФГ-140 (1982)', hint: 'Круглые фары 7" с хром-ободками в чёрной маске ИЖ-21251' },
    { id: 'black-fer', label: 'Чёрный FER (переходн.)', hint: 'Переходная редкость: прямоугольные фары FER в чёрной рамке' },
    { id: 'azlk-rally', label: 'Ралли AZLK (экспорт)', hint: 'Широкие прямоугольные блок-фары экспортного ралли-обвеса' },
    { id: 'smoke', label: 'Смок (FER)', hint: 'Тёмные тонированные линзы — ночная сцена' },
  ],
  grille: [
    { id: 'izh-ref', label: 'Заводская ИЖ (1973)', hint: 'Хром-рёбра, центральная хром-полоса, синяя эмблема ИЖ' },
    { id: 'black', label: 'Чёрная 1982 (ИЖ)', hint: 'Чёрная пластиковая решётка ИЖ-21251 без хром-перекладины' },
    { id: 'azlk', label: 'Экспорт AZLK', hint: 'Горизонтальные чёрные ламели во всю ширину и шильдик AZLK' },
    { id: 'early', label: 'Ранняя хром', hint: 'Светлая хромированная решётка первых серий' },
    { id: 'mesh', label: 'Сетка спорт', hint: 'Тёмная спортивная сетка без перекладины' },
  ],
  tail: [
    { id: 'izh-ref', label: 'Заводские', hint: 'Янтарь + красный + белый ход, хром-кант 7 мм' },
    { id: 'vert', label: 'Вертикаль', hint: 'Вертикальная секция — одобренный вариант «vert»' },
    { id: 'band', label: 'Лента', hint: 'Горизонтальная полоса во всю ширину' },
    { id: 'square', label: 'Квадрат', hint: 'Прямоугольные блоки — поздние выпуски' },
  ],
  wheel: [
    { id: 'gta', label: 'Сток классика', hint: 'Штатный силуэт колеса' },
    { id: 'izh-cap', label: 'Штамповка + колпак', hint: 'Сталь + хром-колпак с «ИЖ»' },
    { id: 'paint', label: 'В цвет кузова', hint: 'Диск красится в текущий цвет машины' },
    { id: 'dawn', label: 'Тёмные', hint: 'Тёмная сталь с прорезями' },
    { id: 'alloy', label: 'Литьё 8 спиц', hint: 'Светлый сплав' },
    { id: 'black', label: 'Чёрная сталь', hint: 'Одобренный вариант «black» — окна штамповки' },
  ],
  paint: [
    { id: 'ral', label: 'RAL 1015', hint: '«Слоновая кость» — светлый верх' },
    { id: 'murena', label: 'Мурена', hint: 'Коричнево-оранжевый заводской' },
    { id: 'baltika', label: 'Балтика', hint: 'Серо-голубой заводской' },
  ],
  mudflaps: [
    { id: 'stock', label: 'Штат ИЖ', hint: 'Классические чёрные резиновые брызговики' },
    { id: 'rally', label: 'Ралли красные', hint: 'Широкие раллийные брызговики с кронштейнами' },
    { id: 'none', label: 'Без брызговиков', hint: 'Чистые колёсные арки без брызговиков' },
  ] as { id: MudflapStyle; label: string; hint: string }[],
} as const;

export interface ShowroomPreset {
  id: string;
  icon: string;
  name: string;
  badge: string;
  desc: string;
  facelift: FaceliftStyle;
  bodyColor: string;
  partStyle?: Partial<PartStyleConfig>;
  cfg: Partial<VehicleConfig>;
}

export const SHOWROOM_PRESETS: ShowroomPreset[] = [
  {
    id: 'stock1982',
    icon: '🏭',
    name: 'Сток 1982',
    badge: 'Завод Ижмаш',
    desc: 'Поздний ИЖ-21251: УЗАМ-412 (1.5 л, 8.8:1, АИ-92/93), ДААЗ-2140, КПП-4МТ, клиренс 173 мм, чёрная решётка и круглые фары, штатный ГТЦ М-2140 (Ø25 мм).',
    facelift: '1982',
    bodyColor: 'izhgreen',
    partStyle: { grille: 'black', head: 'round-82' },
    cfg: {
      presetId: 'uzam412',
      engine: normalizeEngineConfig({
        bore: 82,
        stroke: 70,
        chamber: 40.5,
        headId: '412',
        carbId: 'daaz2140',
        exhaust: 'stock',
        exhaustMm: 43,
        powerScale: 0.945,
      }),
      gearboxId: 'izh2125_4',
      fd: 4.22,
      tireId: '165_70_13',
      tireCustom: null,
      payload: 100,
      cd: 0.47,
      frontalArea: 1.93,
      fuel: 'ai93',
      ignitionBase: 10,
      autoClutch: true,
      masterCyl: 'gaz3110',
      suspDrop: 'stock',
    },
  },
  {
    id: 'early1973',
    icon: '✨',
    name: 'Хром 1973',
    badge: 'Ранний винтаж',
    desc: 'ИЖ-2125 первой серии: УЗАМ-412, К-126Н с мех. вторичной камерой, хром-решётка, прямоугольные фары FER (ГДР). Голубой 407.',
    facelift: '1973',
    bodyColor: 'blue407',
    partStyle: { grille: 'izh-ref', head: 'izh-ref' },
    cfg: {
      presetId: 'uzam412',
      engine: normalizeEngineConfig({
        bore: 82,
        stroke: 70,
        chamber: 40.5,
        headId: '412',
        carbId: 'k126n',
        exhaust: 'stock',
        exhaustMm: 43,
        powerScale: 0.945,
      }),
      gearboxId: 'izh2125_4',
      fd: 4.22,
      tireId: '165_70_13',
      tireCustom: null,
      payload: 100,
      cd: 0.47,
      frontalArea: 1.93,
      fuel: 'ai93',
      ignitionBase: 10,
      autoClutch: true,
      masterCyl: 'gaz3110',
      suspDrop: 'stock',
    },
  },
  {
    id: 'gfunk',
    icon: '🎷',
    name: 'G-Funk 1.7',
    badge: 'Наш проект',
    desc: 'Круизер «G-Funk»: блок 1.5 + колено 74.8 + поршни 85 + фрезеровка 1.2 мм (9.26:1), вал 276°/+6°, Солекс 21073, 4-2-1, КПП-5 ВАЗ-2107 + 175/70 R14.',
    facelift: '1973',
    bodyColor: 'orange106',
    partStyle: { grille: 'izh-ref', head: 'izh-ref' },
    cfg: {
      presetId: 'folk17',
      engine: normalizeEngineConfig({
        bore: 85,
        stroke: 74.8,
        chamber: 46.2,
        pistonNativeStroke: 74.8,
        deckClearMm: 0,
        headMillMm: 1.2,
        pistonDomeCc: -2.75,
        headId: '412',
        carbId: 'solex21073',
        camDuration: 276,
        camLift: 10.2,
        camPhaseShift: 6,
        induction: 'carb',
        exhaust: '421',
        exhaustMm: 51,
        coolingLevel: 2,
        redlineOverride: 6000,
        powerScale: 0.976,
      }),
      gearboxId: 'vaz2107_5',
      fd: 4.22,
      tireId: '175_70_14',
      tireCustom: null,
      payload: 100,
      cd: 0.47,
      frontalArea: 1.93,
      fuel: 'ai92',
      ignitionBase: 9,
      autoClutch: true,
      masterCyl: 'gaz3110',
      suspDrop: 'drop35wedge',
    },
  },
  {
    id: 'rally20',
    icon: '🏁',
    name: 'Ралли 2.0L',
    badge: 'Боевой спорт',
    desc: 'Спорт-прототип УЗАМ 2.0 (88×80), ГБЦ-248, вал 300°/11.5, 4 дросселя (ITB), паук 4-1 63 мм, отсечка 7000, АИ-98, КПП Ford Sierra Type 9 + ГП 4.44 (ВАЗ).',
    facelift: '1982',
    bodyColor: 'corrida',
    partStyle: { grille: 'azlk', head: 'azlk-rally', mudflaps: 'rally', rallyFog: true },
    cfg: {
      presetId: 'custom',
      engine: normalizeEngineConfig({
        bore: 88,
        stroke: 80,
        chamber: 36,
        pistonNativeStroke: 80,
        deckClearMm: 0,
        headMillMm: 0.8,
        pistonDomeCc: -10,
        headId: '248',
        carbId: 'solex21041',
        camDuration: 300,
        camLift: 11.5,
        camPhaseShift: -2,
        induction: 'itb',
        throttleMm: 58,
        exhaust: '41',
        exhaustMm: 63,
        coolingLevel: 2,
        redlineOverride: 7000,
        powerScale: 1.35,
        tuning: makeDefaultTuning({
          sportCam: true,
          twinCarb: true,
          lightPistons: true,
          lightFlywheel: true,
        }),
      }),
      gearboxId: 'sierra_type9_5',
      fd: 4.44,
      tireId: '185_70_13',
      tireCustom: null,
      payload: 75,
      cd: 0.45,
      frontalArea: 1.93,
      fuel: 'ai98',
      ignitionBase: 12,
      autoClutch: true,
      masterCyl: 'gaz3110',
      suspDrop: 'drop35wedge',
    },
  },
  {
    id: 'cargo',
    icon: '🥔',
    name: 'Картошковоз',
    badge: 'Трудовые будни',
    desc: 'Дефорс под АИ-80 (СЖ ~6.9:1, УОЗ 6°), +400 кг груза в багажнике и ГТЦ ВАЗ-2108 Ø20.64 (недостаточный объём для 8-поршневых суппортов).',
    facelift: '1982',
    bodyColor: 'beige101',
    partStyle: { grille: 'black', head: 'round-82', roofRack: true },
    cfg: {
      presetId: 'uzam412',
      engine: normalizeEngineConfig({
        bore: 82,
        stroke: 70,
        chamber: 49,
        pistonNativeStroke: 70,
        deckClearMm: 0,
        pistonDomeCc: -7,
        headId: '412',
        carbId: 'daaz2140',
        exhaust: 'stock',
        exhaustMm: 43,
        powerScale: 0.85,
      }),
      gearboxId: 'izh2125_4',
      fd: 4.22,
      tireId: '165_70_13',
      tireCustom: null,
      payload: 400,
      cd: 0.47,
      frontalArea: 1.93,
      fuel: 'ai80',
      ignitionBase: 6,
      autoClutch: true,
      masterCyl: 'vaz2108',
      suspDrop: 'stock',
    },
  },
  {
    id: 'cali',
    icon: '🌴',
    name: 'Cali Cruiser (АКПП)',
    badge: 'Круиз-мечта',
    desc: 'Калифорнийский круиз: УЗАМ 1.7 (9.26:1) + 4-ступенчатый гидроавтомат Aisin A42DL с Overdrive 0.705 (~2740 об/мин при 100 км/ч).',
    facelift: '1973',
    bodyColor: 'orange106',
    partStyle: { grille: 'izh-ref', head: 'izh-ref' },
    cfg: {
      presetId: 'folk17',
      engine: normalizeEngineConfig({
        bore: 85,
        stroke: 74.8,
        chamber: 46.2,
        pistonNativeStroke: 74.8,
        deckClearMm: 0,
        headMillMm: 1.2,
        pistonDomeCc: -2.75,
        headId: '412',
        carbId: 'solex21073',
        camDuration: 276,
        camLift: 10.2,
        camPhaseShift: 6,
        induction: 'carb',
        exhaust: '421',
        exhaustMm: 51,
        coolingLevel: 2,
        redlineOverride: 6000,
        powerScale: 0.976,
      }),
      gearboxId: 'aisin_a42dl',
      fd: 4.22,
      tireId: '175_70_14',
      tireCustom: null,
      payload: 100,
      cd: 0.47,
      frontalArea: 1.93,
      fuel: 'ai92',
      ignitionBase: 9,
      autoClutch: true,
      masterCyl: 'gaz3110',
      suspDrop: 'drop35wedge',
    },
  },
];

export const DEFAULT_VEHICLE_CONFIG: VehicleConfig = {
  presetId: 'uzam412',
  engine: normalizeEngineConfig({
    bore: 82,
    stroke: 70,
    chamber: 40.5,
    headId: '412',
    carbId: 'k126n',
    exhaust: 'stock',
    exhaustMm: 43,
    powerScale: 0.945,
  }),
  gearboxId: 'izh2125_4',
  customGears: [...DEFAULT_CUSTOM_GEARS],
  customReverse: 3.53,
  fd: 4.22,
  tireId: '165_70_13',
  tireCustom: null,
  payload: 100,
  cd: 0.47,
  frontalArea: 1.93,
  fuel: 'ai93',
  ignitionBase: 10,
  autoClutch: true,
  pedalFeel: 'balanced',
  masterCyl: 'gaz3110',
  suspDrop: 'stock',
  vshT: true,
  vshP: true,
};

export interface TourChapter {
  icon: string;
  title: string;
  story: string[];
  tip: string;
  action: { tab: string; stepId?: string; label: string };
}

export const TOUR_CHAPTERS: TourChapter[] = [
  {
    icon: '🔑',
    title: 'Утро в гараже: живой УЗАМ',
    story: [
      'Осень 1973-го. В гараже стоит свежий ИЖ-2125 «Комби». Мотор остывший: поверни ключ зажигания, вытяни подсос на холодную и крутани стартер — услышишь тяжёлую прокрутку и вспышки в четырёх цилиндрах 1-3-4-2.',
      'Когда мотор схватит, по мере прогрева плавно убирай подсос (иначе зальёт свечи), включай габариты или фары на панели П44, а если хочется сразу на трассу — нажми «Быстрый прогрев».',
    ],
    tip: 'Чтобы не переключать сцепление вручную, включи автосцепу или просто жми W / ↑ — симулятор подхватит старт сам.',
    action: { tab: 'garage', label: 'К приборке и педалям' },
  },
  {
    icon: '🔩',
    title: 'Механика внутри: 720° цикла и КШМ',
    story: [
      'Открой вкладку «ДВС в разрезе»: здесь видно ход поршня, угол шатуна при дезаксаже, реальную геометрию камеры сгорания и перекрытие клапанов по распредвалу.',
      'Переключайся между книжной гравюрой и зелёным осциллографом, прокручивай коленвал вручную до любого градуса 0–720° или наблюдай живой такт на холостых.',
    ],
    tip: 'Вся геометрия (ход S, диаметр B, фаза и подъём вала) синхронизируется с физикой мотора в реальном времени.',
    action: { tab: 'engine', label: 'Открыть разрез ДВС' },
  },
  {
    icon: '🔧',
    title: 'Мастерская: от стока до G-Funk 1.7 и 2.0L',
    story: [
      'В «Тюнинге» собрана настоящая линейка железа УЗАМ: от родного 1.5 (82×70) с К-126Н до 1.7 с фрезеровкой ГБЦ и 2.0 с четырьмя дросселями и ГБЦ-248.',
      'Снизу графики ВСХ и скорости по передачам пересчитываются мгновенно, а индикатор совместимости предупредит, если поршень не лезет в гильзу или АИ-80 зазвенит от детонации.',
    ],
    tip: 'Попробуй готовые профили шоу-рума (например, «G-Funk 1.7» или «Cali Cruiser (АКПП)») и сравни их кривые.',
    action: { tab: 'tune', stepId: 'block', label: 'Перейти в мастерскую' },
  },
  {
    icon: '⚙️',
    title: 'Трансмиссия, ГП и кастом-стили 3D',
    story: [
      'Выбирай 4- и 5-ступенчатые КПП (родная ИЖ, ВАЗ-2107, Getrag 240, Polonez, Ford Sierra Type 9) или классический гидроавтомат Aisin A42DL с блокировкой гидротрансформатора.',
      'Здесь же можно поменять тип фар ФГ-122, решётку, задние фонари, колёса и заводской цвет кузова на 3D-машине.',
    ],
    tip: 'Если занизить машину проставками без клина (4.2° на крестовине), услышишь характерный гул кардана на 75–90 км/ч.',
    action: { tab: 'tune', stepId: 'gearbox', label: 'КПП и стиль 3D' },
  },
  {
    icon: '📈',
    title: 'Барабанный диностенд и выбег DIN 70020',
    story: [
      'Настоящий замер на инерционных барабанах: сначала прогрев и стабилизация на 3-й или прямой передаче, затем полный газ (WOT) до отсечки — и честный выбег с выжатым сцеплением.',
      'Из выбега стенд аппроксимирует потери в КПП и заднем мосту, пересчитывает колёсную мощность (WHP) в маховичную (BHP) по стандарту DIN 70020 и печатает протокол.',
    ],
    tip: 'Протокол стенда можно скачать в виде PNG-карточки и положить в архив прогонов.',
    action: { tab: 'dyno', label: 'На диностенд' },
  },
  {
    icon: '📊',
    title: 'Лаборатория сравнения сборок',
    story: [
      'Сохраняй удачные сборки кнопкой «В сравнение»: кривые момента и мощности ложатся пунктиром поверх текущего графика, а таблица сразу подсвечивает разницу в разгоне 0–100, максималке и расходе.',
      'Любой сохранённый вариант можно в один клик вернуть обратно в гараж.',
    ],
    tip: 'Сравнения и бортжурнал автоматически сохраняются в памяти браузера.',
    action: { tab: 'compare', label: 'Открыть сравнение' },
  },
];

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function sanitizeConfig(raw: unknown): Partial<VehicleConfig> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<VehicleConfig> = {};

  if (typeof r.presetId === 'string') out.presetId = r.presetId;

  if (r.engine && typeof r.engine === 'object') {
    const e = r.engine as Record<string, unknown>;
    const t = e.tuning && typeof e.tuning === 'object' ? (e.tuning as Record<string, unknown>) : {};
    const headId: HeadId = e.headId === '248' ? '248' : '412';
    const carbValid: CarbId[] = ['k126n', 'daaz2140', 'solex21073', 'solex21041'];
    const carbId: CarbId = carbValid.includes(e.carbId as CarbId) ? (e.carbId as CarbId) : 'daaz2140';
    const indValid: InductionId[] = ['carb', 'injector', 'itb'];
    const induction: InductionId = indValid.includes(e.induction as InductionId)
      ? (e.induction as InductionId)
      : 'carb';
    const exhValid: ExhaustId[] = ['stock', '421', '41'];
    const exhaust: ExhaustId = exhValid.includes(e.exhaust as ExhaustId) ? (e.exhaust as ExhaustId) : 'stock';

    out.engine = {
      bore: num(e.bore, 82, 64, 100),
      stroke: num(e.stroke, 70, 56, 110),
      chamber: num(e.chamber, 40.5, 22, 75),
      pistonNativeStroke:
        e.pistonNativeStroke == null ? null : num(e.pistonNativeStroke, 70, 56, 110),
      deckClearMm: e.deckClearMm == null ? null : num(e.deckClearMm, 0, -2, 8),
      headMillMm: num(e.headMillMm, 0, 0, 2.5),
      pistonDomeCc: e.pistonDomeCc == null ? null : num(e.pistonDomeCc, 0, -15, 15),
      headId,
      carbId,
      camDuration: num(e.camDuration, 260, 250, 315),
      camLift: num(e.camLift, 9.5, 9, 12.5),
      camPhaseShift: num(e.camPhaseShift, 0, -6, 6),
      induction,
      throttleMm: num(e.throttleMm, 54, 42, 70),
      exhaust,
      exhaustMm: num(e.exhaustMm, 43, 38, 76),
      coolingLevel: Math.round(num(e.coolingLevel, 0, 0, 2)),
      redlineOverride: e.redlineOverride == null ? null : Math.round(num(e.redlineOverride, 6000, 4200, 7800)),
      powerScale: typeof e.powerScale === 'number' && Number.isFinite(e.powerScale) ? e.powerScale : undefined,
      tuning: makeDefaultTuning({
        sportCam: t.sportCam === true,
        twinCarb: t.twinCarb === true,
        lightPistons: t.lightPistons === true,
        lightFlywheel: t.lightFlywheel === true,
      }),
    };
  }

  if (typeof r.gearboxId === 'string') {
    const normalizedGb = r.gearboxId === 'azlk2141_5' ? 'sierra_type9_5' : r.gearboxId;
    if (GEARBOX_OPTIONS.some((g) => g.id === normalizedGb)) {
      out.gearboxId = normalizedGb;
    }
  }
  if (Array.isArray(r.customGears) && r.customGears.length >= 3 && r.customGears.length <= 6) {
    out.customGears = r.customGears.map((g, i) => num(g, DEFAULT_CUSTOM_GEARS[i] ?? 1, 0.4, 6.5));
  }
  if (typeof r.customReverse === 'number') out.customReverse = num(r.customReverse, 3.53, 1.5, 6);
  if (typeof r.fd === 'number') out.fd = num(r.fd, 4.22, 2.5, 5.5);
  if (typeof r.tireId === 'string' && TIRE_OPTIONS.some((t) => t.id === r.tireId)) {
    out.tireId = r.tireId;
  }
  if (r.tireCustom && typeof r.tireCustom === 'object') {
    const tc = r.tireCustom as Record<string, unknown>;
    out.tireCustom = {
      widthMm: num(tc.widthMm, 175, 135, 265),
      profilePct: num(tc.profilePct, 70, 35, 85),
      rimIn: num(tc.rimIn, 13, 12, 18),
    };
  } else if (r.tireCustom === null) {
    out.tireCustom = null;
  }
  if (typeof r.payload === 'number') out.payload = num(r.payload, 100, 0, 600);
  if (typeof r.cd === 'number') out.cd = num(r.cd, 0.45, 0.25, 0.8);
  if (typeof r.frontalArea === 'number') out.frontalArea = num(r.frontalArea, 1.93, 1.5, 3.0);
  if (typeof r.fuel === 'string' && r.fuel in FUEL_RON) out.fuel = r.fuel as FuelId;
  if (typeof r.ignitionBase === 'number') out.ignitionBase = num(r.ignitionBase, 10, 0, 22);
  if (typeof r.autoClutch === 'boolean') out.autoClutch = r.autoClutch;
  if (r.pedalFeel === 'gentle' || r.pedalFeel === 'balanced' || r.pedalFeel === 'sport') {
    out.pedalFeel = r.pedalFeel as PedalFeel;
  }
  if (typeof r.masterCyl === 'string') out.masterCyl = r.masterCyl;
  if (typeof r.suspDrop === 'string') out.suspDrop = r.suspDrop;
  if (typeof r.showroomId === 'string') out.showroomId = r.showroomId;
  if (typeof r.showroomSig === 'string') out.showroomSig = r.showroomSig;
  if (typeof r.vshT === 'boolean') out.vshT = r.vshT;
  if (typeof r.vshP === 'boolean') out.vshP = r.vshP;

  return out;
}

export function sanitizeCompareSnapshots(raw: unknown): CompareSnapshot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is CompareSnapshot => Boolean(item && typeof item === 'object' && 'id' in item && 'vsh' in item && 'metrics' in item))
    .slice(0, 8);
}

const VALID_HEADS: Set<string> = new Set(PART_STYLE_OPTIONS.head.map((x) => x.id));
const VALID_GRILLES: Set<string> = new Set(PART_STYLE_OPTIONS.grille.map((x) => x.id));
const VALID_TAILS: Set<string> = new Set(PART_STYLE_OPTIONS.tail.map((x) => x.id));
const VALID_WHEELS: Set<string> = new Set(PART_STYLE_OPTIONS.wheel.map((x) => x.id));
const VALID_PAINTS: Set<string> = new Set(PART_STYLE_OPTIONS.paint.map((x) => x.id));
const VALID_MUDFLAPS: Set<string> = new Set(PART_STYLE_OPTIONS.mudflaps.map((x) => x.id));

export function loadPartStyles(): PartStyleConfig {
  try {
    const raw = localStorage.getItem('izh2125-partstyles');
    if (!raw) return { ...PART_STYLE_DEFAULT };
    const p = JSON.parse(raw) as Partial<PartStyleConfig>;
    const normalizedHead = p.head === 'twin' ? 'round-82' : p.head;
    const normalizedGrille = p.grille === 'horz' ? 'azlk' : p.grille;
    return {
      head: normalizedHead && VALID_HEADS.has(normalizedHead) ? normalizedHead : PART_STYLE_DEFAULT.head,
      grille: normalizedGrille && VALID_GRILLES.has(normalizedGrille) ? normalizedGrille : PART_STYLE_DEFAULT.grille,
      tail: p.tail && VALID_TAILS.has(p.tail) ? p.tail : PART_STYLE_DEFAULT.tail,
      wheel: p.wheel && VALID_WHEELS.has(p.wheel) ? p.wheel : PART_STYLE_DEFAULT.wheel,
      paint: p.paint && VALID_PAINTS.has(p.paint) ? p.paint : PART_STYLE_DEFAULT.paint,
      rimR: num(p.rimR, PART_STYLE_DEFAULT.rimR, 185, 240),
      hBord: num(p.hBord, PART_STYLE_DEFAULT.hBord, 6, 26),
      tBord: num(p.tBord, PART_STYLE_DEFAULT.tBord, 3, 18),
      mudflaps: p.mudflaps && VALID_MUDFLAPS.has(p.mudflaps) ? (p.mudflaps as MudflapStyle) : 'stock',
      roofRack: typeof p.roofRack === 'boolean' ? p.roofRack : false,
      rallyFog: typeof p.rallyFog === 'boolean' ? p.rallyFog : false,
      strutBrace: typeof p.strutBrace === 'boolean' ? p.strutBrace : false,
    };
  } catch {
    return { ...PART_STYLE_DEFAULT };
  }
}

export function savePartStyles(cfg: PartStyleConfig): void {
  try {
    localStorage.setItem('izh2125-partstyles', JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function buildVehicleSignature(cfg: Partial<VehicleConfig>): string {
  const e = cfg.engine;
  return JSON.stringify({
    presetId: cfg.presetId,
    engine: e
      ? {
          bore: r3(e.bore),
          stroke: r3(e.stroke),
          chamber: r3(e.chamber),
          pistonNativeStroke: e.pistonNativeStroke == null ? null : r3(e.pistonNativeStroke),
          deckClearMm: e.deckClearMm == null ? null : r3(e.deckClearMm),
          headMillMm: r3(e.headMillMm ?? 0),
          pistonDomeCc: e.pistonDomeCc == null ? null : r3(e.pistonDomeCc),
          headId: e.headId ?? '412',
          carbId: e.carbId ?? 'daaz2140',
          camDuration: r3(e.camDuration ?? 260),
          camLift: r3(e.camLift ?? 9.5),
          camPhaseShift: r3(e.camPhaseShift ?? 0),
          induction: e.induction ?? 'carb',
          throttleMm: r3(e.throttleMm ?? 54),
          redlineOverride: e.redlineOverride == null ? null : Math.round(e.redlineOverride),
          exhaust: e.exhaust ?? 'stock',
          exhaustMm: e.exhaustMm ?? 43,
          coolingLevel: e.coolingLevel ?? 0,
          powerScale: r3(e.powerScale ?? 1),
          tuning: e.tuning,
        }
      : null,
    gearboxId: cfg.gearboxId,
    fd: r2(cfg.fd ?? 4.22),
    tireId: cfg.tireId,
    tireCustom: cfg.tireCustom
      ? {
          w: Math.round(cfg.tireCustom.widthMm),
          p: Math.round(cfg.tireCustom.profilePct),
          r: Math.round(cfg.tireCustom.rimIn),
        }
      : null,
    payload: Math.round(cfg.payload ?? 100),
    cd: r2(cfg.cd ?? 0.45),
    frontalArea: r2(cfg.frontalArea ?? 1.93),
    fuel: cfg.fuel,
    ignitionBase: r3(cfg.ignitionBase ?? 10),
    masterCyl: cfg.masterCyl,
    suspDrop: cfg.suspDrop,
  });
}
