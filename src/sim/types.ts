export type FuelId = 'ai80' | 'ai92' | 'ai93' | 'ai95' | 'ai98';
export type HeadId = '412' | '248';
export type CarbId = 'k126n' | 'daaz2140' | 'solex21073' | 'solex21041';
export type InductionId = 'carb' | 'injector' | 'itb';
export type ExhaustId = 'stock' | '421' | '41';
export type RoadSurface = 'dry' | 'wet' | 'ice' | 'gravel';
export type IgnitionKeyPos = 'off' | 'acc' | 'on' | 'start';
export type PedalFeel = 'gentle' | 'balanced' | 'sport';
export type KeyScheme = 'arrows' | 'wasd';
export type FaceliftStyle = '1973' | '1982';
export type SceneEnvMode =
  | 'road'
  | 'box'
  | 'studio'
  | 'rollers'
  | 'night'
  | 'rain'
  | 'winter'
  | 'sunset'
  | 'paper';

export interface EngineTuningFlags {
  sportCam: boolean;
  twinCarb: boolean;
  lightPistons: boolean;
  lightFlywheel: boolean;
}

export interface EngineConfig {
  bore: number;
  stroke: number;
  chamber: number;
  pistonNativeStroke: number | null;
  deckClearMm: number | null;
  headMillMm: number;
  pistonDomeCc: number | null;
  headId: HeadId;
  carbId: CarbId;
  camDuration: number;
  camLift: number;
  camPhaseShift: number;
  induction: InductionId;
  throttleMm?: number;
  exhaust: ExhaustId;
  exhaustMm: number;
  coolingLevel: number;
  redlineOverride: number | null;
  powerScale?: number;
  tuning: EngineTuningFlags;
}

export interface TireCustomSpec {
  widthMm: number;
  profilePct: number;
  rimIn: number;
}

export interface GearboxSpec {
  id: string;
  name: string;
  short: string;
  type?: 'mt' | 'at';
  gears: number[];
  reverse: number;
  defaultFd: number;
  hasLockup?: boolean;
  converterStall?: number;
  torqueRatio?: number;
  note: string;
}

export interface VehicleConfig {
  presetId: string;
  engine: EngineConfig;
  gearboxId: string;
  customGears: number[];
  customReverse: number;
  fd: number;
  tireId: string;
  tireCustom: TireCustomSpec | null;
  payload: number;
  cd: number;
  frontalArea: number;
  fuel: FuelId;
  ignitionBase: number;
  autoClutch: boolean;
  pedalFeel: PedalFeel;
  masterCyl: string;
  suspDrop: string;
  showroomId?: string;
  showroomSig?: string;
  vshT?: boolean;
  vshP?: boolean;
}

export interface EngineSpec {
  displacementL: number;
  compression: number;
  staticCompression: number;
  chamberEffectiveCc: number;
  chamberZeroDeckCc: number;
  deckClearMm: number;
  headMillMm: number;
  headMillCc: number;
  pistonDomeCc: number;
  pistonDiaMm: number;
  pistonFitsBore: boolean;
  gasketCc: number;
  strokeBore: number;
  rodRatio: number;
  pistonMassKg: number;
  redline: number;
  redlineAuto: number;
  redlineOverridden: boolean;
  peakTorqueNm: number;
  peakTorqueRpm: number;
  peakPowerHp: number;
  peakPowerKw: number;
  peakPowerRpm: number;
  pistonSpeedAtRedline: number;
  inertiaForceKn: number;
  requiredRon: number;
  character: 'over' | 'long' | 'balanced';
  headName: string;
  carbName: string;
  flowLimitRpm: number;
  exhaustLimitRpm: number;
  maxSpeedKmh?: number;
  accel0100?: number | null;
}

export interface WotPoint {
  rpm: number;
  torque: number;
  powerHp: number;
  ve: number;
}

export interface EngineModel {
  cfg: EngineConfig;
  displacement: number;
  displacementL: number;
  compression: number;
  strokeBore: number;
  pistonMass: number;
  inertia: number;
  redline: number;
  airDensity: number;
  camDuration: number;
  camLift: number;
  camPhaseShift: number;
  exhaustLimitRpm: number;
  flowLimitRpm: number;
  isStockUzam412: boolean;
  ve: (rpm: number) => number;
  fmep: (rpm: number) => number;
  grossTorque: (rpm: number, veMul?: number) => number;
  netTorque: (rpm: number, throttle: number, tempC?: number, advanceDeg?: number) => number;
  mbt: (rpm: number, mapKpa: number) => number;
  knock: (rpm: number, mapKpa: number, advanceDeg: number, tempC: number, fuelRon: number) => number;
  requiredRonAt: (mapKpa: number, tempC: number, advanceDeg: number, rpm?: number) => number;
  wotCurve: (step?: number) => WotPoint[];
  spec: () => EngineSpec;
}

export interface CompatibilityIssue {
  level: 'err' | 'warn' | 'info';
  text: string;
}

export interface LogMessage {
  id: number;
  text: string;
  kind: 'info' | 'ok' | 'warn' | 'error';
  t: number;
}

export interface SimSnapshot {
  key: IgnitionKeyPos;
  running: boolean;
  cranking: boolean;
  seized: boolean;
  rpm: number;
  speedKmh: number;
  signedSpeedMs: number;
  gear: number;
  gearLabel: string;
  throttle: number;
  loadKpa: number;
  torqueNm: number;
  powerKw: number;
  fuelLph: number;
  fuelL100: number;
  fuelUsedL: number;
  stability: number;
  vibration: number;
  knockLevel: number;
  knockActive: boolean;
  misfireRate: number;
  tempC: number;
  radT: number;
  batteryV: number;
  ampA: number;
  wearPct: number;
  limiter: boolean;
  choke: number;
  clutchTempC: number;
  cylFire: [boolean, boolean, boolean, boolean];
  cylMisfire: [boolean, boolean, boolean, boolean];
  firingAngle: number;
  accelG: number;
  accelTimer: number | null;
  distanceKm: number;
  pedalGas: number;
  pedalBrake: number;
  pedalClutch: number;
  clutchEng: number;
  wheelAngleDeg: number;
  oilKgf: number;
  oilTempC: number;
  oilLow: boolean;
  afr: number;
  lambda: number;
  tireSpin: number;
  crankGearWarning: boolean;
  adv: number;
  messages: LogMessage[];
}

export interface DynoPoint {
  rpm: number;
  bhp: number;
  whp: number;
  tqNm: number;
}

export interface DynoSheet {
  label: string;
  ts: number;
  n: number;
  kDin: number;
  redline: number;
  points: DynoPoint[];
  peakBhp: number;
  peakBhpRpm: number;
  peakWhp: number;
  peakWhpRpm: number;
  peakTqNm: number;
  peakTqRpm: number;
  lossPct: number;
  lossHp: number;
  pullTimeS: number;
  vmaxKmh: number;
  ambientC: number;
  altitudeM: number;
  coolantC: number;
  fuel: FuelId;
  knockHeavy: boolean;
}

export interface CompareSnapshot {
  id: number;
  label: string;
  color: string;
  hidden?: boolean;
  redline: number;
  vsh: WotPoint[];
  gearing: {
    gears: number[];
    fd: number;
    wheelRadius: number;
  };
  metrics: {
    dispCc: number;
    powerHp: number;
    powerRpm: number;
    torqueNm: number;
    torqueRpm: number;
    compression: number;
    requiredRon: number;
    accel0100: number | null;
    maxSpeedKmh: number;
    gearboxShort: string;
    gearsCount: number;
    fd: number;
    massKg: number;
    pistonSpeedMs: number;
    rodRatio: number;
    fuelRon: number;
    payloadKg: number;
    cd: number;
    frontalArea: number;
    tireName: string;
    tireRadius: number;
  };
  issues: CompatibilityIssue[];
  setup: Partial<VehicleConfig>;
}

export type MudflapStyle = 'stock' | 'rally' | 'none';

export interface PartStyleConfig {
  head: string;
  grille: string;
  tail: string;
  wheel: string;
  paint: string;
  rimR: number;
  hBord: number;
  tBord: number;
  mudflaps?: MudflapStyle;
  roofRack?: boolean;
  rallyFog?: boolean;
  strutBrace?: boolean;
}

export interface DashboardLightsState {
  mode: 0 | 1 | 2;
  beam: 'low' | 'high';
  wiper: boolean;
  fan: boolean;
}
