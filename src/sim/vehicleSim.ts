import {
  COOLING_OPTIONS,
  ENGINE_CONSTANTS,
  FUEL_RON,
  MASTER_CYLINDERS,
  ROAD_FRICTION,
} from './catalog';
import {
  calcAccel0100,
  calcMaxSpeedKmh,
  dragForceN,
  rpmFromSpeed,
} from './drivetrainMath';
import {
  TWO_PI,
  approach,
  carbAfr,
  chokeFastIdleRpm,
  clamp,
  createEngineModel,
  estimateMapKpa,
  k126nSecondaryOpening,
  r118AdvanceDeg,
} from './engineModel';
import type {
  EngineConfig,
  EngineModel,
  EngineSpec,
  FuelId,
  GearboxSpec,
  IgnitionKeyPos,
  LogMessage,
  PedalFeel,
  RoadSurface,
  SimSnapshot,
} from './types';

export interface SimVehicleSetup {
  engine: EngineConfig;
  gearbox: GearboxSpec;
  fd: number;
  tire: { radius: number; name: string };
  mass: number;
  cd: number;
  frontalArea: number;
  fuel: FuelId;
  ignitionBase: number;
  autoClutch: boolean;
  masterCyl: string;
  suspDrop: string;
}

const FIRING_ORDER = [0, 2, 3, 1] as const; // 1-3-4-2 cylinder indices
const JOURNAL_STORAGE_KEY = 'izh2125-journal-v1';
const MAX_JOURNAL_ENTRIES = 100;

const PEDAL_FEEL_MULT: Record<PedalFeel, number> = {
  gentle: 0.65,
  balanced: 1.0,
  sport: 1.6,
};

function smoothPedal(
  cur: number,
  target: number,
  dt: number,
  rates: [number, number],
  maxRate: number,
  feelMul: number
): number {
  const rate = (target > cur ? rates[0] : rates[1]) * feelMul;
  const next = cur + (target - cur) * Math.min(1, dt * rate);
  return approach(cur, next, maxRate * dt);
}

function oilViscosityFactor(oilTempC: number): number {
  return clamp(1.35 - (oilTempC - 20) * 0.0085, 0.35, 2.2);
}

export class VehicleSimulator {
  cfg: SimVehicleSetup;
  model: EngineModel;

  key: IgnitionKeyPos = 'off';
  running = false;
  cranking = false;
  seized = false;
  rpm = 0;
  omega = 0;
  speed = 0; // signed m/s
  prevSpeed = 0;
  gear = 0; // -1 R, 0 N, 1..N forward
  tempC = 18;
  radT = 18;
  ambientC = 18;
  altitudeM = 0;
  road: RoadSurface = 'dry';
  slopeDeg = 0;

  choke = 0;
  pedalFeel: PedalFeel = 'balanced';
  throttleTarget = 0;
  brakeTarget = 0;
  clutchPedalTarget = 0;
  throttleUser = 0;
  brakeUser = 0;
  clutchPedal = 0;
  effThrottle = 0;
  clutchEng = 1;
  clutchEngTarget = 1;
  clutchTempC = 22;
  clutchCap = 148;
  tcStallNm = 110;
  tcStallW = 2100 * (TWO_PI / 60);

  mapKpa = 101.3;
  curTorque = 0;
  peakTorqueNm = 114;
  adv = 10;
  knockLevel = 0;
  knockSmooth = 0;
  misfireRate = 0;
  misfireDip = 0;
  stability = 1;
  vibration = 0;
  wear = 0;
  limiter = false;
  overrun = false;

  fuelUsed = 0;
  fuelLphSmooth = 0;
  fuelL100Smooth = 0;
  curAfr = 14.7;
  afrSmooth = 14.7;
  manifoldFuel = 0;
  flood = 0;
  pumpPrime = 0;
  crankTime = 0;
  catchGrace = 0;
  launchFeedTimer = 0;
  idleThr = 0.14;
  idleIntegrator = 0.06;
  blipThr = 0;

  oilTempC = 18;
  oilKgf = 0;
  oilPumpPrime = 0;
  thermoValve = 0;
  elecFanOn = false;
  batteryV = 12.6;
  ampA = 0;

  shiftTimer = 0;
  shiftWait = 0;
  shiftWaitHold = false;
  atCooldown = 0;

  accelArmed = false;
  accelTimer: number | null = null;
  accelBest: number | null = null;
  accelG = 0;
  distance = 0;
  wheelAngleDeg = 0;
  tireSpinSm = 0;
  crankGearWarning = false;

  firingAngle = 0;
  lastEventIndex = 0;
  eventCounter = 0;
  cylFire: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  cylMisfire: [boolean, boolean, boolean, boolean] = [false, false, false, false];

  events = {
    misfire: 0,
    knock: 0,
    startCatch: false,
    stall: false,
    grind: false,
    keyClick: false,
  };

  t = 0;
  private prevPumpThr = 0;
  private lastPumpShotT = -10;
  private lastFloodNag = -10;
  private lastHotChokeNag = -10;
  private lastOilLowNag = -10;
  private lastOilHighNag = -10;
  private lastClutchNag = -20;
  private lastSpinNag = -10;
  private lastCrankGearNag = -10;
  private chokeHintDone = false;

  messages: LogMessage[] = [];
  private msgId = 1;
  private cachedSpec: {
    spec: EngineSpec;
    maxSpeed: number;
    accel0100: number | null;
  };

  constructor(setup: SimVehicleSetup, loadStoredJournal = true) {
    this.cfg = setup;
    this.model = createEngineModel(setup.engine, {
      altitudeM: this.altitudeM,
      ambientC: this.ambientC,
    });
    this.cachedSpec = this.computeCachedSpec();
    this.peakTorqueNm = this.cachedSpec.spec.peakTorqueNm;
    this.clutchCap = Math.max(145, this.peakTorqueNm * 1.45);
    this.tcStallNm = Math.max(85, this.peakTorqueNm * 0.92);

    if (loadStoredJournal) {
      this.loadJournal();
    }
    if (this.messages.length === 0) {
      this.log('Гараж открыт. Поверни ключ зажигания или нажми «Быстрый прогрев».', 'info');
    }
  }

  get clutchAuto(): boolean {
    return this.cfg.autoClutch || this.cfg.gearbox.type === 'at';
  }

  get spec(): EngineSpec & { maxSpeedKmh: number; accel0100: number | null } {
    return {
      ...this.cachedSpec.spec,
      maxSpeedKmh: this.cachedSpec.maxSpeed,
      accel0100: this.cachedSpec.accel0100,
    };
  }

  get currentTempC(): number {
    return this.tempC;
  }

  get accelBestTime(): number | null {
    return this.accelBest;
  }

  private computeCachedSpec() {
    const spec = this.model.spec();
    const drive = {
      mass: this.cfg.mass,
      gearboxRatios: this.cfg.gearbox.gears,
      fd: this.cfg.fd,
      wheelRadius: this.cfg.tire.radius,
      cd: this.cfg.cd,
      frontalArea: this.cfg.frontalArea,
      airDensity: this.model.airDensity,
      road: this.road,
      gearboxType: this.cfg.gearbox.type,
      torqueRatio: this.cfg.gearbox.torqueRatio,
      converterStall: this.cfg.gearbox.converterStall,
    };
    return {
      spec,
      maxSpeed: calcMaxSpeedKmh(this.model, drive),
      accel0100: calcAccel0100(this.model, drive),
    };
  }

  updateConfig(nextSetup: SimVehicleSetup): void {
    const prevPreset = this.cfg.engine.headId + this.cfg.gearbox.id;
    this.cfg = nextSetup;
    this.model = createEngineModel(nextSetup.engine, {
      altitudeM: this.altitudeM,
      ambientC: this.ambientC,
    });
    this.cachedSpec = this.computeCachedSpec();
    this.peakTorqueNm = this.cachedSpec.spec.peakTorqueNm;
    this.clutchCap = Math.max(145, this.peakTorqueNm * 1.45);
    this.tcStallNm = Math.max(85, this.peakTorqueNm * 0.92);
    if (this.gear > nextSetup.gearbox.gears.length) {
      this.gear = nextSetup.gearbox.gears.length;
    }
    if (prevPreset !== nextSetup.engine.headId + nextSetup.gearbox.id && this.rpm > this.model.redline) {
      this.rpm = this.model.redline;
      this.omega = (this.rpm * TWO_PI) / 60;
    }
  }

  setAmbient(c: number): void {
    this.ambientC = clamp(c, -35, 45);
    this.model = createEngineModel(this.cfg.engine, {
      altitudeM: this.altitudeM,
      ambientC: this.ambientC,
    });
    this.cachedSpec = this.computeCachedSpec();
  }

  setAltitude(m: number): void {
    this.altitudeM = clamp(m, 0, 4000);
    this.model = createEngineModel(this.cfg.engine, {
      altitudeM: this.altitudeM,
      ambientC: this.ambientC,
    });
    this.cachedSpec = this.computeCachedSpec();
  }

  setRoadSurface(surface: RoadSurface): void {
    this.road = surface;
    this.cachedSpec = this.computeCachedSpec();
  }

  setSlopeDeg(deg: number): void {
    this.slopeDeg = clamp(deg, -18, 18);
  }

  setChoke(val: number): void {
    this.choke = clamp(val, 0, 1);
  }

  setKey(pos: IgnitionKeyPos): void {
    if (this.key !== pos) {
      this.events.keyClick = true;
    }
    this.key = pos;
    if (pos === 'off') {
      this.cranking = false;
      this.running = false;
      this.crankGearWarning = false;
    } else if (pos === 'start') {
      this.setCranking(true);
    } else {
      this.cranking = false;
    }
  }

  setCranking(active: boolean): void {
    if (active) {
      if (this.key === 'off') this.key = 'on';
      this.cranking = !this.seized;
      if (!this.cranking && this.seized) {
        this.log('Мотор заклинило — стартер не проворачивает коленвал. Нужен капремонт!', 'error');
      }
    } else {
      this.cranking = false;
      if (this.key === 'start') this.key = 'on';
      this.crankGearWarning = false;
    }
  }

  shiftUp(): void {
    const maxGear = this.cfg.gearbox.gears.length;
    if (this.gear < maxGear) {
      if (this.tryGrind()) return;
      this.beginShift(this.gear + 1);
    }
  }

  shiftDown(): void {
    if (this.gear > -1) {
      if (this.tryGrind()) return;
      this.beginShift(this.gear - 1);
    }
  }

  setGear(target: number): void {
    const clamped = clamp(Math.round(target), -1, this.cfg.gearbox.gears.length);
    if (clamped === this.gear) return;
    if (this.tryGrind()) return;
    this.beginShift(clamped);
  }

  setNeutral(): void {
    this.gear = 0;
    this.shiftTimer = 0;
    this.shiftWait = 0;
    this.shiftWaitHold = false;
    this.blipThr = 0;
    this.crankGearWarning = false;
  }

  private tryGrind(): boolean {
    if (!this.clutchAuto && this.clutchPedal < 0.5 && Math.abs(this.omega) > 40) {
      this.events.grind = true;
      this.wear = Math.min(100, this.wear + 0.4);
      this.log('Хруст синхронизаторов! Выжми сцепление перед переключением.', 'warn');
      return true;
    }
    return false;
  }

  private beginShift(nextGear: number): void {
    const prevGear = this.gear;
    this.gear = nextGear;
    if (this.clutchAuto) {
      const isUpshift = nextGear > prevGear && prevGear > 0;
      const isStandingLaunch = Math.abs(this.speed) <= 1.2 && prevGear === 0 && nextGear !== 0;
      this.shiftTimer = isUpshift ? 0.36 : isStandingLaunch ? 0.06 : 0.22;
      this.shiftWait = 0.7;
      this.clutchEngTarget = 0;
      if (isStandingLaunch) {
        this.clutchEng = 0.04;
      }
    }
  }

  armAccelTest(): void {
    this.accelArmed = true;
    this.accelTimer = 0;
    this.log('Замер 0–100 км/ч вооружён. Трогайся и газ в пол!', 'info');
  }

  coldStart(engineTempC: number, ambientC = engineTempC): void {
    this.setCranking(false);
    this.key = 'off';
    this.running = false;
    this.cranking = false;
    this.rpm = 0;
    this.omega = 0;
    this.speed = 0;
    this.prevSpeed = 0;
    this.gear = 0;
    this.tempC = engineTempC;
    this.ambientC = ambientC;
    this.idleThr = 0.16;
    this.idleIntegrator = 0.04;
    this.knockLevel = 0;
    this.knockSmooth = 0;
    this.misfireRate = 0;
    this.limiter = false;
    this.pumpPrime = 0;
    this.overrun = false;
    this.blipThr = 0;
    this.shiftWait = 0;
    this.shiftWaitHold = false;
    this.accelArmed = false;
    this.accelTimer = null;
    this.manifoldFuel = 0;
    this.flood = 0;
    this.atCooldown = 0;
    this.clutchTempC = clamp(ambientC, -40, 40);
    this.oilTempC = ambientC;
    this.oilKgf = 0;
    this.oilPumpPrime = 0;
    this.thermoValve = engineTempC > 80 ? 1 : 0;
    this.radT = engineTempC > 80 ? engineTempC - 25 : ambientC;
    this.tireSpinSm = 0;
    this.chokeHintDone = false;
    this.log(`Охлаждение задано: ДВС ${Math.round(engineTempC)}°C, воздух ${Math.round(ambientC)}°C.`, 'info');
  }

  repair(): void {
    this.wear = 0;
    this.seized = false;
    this.tempC = Math.min(this.tempC, 85);
    this.clutchTempC = Math.min(this.clutchTempC, 60);
    this.flood = 0;
    this.manifoldFuel = 0;
    this.log('Капремонт выполнен. Двигатель и сцепление восстановлены.', 'ok');
  }

  fastWarmUp(): void {
    this.setCranking(false);
    this.running = true;
    this.cranking = false;
    this.seized = false;
    this.key = 'on';
    this.tempC = 82;
    this.radT = 78;
    this.oilTempC = 80;
    this.oilPumpPrime = 1;
    this.oilKgf = 1.4;
    this.thermoValve = 0.45;
    this.choke = 0;
    this.flood = 0;
    this.manifoldFuel = 0;
    this.pumpPrime = 0;
    this.catchGrace = 0;
    this.idleThr = 0.08;
    this.idleIntegrator = 0.06;
    this.rpm = 880;
    this.omega = (this.rpm * TWO_PI) / 60;
    this.batteryV = 14.1;
    this.misfireRate = 0;
    this.knockLevel = 0;
    this.knockSmooth = 0;
    this.limiter = false;
    this.log('Мотор прогрет до рабочей температуры 82 °C и работает на ХХ.', 'ok');
  }

  clearJournal(): void {
    this.messages = [];
    this.saveJournal();
  }

  log(text: string, kind: LogMessage['kind'] = 'info'): void {
    this.messages.unshift({
      id: this.msgId++,
      text,
      kind,
      t: this.t,
    });
    if (this.messages.length > MAX_JOURNAL_ENTRIES) {
      this.messages.length = MAX_JOURNAL_ENTRIES;
    }
    this.saveJournal();
  }

  private loadJournal(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(JOURNAL_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.messages = parsed
          .filter(
            (m): m is LogMessage =>
              Boolean(m && typeof m === 'object' && typeof m.text === 'string' && typeof m.kind === 'string')
          )
          .slice(0, MAX_JOURNAL_ENTRIES);
        this.msgId = this.messages.reduce((mx, m) => Math.max(mx, m.id + 1), 1);
      }
    } catch {
      // ignore invalid storage
    }
  }

  private saveJournal(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(this.messages));
    } catch {
      // ignore storage errors
    }
  }

  newFrame(): void {
    this.cylFire = [false, false, false, false];
    this.cylMisfire = [false, false, false, false];
    this.events.misfire = 0;
    this.events.knock = 0;
    this.events.startCatch = false;
    this.events.stall = false;
    this.events.grind = false;
    this.events.keyClick = false;
  }

  step(dt: number): void {
    this.t += dt;
    const feelMul = PEDAL_FEEL_MULT[this.pedalFeel] ?? 1;
    this.throttleUser = smoothPedal(this.throttleUser, this.throttleTarget, dt, [6.5, 2.4], 9, feelMul);
    this.brakeUser = smoothPedal(this.brakeUser, this.brakeTarget, dt, [5.5, 2.6], 8, feelMul);
    const clutchMax = this.clutchAuto ? 4.5 : 1.55;
    this.clutchPedal = smoothPedal(this.clutchPedal, this.clutchPedalTarget, dt, [8.5, 7], clutchMax, feelMul);

    // Accelerator pump priming shot before starting
    if (!this.running && this.throttleUser > 0.55 && this.prevPumpThr <= 0.55 && this.t - this.lastPumpShotT > 0.3) {
      this.lastPumpShotT = this.t;
      this.manifoldFuel = Math.min(0.9, this.manifoldFuel + 0.16);
      if (this.manifoldFuel >= 0.62) {
        this.log('Перелил ускорительным насосом — продуй цилиндры (газ в пол при прокрутке).', 'warn');
      } else if (this.manifoldFuel < 0.32) {
        this.log('Качнул ускорительным насосом — бензин во впуске.', 'info');
      }
    }
    this.prevPumpThr = this.throttleUser;

    this.stepIgnition(dt);
    this.stepStability(dt);
    this.stepFuelAir(dt);
    this.stepAutoTransmission(dt);
    this.stepDynamics(dt);
    this.stepThermal(dt);
    this.stepOil(dt);
    this.stepBattery();
    this.stepFiring(dt);
    this.stepTimers(dt);
  }

  private crankingInGearEngaged(): boolean {
    return this.gear !== 0 && !this.clutchAuto && this.clutchPedal < 0.5;
  }

  private stepIgnition(dt: number): void {
    if (this.pumpPrime > 0) this.pumpPrime -= dt;
    if (this.seized) {
      this.running = false;
      this.cranking = false;
      return;
    }

    if (this.cranking) {
      this.crankTime += dt;
      const voltageDrop = 10.6 - clamp(this.crankTime * 0.04, 0, 1.4);
      this.batteryV = Math.max(8.5, voltageDrop);
      const coldDrag = this.tempC < 0 ? clamp(0.65 + (this.tempC + 35) / 100, 0.5, 1) : 1;

      if (this.crankingInGearEngaged()) {
        // Fix: Starter coupled to wheels in gear bogs down realistically & lurches car
        this.crankGearWarning = true;
        if (this.t - this.lastCrankGearNag > 4) {
          this.lastCrankGearNag = this.t;
          this.log('Стартер крутит на передаче! Выжми сцепление или поставь нейтраль.', 'warn');
        }
        const gearDragFactor = 0.28 * coldDrag;
        const targetCrankRpm = 75 * gearDragFactor * clamp(this.batteryV / 11, 0.7, 1);
        this.rpm += (targetCrankRpm - this.rpm) * Math.min(1, dt * 4);
        this.omega = (this.rpm * TWO_PI) / 60;
        if (this.key !== 'start' && !this.cranking) this.cranking = false;
        return;
      }

      this.crankGearWarning = false;
      const targetCrankRpm =
        (this.running ? 290 : 215 + 30 * (1 - clamp(this.choke, 0, 1) * 0.2)) *
        coldDrag *
        clamp(this.batteryV / 11, 0.75, 1);

      if (!this.running) {
        this.rpm += (targetCrankRpm - this.rpm) * Math.min(1, dt * 4.5);
        this.omega = (this.rpm * TWO_PI) / 60;
        this.fuelUsed += 0.00052 * dt;

        const viability = this.viabilityFactor();
        const tempFactor = clamp((this.tempC - 5) / 35, 0.1, 1);
        const subzeroPenalty = this.tempC < -10 ? 0.75 : 1;
        const crankBoost = 1 + Math.min(1, this.crankTime * 0.07);
        const chokeRich = this.choke * (1 - this.throttleUser * 0.85);
        const coldNeed = clamp((5 - this.tempC) / 30, 0, 1);
        const richSupp = clamp(chokeRich * 1.6 + this.manifoldFuel, 0, 1);
        const mixtureQuality = clamp(1 - coldNeed * (1 - richSupp) * 0.98, 0.02, 1);
        const floodPenalty = 1 - 0.9 * clamp(this.flood, 0, 1);
        const catchProb =
          2.3 * viability * tempFactor * subzeroPenalty * crankBoost * mixtureQuality * floodPenalty * (this.stability > 0.25 ? 1 : 0.35);

        if (this.pumpPrime <= 0 && Math.random() < catchProb * dt) {
          this.running = true;
          this.crankTime = 0;
          this.rpm = 950 + Math.random() * 220;
          this.omega = (this.rpm * TWO_PI) / 60;
          this.events.startCatch = true;
          const coldBias = clamp((45 - this.tempC) / 65, 0, 1);
          this.catchGrace = 1.4;
          this.idleThr = 0.16 + coldBias * 0.05;
          this.idleIntegrator = 0.08 + coldBias * 0.05;
          if (this.choke > 0.35 && !this.chokeHintDone) {
            this.chokeHintDone = true;
            this.log('Схватил на подсосе — по мере прогрева плавно убирай, иначе зальёт.', 'info');
          }
          if (this.stability < 0.35) {
            this.log('Мотор схватывает с трудом — неровный ХХ.', 'warn');
          } else {
            this.log('Двигатель запущен!', 'ok');
          }
        }
      }
      return;
    }

    this.crankGearWarning = false;

    if (this.running) {
      if (this.key === 'off') {
        this.running = false;
        this.log('Зажигание выключено. Двигатель остановлен.', 'info');
        return;
      }
      const stallRpm = this.catchGrace > 0 ? 370 : 430;
      if (this.rpm < stallRpm) {
        this.running = false;
        this.events.stall = true;
        this.log('Двигатель заглох.', 'error');
      }
      if (this.wear >= 100) {
        this.seized = true;
        this.running = false;
        this.log('Клин! Двигатель заклинило. Нужен капремонт.', 'error');
      }
      if (this.tempC > 118) {
        this.running = false;
        this.events.stall = true;
        this.wear = Math.min(100, this.wear + 25);
        this.log('Перегрев > 118 °C! Пробой прокладки ГБЦ — двигатель заглох.', 'error');
      }
      if (this.flood > 0.92 && this.tempC > 40) {
        this.running = false;
        this.events.stall = true;
        this.log('Заглох от перелива на горячем — продуй цилиндры (газ в пол при прокрутке).', 'error');
      }
    } else {
      const dragRpm = Math.max(0, this.inGearDragRpm());
      this.rpm = approach(this.rpm, dragRpm, dt * 900);
      this.omega = (this.rpm * TWO_PI) / 60;
      if (
        this.key === 'on' &&
        !this.seized &&
        dragRpm > 420 &&
        Math.random() < dt * 0.85
      ) {
        this.running = true;
        this.events.startCatch = true;
        this.idleThr = 0.16;
        this.idleIntegrator = 0.08;
        this.catchGrace = 1.2;
        this.log('Поймал с толкача!', 'ok');
      }
    }
  }

  private inGearDragRpm(): number {
    if (this.gear !== 0 && Math.abs(this.speed) > 0.2 && (this.clutchAuto || this.clutchPedal < 0.7)) {
      const ratio =
        this.gear < 0 ? this.cfg.gearbox.reverse : (this.cfg.gearbox.gears[this.gear - 1] ?? 0);
      if (ratio <= 0) return 0;
      return rpmFromSpeed(Math.abs(this.speed) * 3.6, ratio, this.cfg.fd, this.cfg.tire.radius);
    }
    return 0;
  }

  private viabilityFactor(): number {
    const sb = this.model.strokeBore;
    let q = 1;
    if (sb > 1.22) q -= (sb - 1.22) * 3.5;
    if (sb < 0.72) q -= (0.72 - sb) * 3.5;
    if (this.model.pistonMass > 0.52) q -= (this.model.pistonMass - 0.52) * 3;
    if (this.model.compression > 12.8) q -= 0.5;
    return clamp(q, 0, 1);
  }

  private stepStability(dt: number): void {
    const sb = this.model.strokeBore;
    let s = 1;
    s -= Math.max(0, sb - 1.08) * 2.2;
    s -= Math.max(0, 0.92 - sb) * 1.4;
    s -= Math.max(0, this.model.pistonMass - 0.44) * 1.6;
    s -= Math.max(0, (this.model.camDuration - 260) / 55) * 0.31;
    if (this.cfg.engine.tuning.lightFlywheel) s -= 0.07;
    s -= (this.wear / 100) * 0.45;
    s -= Math.max(0, this.knockLevel - 0.3) * 0.4;
    if (this.tempC < 45) s -= (45 - this.tempC) * 0.004;
    s -= this.flood * 0.5;
    if (!this.running) s = Math.max(s, 0.3);
    this.stability = clamp(s, 0.03, 1);

    const catchDim = this.catchGrace > 0 ? 0.3 : 1;
    const targetMisfire = this.running
      ? (Math.pow(1 - this.stability, 1.6) * 4.2 + this.flood * 9) * catchDim
      : 0;
    this.misfireRate += (targetMisfire - this.misfireRate) * Math.min(1, dt * 4);

    const revRatio = this.rpm / Math.max(this.model.redline, 1);
    const revVib =
      Math.pow(revRatio, 2.2) *
      (0.22 + Math.max(0, sb - 0.95) * 1.3 + Math.max(0, this.model.pistonMass - 0.42) * 2);
    const idleVib = this.running && this.rpm < 1300 ? (1 - this.stability) * 0.55 : 0;
    const targetVib = clamp(revVib + idleVib + this.misfireRate * 0.06, 0, 1.2);
    this.vibration += (targetVib - this.vibration) * Math.min(1, dt * 6);
  }

  private stepFuelAir(dt: number): void {
    const chokeIdleAdd =
      this.choke > 0.02
        ? Math.max(0, chokeFastIdleRpm(this.choke, this.tempC) - 1050)
        : 0;
    const targetIdle = clamp(
      880 +
        (this.tempC < 60 ? (60 - this.tempC) * 4 : 0) +
        Math.max(0, (this.model.camDuration - 260) / 55) * 240 +
        (this.wear > 75 ? 70 : 0) +
        chokeIdleAdd,
      700,
      2250
    );

    const isShiftCut =
      this.clutchAuto && (this.shiftTimer > 0 || this.shiftWaitHold) && Math.abs(this.speed) > 1.2;
    const activeUserThr = isShiftCut ? 0 : this.throttleUser;

    if (
      this.running &&
      activeUserThr < 0.04 &&
      this.blipThr < 0.04 &&
      this.launchFeedTimer <= 0 &&
      this.rpm > 1150
    ) {
      this.overrun = true;
    } else if (
      !this.running ||
      activeUserThr >= 0.04 ||
      this.blipThr >= 0.04 ||
      this.launchFeedTimer > 0 ||
      (this.overrun && this.rpm < 1100)
    ) {
      if (this.overrun) {
        this.idleIntegrator = Math.max(this.idleIntegrator, 0.09);
      }
      this.overrun = false;
    }

    if (this.running && activeUserThr < 0.05) {
      const err = targetIdle - this.rpm;
      const rolling = this.gear !== 0 && Math.abs(this.speed) > 2 && this.clutchEng > 0.5;
      if (rolling && !this.overrun) {
        this.idleIntegrator = Math.max(this.idleIntegrator - 0.35 * dt, -0.06);
      } else {
        this.idleIntegrator = clamp(this.idleIntegrator + err * dt * 0.0009, -0.06, 0.26);
      }
      const pTerm = err > 0 ? clamp(err * 6e-4, -0.03, 0.2) : clamp(err * 0.00025, -0.03, 0.12);
      const minIdle = 0.05 + clamp((60 - this.tempC) / 60, 0, 1) * 0.09;
      this.idleThr =
        isShiftCut
          ? 0
          : rolling && !this.overrun
            ? clamp(0.05 + this.idleIntegrator + pTerm, 0, 0.07)
            : clamp(0.05 + this.idleIntegrator + pTerm, this.overrun ? 0 : minIdle, 0.34);
    } else if (activeUserThr >= 0.05) {
      this.idleIntegrator *= Math.max(0, 1 - dt * 2);
    }

    if (this.catchGrace > 0) this.catchGrace -= dt;
    if (this.launchFeedTimer > 0) this.launchFeedTimer -= dt;

    let antiStallThr = 0;
    if (
      !this.clutchAuto &&
      this.running &&
      this.gear > 0 &&
      Math.abs(this.speed) < 4 &&
      this.throttleUser < 0.1 &&
      this.launchFeedTimer > 0
    ) {
      antiStallThr = clamp((1250 - this.rpm) / 1700, 0, 1) * 0.3 * clamp(this.launchFeedTimer / 0.4, 0, 1);
    }

    // Account for K-126N progressive mechanical secondary venturi response
    let shapedUserThr = activeUserThr;
    if (this.cfg.engine.induction === 'carb' && this.cfg.engine.carbId === 'k126n') {
      const sec = k126nSecondaryOpening(activeUserThr);
      shapedUserThr = Math.min(activeUserThr, 0.65) * 0.9 + sec * 0.42;
    }

    let thr = isShiftCut
      ? Math.max(this.blipThr, 0)
      : Math.max(shapedUserThr, this.running ? this.idleThr : 0, this.blipThr, antiStallThr);
    if (this.running && !isShiftCut) {
      thr = clamp(thr + (Math.random() - 0.5) * 0.045 * (1 - this.stability), 0, 1);
    }
    if (!this.running && !this.cranking) thr = 0;
    this.effThrottle = thr;

    const targetMap = this.running || this.cranking ? estimateMapKpa(thr, this.rpm) : 101.3;
    this.mapKpa += (targetMap - this.mapKpa) * Math.min(1, dt * 22);

    const isInj = this.cfg.engine.induction !== 'carb';
    if (this.running && this.overrun) {
      this.fuelLphSmooth += (0 - this.fuelLphSmooth) * Math.min(1, dt * 6);
    } else if (this.running) {
      const rhoRatio = (this.mapKpa / 101.325) * this.model.airDensity;
      const airMassFlowKgS = this.model.ve(this.rpm) * this.model.displacement * (this.rpm / 120) * rhoRatio;
      const baseAfr = carbAfr(thr, this.rpm, isInj);
      const richFactor = 1 - this.choke * 0.24 - clamp(this.manifoldFuel, 0, 0.6) * 0.08;
      this.curAfr = baseAfr * richFactor;
      const misfireRich = this.misfireRate / Math.max(this.rpm / 30, 1);
      let fuelKgS = (airMassFlowKgS / this.curAfr) * (1 + Math.min(1.2, misfireRich * 1.5));
      if (this.limiter) fuelKgS *= 0.12;
      const lph = (fuelKgS * 3600) / ENGINE_CONSTANTS.fuelDensityKgL;
      this.fuelUsed += (fuelKgS / ENGINE_CONSTANTS.fuelDensityKgL) * dt;
      this.fuelLphSmooth += (lph - this.fuelLphSmooth) * Math.min(1, dt * 5);
    } else if (this.cranking) {
      this.fuelLphSmooth += (1.9 - this.fuelLphSmooth) * Math.min(1, dt * 5);
      this.curAfr = 14.6 * (1 - this.choke * 0.24 - clamp(this.manifoldFuel, 0, 0.6) * 0.08);
    } else {
      this.fuelLphSmooth += (0 - this.fuelLphSmooth) * Math.min(1, dt * 5);
      this.curAfr = 14.7;
    }

    const speedKmh = Math.abs(this.speed) * 3.6;
    if (speedKmh > 4 && this.running) {
      const l100 = (this.fuelLphSmooth / speedKmh) * 100;
      this.fuelL100Smooth += (l100 - this.fuelL100Smooth) * Math.min(1, dt * 2);
    } else {
      this.fuelL100Smooth += (0 - this.fuelL100Smooth) * Math.min(1, dt * 1.5);
    }

    const evapRate = this.tempC < 0 ? 0.05 : 0.11;
    this.manifoldFuel = Math.max(0, this.manifoldFuel - evapRate * dt);

    if (this.cranking && this.throttleUser > 0.85) {
      // Clear flood mode (full pedal while cranking)
      this.manifoldFuel = Math.max(0, this.manifoldFuel - 0.55 * dt);
      this.flood = Math.max(0, this.flood - 0.5 * dt);
    } else if (!this.running) {
      if (this.cranking) {
        this.flood = clamp(
          this.flood + dt * (0.012 + this.choke * 0.045 + Math.max(0, this.manifoldFuel - 0.5) * 0.18),
          0,
          1
        );
        if (this.flood > 0.75 && this.t - this.lastFloodNag > 6) {
          this.lastFloodNag = this.t;
          this.log('Заливает свечи! Нажми газ в пол при прокрутке для продувки.', 'warn');
        }
      } else {
        this.flood = Math.max(0, this.flood - 0.04 * dt);
      }
    } else {
      const hotChoke = this.choke > 0.25 && this.tempC > 70 ? (this.choke - 0.25) * ((this.tempC - 70) / 40) : 0;
      if (hotChoke > 0 && this.t - this.lastHotChokeNag > 8) {
        this.lastHotChokeNag = this.t;
        this.log('Подсос на горячем — перелив! Убери рычаг.', 'warn');
      }
      this.flood = clamp(
        this.flood + (hotChoke - (0.12 + (this.rpm / 6000) * 0.22 + thr * 0.25)) * dt,
        0,
        1
      );
    }
  }

  private stepAutoTransmission(dt: number): void {
    if (this.cfg.gearbox.type !== 'at') return;
    if (this.atCooldown > 0) this.atCooldown = Math.max(0, this.atCooldown - dt);
    if (!this.running) return;
    const gearbox = this.cfg.gearbox;
    if (this.gear === 0) {
      if (this.shiftTimer <= 0 && (this.throttleUser > 0.12 || Math.abs(this.speed) > 0.4)) {
        this.beginShift(1);
      }
      return;
    }
    if (this.gear < 0 || this.shiftTimer > 0 || this.atCooldown > 0) return;
    const currentRatio = gearbox.gears[this.gear - 1] ?? 0;
    if (currentRatio <= 0) return;

    const redline = this.model.redline;
    const wheelRadius = this.cfg.tire.radius;
    const speedKmh = Math.abs(this.speed) * 3.6;
    if (speedKmh < 3) return;

    const throttleDemand = clamp(Math.max(this.throttleUser, this.blipThr), 0, 1);
    const actualEngineRpm = Number.isFinite(this.rpm) ? this.rpm : 0;
    const roadMatchedRpm = rpmFromSpeed(speedKmh, currentRatio, this.cfg.fd, wheelRadius);

    if (this.gear < gearbox.gears.length) {
      const nextRatio = gearbox.gears[this.gear];
      const projectedRpm = (actualEngineRpm * nextRatio) / currentRatio;
      const upshiftRpm = Math.min(redline * 0.88, 2150 + 3550 * throttleDemand);
      const plateauRpm = 1850 + 700 * throttleDemand;
      const converterLocked = Math.abs(actualEngineRpm - roadMatchedRpm) < 300;
      const projectedRoadRpm = (roadMatchedRpm * nextRatio) / currentRatio;
      const dsFloor = 1300 + 850 * throttleDemand;
      const upNow =
        actualEngineRpm >= upshiftRpm ||
        (converterLocked && roadMatchedRpm >= plateauRpm && projectedRoadRpm >= dsFloor);

      if (upNow && projectedRpm >= 1200 + 500 * throttleDemand && projectedRpm < redline * 0.96) {
        this.beginShift(this.gear + 1);
        this.atCooldown = 0.45;
        this.log(`АКПП: ${this.gear}-я передача`, 'info');
        return;
      }
    }

    const lowLoadDownshift = roadMatchedRpm < 1150 + 850 * throttleDemand;
    const kickdown = throttleDemand > 0.92 && roadMatchedRpm < redline * 0.55 && actualEngineRpm < redline * 0.45;
    if (this.gear > 1 && (lowLoadDownshift || kickdown)) {
      const lowerRatio = gearbox.gears[this.gear - 2];
      const ratioStep = lowerRatio / currentRatio;
      const projectedRoadRpm = roadMatchedRpm * ratioStep;
      const projectedEngineRpm = actualEngineRpm * ratioStep;
      const safeDownshiftRpm = Math.max(projectedRoadRpm, projectedEngineRpm);
      if (safeDownshiftRpm <= redline * 0.88 && projectedRoadRpm > roadMatchedRpm * 1.12) {
        this.beginShift(this.gear - 1);
        this.atCooldown = 0.45;
        this.log(`АКПП: ${this.gear}-я передача${kickdown ? ' (кикдаун)' : ''}`, 'info');
      }
    }
  }

  private stepAutoClutch(): void {
    if (this.shiftTimer > 0) return;
    if (this.cfg.gearbox.type === 'at') {
      this.clutchEngTarget = this.gear === 0 ? 0 : 1;
      this.blipThr = 0;
      this.shiftWaitHold = false;
      return;
    }

    const ratio = this.gear < 0 ? this.cfg.gearbox.reverse : (this.cfg.gearbox.gears[this.gear - 1] ?? 0);
    if (!(this.gear !== 0 && ratio > 0)) {
      this.clutchEngTarget = 0;
      this.blipThr = 0;
      return;
    }

    const wheelRadius = this.cfg.tire.radius;
    const roadWheelSpeedSigned = this.gear < 0 ? -this.speed : this.speed;
    const reqOmega = (Math.max(0, roadWheelSpeedSigned) * ratio * this.cfg.fd) / wheelRadius;
    const slip = this.omega - reqOmega;

    if (!this.running) {
      this.clutchEngTarget = 0;
      this.blipThr = 0;
      return;
    }

    if (this.shiftWait > 0 && Math.abs(this.speed) > 1.2 && slip < -40) {
      this.clutchEngTarget = 0;
      this.shiftWaitHold = true;
      this.blipThr = clamp(0.22 + 0.5 * Math.min(1, -slip / 300), 0.22, 0.72);
      return;
    }
    this.shiftWaitHold = false;
    this.blipThr = 0;

    const totalDrive = ratio * this.cfg.fd * ENGINE_CONSTANTS.drivetrainEff;
    const slopeAssist =
      (this.cfg.mass *
        (9.81 * Math.sin((this.slopeDeg * Math.PI) / 180) + (this.speed > 0.05 ? ENGINE_CONSTANTS.crr * 9.81 : 0)) *
        wheelRadius) /
      Math.max(totalDrive, 1e-6);
    const roadRpm = (reqOmega * 60) / TWO_PI;
    const roadCanHold =
      this.model.netTorque(Math.max(roadRpm, 750), 0.96, 85, this.model.mbt(Math.max(roadRpm, 750), 95)) >=
        slopeAssist * 1.02 && roadRpm > 820;

    // Standing / low-speed launch regulation ONLY below ~18 km/h (5.0 m/s); crisp full lockup above!
    if (
      Math.abs(this.speed) < 5.0 &&
      slip > 18 &&
      !roadCanHold &&
      (this.throttleUser > 0.08 || this.launchFeedTimer > 0)
    ) {
      const targetLaunchRpm = 1400 + this.throttleUser * 950;
      const biteFrac = clamp((this.rpm - 1150) / Math.max(450, targetLaunchRpm - 950), 0.14, 0.88);
      const speedRamp = clamp(Math.abs(this.speed) / 4.8, 0, 0.65);
      const cap = Math.min(
        this.clutchCap * Math.max(biteFrac, speedRamp),
        Math.max(slopeAssist * 1.35, this.peakTorqueNm * 0.96)
      );
      this.clutchEngTarget = clamp(cap / this.clutchCap, 0.08, 0.95);
      this.blipThr =
        slopeAssist > 0.45 * this.peakTorqueNm && this.rpm < 2800
          ? clamp(0.3 + (2800 - this.rpm) / 2000, 0.3, 0.85)
          : 0;
    } else if (
      this.running &&
      this.rpm < 880 &&
      this.throttleUser < 0.05 &&
      this.blipThr < 0.05 &&
      this.launchFeedTimer <= 0 &&
      Math.abs(this.speed) < 4.5
    ) {
      this.clutchEngTarget = 0.02;
    } else if (this.running && this.rpm < 720 && Math.abs(this.speed) < 3) {
      this.clutchEngTarget = 0.02;
    } else {
      this.clutchEngTarget = 1;
    }
  }

  private crankDrag(rpm: number): number {
    return (this.model.fmep(Math.max(rpm, 200)) * 0.6 * 1e5 * this.model.displacement) / (4 * Math.PI) + 1.2;
  }

  private stepDynamics(dt: number): void {
    const mass = this.cfg.mass;
    const wheelRadius = this.cfg.tire.radius;
    const advDeg = r118AdvanceDeg(this.rpm, this.mapKpa, this.cfg.ignitionBase);
    this.adv = advDeg;

    if (this.running) {
      this.knockLevel = this.model.knock(this.rpm, this.mapKpa, advDeg, this.tempC, FUEL_RON[this.cfg.fuel]);
    } else {
      this.knockLevel = 0;
    }
    this.knockSmooth += (this.knockLevel - this.knockSmooth) * Math.min(1, dt * 8);
    if (this.knockLevel > 0.3 && Math.random() < this.knockLevel * dt * 14) {
      this.events.knock += 1;
    }
    if (this.knockLevel > 0.55) {
      this.wear = Math.min(100, this.wear + (this.knockLevel - 0.55) * dt * 4);
    }

    // Rev limiter cut
    const redline = this.model.redline;
    if (this.running && this.rpm >= redline) {
      this.limiter = true;
    } else if (!this.running || this.rpm < redline - 140) {
      this.limiter = false;
    }

    // Engine torque
    let engTq = 0;
    if (this.running) {
      engTq = this.model.netTorque(this.rpm, this.effThrottle, this.tempC, advDeg);
      if (this.limiter) {
        engTq = Math.min(engTq, -8) - (this.rpm - redline) * 0.08;
      }
      if (this.misfireDip > 0.05) {
        engTq *= 1 - this.misfireDip * 0.38;
      }
      if (this.wear > 20) {
        engTq *= 1 - (this.wear - 20) * 0.0025;
      }
    }
    this.curTorque = engTq;

    // Auto-clutch timing (fast release, decisive engagement)
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.shiftWait > 0) this.shiftWait = Math.max(0, this.shiftWait - dt);
    if (this.clutchAuto) {
      this.stepAutoClutch();
      const clutchRate = this.clutchEngTarget < this.clutchEng ? 24 : 16;
      this.clutchEng += (this.clutchEngTarget - this.clutchEng) * Math.min(1, dt * clutchRate);
    } else {
      this.clutchEng = 1 - this.clutchPedal;
    }

    const gearRatio =
      this.gear < 0 ? this.cfg.gearbox.reverse : (this.cfg.gearbox.gears[this.gear - 1] ?? 0);
    const inGear = this.gear !== 0 && gearRatio > 0;
    const isAt = this.cfg.gearbox.type === 'at';
    const coupled = inGear && (isAt ? this.clutchEng > 0.2 : this.clutchEng > 0.03);

    // Slipping torque calculation (pure kinetic plate friction up to clutchTmax, no runaway omega multiplier)
    const wheelOmegaSigned = (this.speed * gearRatio * this.cfg.fd) / wheelRadius;
    const reqEngOmega = this.gear < 0 ? -wheelOmegaSigned : wheelOmegaSigned;
    const slipOmega = this.omega - reqEngOmega;

    const fade = 1 - clamp((this.clutchTempC - 250) / 160, 0, 0.5);
    const clutchTmax = isAt
      ? this.clutchCap * this.clutchEng
      : Math.max(0, (1 - clamp(this.clutchPedal, 0, 1)) * this.clutchCap * (this.clutchAuto ? this.clutchEng : 1) * fade);

    const slipTq = clutchTmax * clamp(slipOmega / 6, -1, 1);
    const heatWatts = Math.abs(slipTq * slipOmega);
    const clutchCanLock = Math.abs(slipOmega) < 2.2 && Math.abs(engTq) <= clutchTmax && clutchTmax > 0.1;

    const coolingW = (0.0032 + Math.abs(this.speed) * 0.00028) * (this.clutchTempC - Math.max(this.ambientC, 15));
    this.clutchTempC = Math.max(this.clutchTempC - coolingW * dt, this.ambientC - 5);
    if (!isAt) {
      this.clutchTempC += (heatWatts / 3200) * dt;
    }
    if (this.clutchTempC > 255 && this.t - this.lastClutchNag > 15) {
      this.lastClutchNag = this.t;
      this.log(`Пахнет горелым сцеплением! Диск ${Math.round(this.clutchTempC)}°C — дай остыть.`, 'warn');
    }
    if (this.clutchTempC > 290) {
      this.wear = Math.min(100, this.wear + dt * 0.12);
    }

    // Forces on chassis
    const slopeForce = mass * 9.81 * Math.sin((this.slopeDeg * Math.PI) / 180);
    const mc = MASTER_CYLINDERS.find((m) => m.id === this.cfg.masterCyl) ?? MASTER_CYLINDERS[2];
    const roadMu = ROAD_FRICTION[this.road] ?? ROAD_FRICTION.dry;
    const brakeForce = Math.min(
      this.brakeUser * 0.58 * mc.brakeMul * mass * 9.81,
      roadMu * mass * 9.81
    );
    const aeroRolling = dragForceN(Math.abs(this.speed) * 3.6, mass, {
      cd: this.cfg.cd,
      frontalArea: this.cfg.frontalArea,
      airDensity: this.model.airDensity,
    });
    const totalResist = aeroRolling + brakeForce;

    const atLockup =
      isAt &&
      coupled &&
      this.omega > 30 &&
      reqEngOmega <= this.omega &&
      reqEngOmega >= 0.97 * this.omega;

    const locked =
      coupled &&
      clutchCanLock &&
      this.shiftTimer <= 0 &&
      (isAt
        ? (this.gear === this.cfg.gearbox.gears.length || atLockup) &&
          Math.abs(slipOmega) < 25 &&
          Math.abs(slipOmega) < 0.04 * Math.max(this.omega, 30) + 1
        : Math.abs(slipOmega) < 2);

    const vSign = this.speed > 0.02 ? 1 : this.speed < -0.02 ? -1 : 0;
    const payload = Math.max(0, mass - ENGINE_CONSTANTS.curbMassKg);
    const rearStaticShare = clamp((0.45 * ENGINE_CONSTANTS.curbMassKg + 0.85 * payload) / mass, 0.35, 0.62);
    const dynWeight = Math.max(0.3 * mass, mass * rearStaticShare + mass * Math.max(0, this.accelG) * 0.23);
    const maxTireForce = roadMu * dynWeight * 9.81;
    const slipTireForce = maxTireForce * 0.9;

    const driveRatio = gearRatio * this.cfg.fd * ENGINE_CONSTANTS.drivetrainEff;
    const rawWheelForce = coupled && engTq > 0 ? (engTq * driveRatio) / wheelRadius : 0;
    const wheelSpinning = coupled && rawWheelForce > maxTireForce;
    let spinRatio = 0;

    // Account for rotational inertia of 4 wheels/tires/drums/axles/propshaft (~42 kg effective)
    const effLinMass = mass + 42;

    if (!coupled) {
      if (!this.cranking) {
        const drag = this.running ? 0 : this.crankDrag(this.rpm);
        const shiftBrake = this.clutchAuto && this.shiftTimer > 0 && engTq < 0 ? 2.8 : 1;
        this.omega = Math.max(0, this.omega + (((engTq * shiftBrake) - drag) / this.model.inertia) * dt);
      }
      if (vSign !== 0) {
        const nextV = this.speed + ((-vSign * totalResist - slopeForce) / effLinMass) * dt;
        this.speed = vSign * nextV < 0 ? 0 : nextV;
      } else if (this.brakeUser < 0.02) {
        const netStatic = -slopeForce;
        const staticHold = ENGINE_CONSTANTS.crr * mass * 9.81 * 0.55;
        if (Math.abs(netStatic) > staticHold) {
          this.speed += ((netStatic - Math.sign(netStatic) * staticHold) / effLinMass) * dt;
        }
      }
      if (Math.abs(this.speed) < 0.03 && this.brakeUser > 0.02) {
        this.speed = 0;
      }
    } else if (locked && !wheelSpinning) {
      const refInertia =
        this.model.inertia +
        (effLinMass * wheelRadius * wheelRadius) /
          (gearRatio * gearRatio * this.cfg.fd * this.cfg.fd * ENGINE_CONSTANTS.drivetrainEff);
      const gearSign = this.gear > 0 ? 1 : -1;
      // Signed road resistance projected cleanly onto engine shaft
      const signedRoadResistance = gearSign * (vSign !== 0 ? vSign * totalResist : 0) + gearSign * slopeForce;
      const loadTq = (signedRoadResistance * wheelRadius) / driveRatio;
      const drag = this.running ? 0 : this.crankDrag(this.rpm);
      this.omega = Math.max(0, this.omega + ((engTq - loadTq - drag) / refInertia) * dt);
      this.speed = ((this.omega * wheelRadius) / (gearRatio * this.cfg.fd)) * gearSign;
      if (this.brakeUser > 0.3 && Math.abs(this.speed) < 0.08) {
        this.speed = 0;
      }
    } else if (locked && wheelSpinning) {
      const drag = this.running ? 0 : this.crankDrag(this.rpm);
      const capLoadTq = (slipTireForce * wheelRadius) / driveRatio;
      this.omega = Math.max(0, this.omega + ((engTq - capLoadTq - drag) / this.model.inertia) * dt);
      const dir = this.gear > 0 ? 1 : -1;
      this.speed += ((dir * slipTireForce - vSign * totalResist - slopeForce) / effLinMass) * dt;
      if (this.gear > 0 && this.speed < 0) this.speed = 0;
      if (this.gear < 0 && this.speed > 0) this.speed = 0;
      spinRatio = clamp((rawWheelForce - maxTireForce) / Math.max(maxTireForce, 1), 0, 1);
    } else if (isAt) {
      const wEng = this.omega;
      const wTurb = reqEngOmega;
      const tqMult = Math.max(1, this.cfg.gearbox.torqueRatio ?? 1.85);
      const speedRatio = wEng > 30 ? clamp(wTurb / wEng, 0, 0.995) : 0;
      const drag = this.running ? 0 : this.crankDrag(this.rpm);
      const dir = this.gear > 0 ? 1 : -1;

      let pumpTq: number;
      let turbTq: number;
      if (wTurb <= wEng) {
        const capFactor = 1 - 0.82 * Math.pow(speedRatio, 2.5);
        pumpTq =
          wEng > 25
            ? Math.min(3.2 * this.tcStallNm, this.tcStallNm * Math.pow(wEng / this.tcStallW, 2) * capFactor)
            : 0;
        if (this.throttleUser <= 0.05 && this.blipThr <= 0.05) {
          pumpTq = Math.min(pumpTq, Math.max(engTq, 0));
        }
        turbTq = (1 + (tqMult - 1) * (1 - speedRatio)) * pumpTq;
      } else {
        const coastTq = Math.min(30, 0.18 * (wTurb - wEng));
        pumpTq = -coastTq * 0.85;
        turbTq = -coastTq;
      }

      const fDrive = (turbTq * driveRatio) / wheelRadius * this.clutchEng;
      const fActual = fDrive > maxTireForce ? slipTireForce : fDrive;
      if (fDrive > maxTireForce) {
        spinRatio = clamp((fDrive - maxTireForce) / Math.max(maxTireForce, 1), 0, 1);
      }

      this.omega = Math.max(0, this.omega + ((engTq - pumpTq - drag) / this.model.inertia) * dt);
      if (this.running && this.gear !== 0 && Math.abs(this.speed) < 3 && this.omega < 86) {
        this.omega = 86;
      }
      this.speed += ((dir * fActual - vSign * totalResist - slopeForce) / effLinMass) * dt;
      if (this.gear > 0 && this.speed < 0) this.speed = 0;
      if (this.gear < 0 && this.speed > 0) this.speed = 0;
    } else {
      const drag = this.running ? 0 : this.crankDrag(this.rpm);
      const dir = this.gear > 0 ? 1 : -1;
      const fRaw = (slipTq * driveRatio) / wheelRadius;
      const fActual = fRaw > maxTireForce ? slipTireForce : fRaw;
      if (fRaw > maxTireForce) {
        spinRatio = clamp((fRaw - maxTireForce) / Math.max(maxTireForce, 1), 0, 1);
      }
      this.omega = Math.max(0, this.omega + ((engTq - slipTq - drag) / this.model.inertia) * dt);
      this.speed += ((dir * fActual - vSign * totalResist - slopeForce) / effLinMass) * dt;
      if (this.gear > 0 && this.speed < 0) this.speed = 0;
      if (this.gear < 0 && this.speed > 0) this.speed = 0;
    }

    const vCap = 72; // 259 km/h safety cap
    this.speed = clamp(this.speed, -vCap, vCap);
    this.tireSpinSm += (spinRatio - this.tireSpinSm) * Math.min(1, dt * 5);

    if (spinRatio > 0.12 && this.t - this.lastSpinNag > 7) {
      this.lastSpinNag = this.t;
      this.log(
        this.road === 'ice'
          ? 'Колёса скользят по льду — на льду газ только плавно!'
          : 'Пробуксовка! Тяги больше, чем держит дорога.',
        'warn'
      );
    }

    this.wheelAngleDeg = (this.wheelAngleDeg + ((this.speed * dt) / wheelRadius) * (180 / Math.PI)) % 360;
    if (!this.cranking) {
      this.rpm = clamp((this.omega * 60) / TWO_PI, 0, 8500);
    }

    const rawAccel = (this.speed - this.prevSpeed) / Math.max(dt, 0.0001);
    this.prevSpeed = this.speed;
    this.accelG += (rawAccel / 9.81 - this.accelG) * Math.min(1, dt * 8);
    this.distance += (Math.abs(this.speed) * dt) / 1000;
  }

  private stepThermal(dt: number): void {
    const heatWatts = ((this.fuelLphSmooth * ENGINE_CONSTANTS.fuelDensityKgL) / 3600) * 42_500_000 * 0.3;
    const coolOpt = COOLING_OPTIONS.find((c) => c.id === (this.cfg.engine.coolingLevel ?? 0)) ?? COOLING_OPTIONS[0];
    const coldBoost = 1 + Math.max(0, 20 - this.ambientC) * 0.012;
    const radColdBoost = 1 + Math.max(0, 20 - this.ambientC) * 0.004;

    const fanBase =
      coolOpt.fanPower * clamp(this.rpm / 4000, 0.3, 1.5) * clamp((this.radT - this.ambientC) / 30, 0, 1);
    let fanTotal = fanBase;
    if (coolOpt.id === 2) {
      const fanOn = this.radT >= 87 ? true : this.radT < 84.5 ? false : this.elecFanOn;
      this.elecFanOn = fanOn;
      fanTotal = fanBase * 0.6 + (fanOn ? coolOpt.fanPower : 0);
    }

    const thermoTarget =
      this.tempC > 82.5 ? clamp((this.tempC - 80) / 11, 0, 1) : this.tempC > 77.5 ? this.thermoValve : 0;
    this.thermoValve = approach(this.thermoValve, thermoTarget, dt * (this.tempC > 82.5 ? 0.5 : 0.15));

    const kEngineAmbient = (9.5 + Math.max(0, 20 - this.ambientC) * 0.08) * coldBoost * coolOpt.coolMul + fanTotal;
    const kRadTransfer = this.thermoValve * (600 + this.rpm * 0.35);
    const kRadAmbient = (29 + 85 * Math.abs(this.speed)) * radColdBoost * coolOpt.coolMul;

    const heatToRad = kRadTransfer * (this.tempC - this.radT);
    this.tempC -= (heatToRad / 110000) * dt;
    this.radT += ((heatToRad - kRadAmbient * (this.radT - this.ambientC)) / 7000) * dt;
    this.radT = clamp(this.radT, this.ambientC - 3, this.tempC + 1);

    const dTempDt = (heatWatts - kEngineAmbient * (this.tempC - this.ambientC)) / 110000;
    this.tempC = clamp(this.tempC + dTempDt * dt, -50, 125);
    if (this.tempC > 108 && this.t % 2 < dt) {
      this.log('Температура ОЖ выше 108 °C! Проверь охлаждение.', 'warn');
    }
  }

  private stepOil(dt: number): void {
    const targetOilT = Math.max(this.tempC, this.ambientC) + 4 + (this.rpm / 1000) * 2.4 * (0.45 + 0.55 * this.effThrottle);
    this.oilTempC += (targetOilT - this.oilTempC) * Math.min(1, dt * (this.running ? 0.012 : 0.004));
    if (this.rpm > 60) {
      this.oilPumpPrime = Math.min(1, this.oilPumpPrime + dt * 1.8);
    } else {
      this.oilPumpPrime = 0;
    }

    const visc = oilViscosityFactor(this.oilTempC);
    const rawKgf = this.rpm * 0.00118 * (0.45 + 0.55 * visc) * (1 - (this.wear / 100) * 0.42);
    const targetKgf = Math.min(5.6, rawKgf) * this.oilPumpPrime;
    this.oilKgf += (targetKgf - this.oilKgf) * Math.min(1, dt * 6);
    this.afrSmooth += (this.curAfr - this.afrSmooth) * Math.min(1, dt * 3);

    if (this.running) {
      if (this.oilKgf < 0.45 && this.t - this.lastOilLowNag > 6) {
        this.lastOilLowNag = this.t;
        this.log('Лампа давления масла горит! Проверь уровень и обороты.', 'error');
      }
      if (this.oilKgf > 5.2 && this.oilTempC < 20 && this.rpm > 1800 && this.t - this.lastOilHighNag > 10) {
        this.lastOilHighNag = this.t;
        this.log('Высокое давление густого масла на холодную — не крути мотор!', 'warn');
      }
    }
  }

  private stepBattery(): void {
    if (this.running) {
      const charge = clamp(this.rpm / 1500, 0.2, 1.0);
      this.batteryV = 13.7 + 0.5 * charge;
      this.ampA = clamp(2 + 12 * charge - (this.elecFanOn ? 6 : 0), -8, 18);
    } else if (this.cranking) {
      this.ampA = -18;
    } else if (this.key === 'off') {
      this.batteryV = 12.6;
      this.ampA = 0;
    } else {
      this.batteryV = 12.3;
      this.ampA = -3.5;
    }
  }

  private stepFiring(dt: number): void {
    if (this.rpm < 5) {
      this.lastEventIndex = Math.floor(this.firingAngle / 180);
      return;
    }
    this.firingAngle += this.rpm * 6 * dt;
    const idx = Math.floor(this.firingAngle / 180);
    const count = idx - this.lastEventIndex;
    if (count <= 0) return;
    this.lastEventIndex = idx;

    for (let i = 0; i < Math.min(count, 8); i += 1) {
      this.eventCounter += 1;
      const cyl = FIRING_ORDER[this.eventCounter % 4];
      const misfireProb = clamp(this.misfireRate / Math.max(this.rpm / 30, 1), 0, 0.8);
      if (this.running && Math.random() < misfireProb) {
        this.cylMisfire[cyl] = true;
        this.events.misfire += 1;
        this.misfireDip = Math.min(1, this.misfireDip + 0.55);
        this.fuelUsed += (this.model.displacementL * 0.4) / ENGINE_CONSTANTS.fuelDensityKgL * 0.001;
      } else if (this.running) {
        this.cylFire[cyl] = true;
      }
    }
  }

  private stepTimers(dt: number): void {
    this.misfireDip = Math.max(0, this.misfireDip - dt * 7);
    const kmh = Math.abs(this.speed) * 3.6;
    if (this.accelArmed) {
      if (this.accelTimer === 0 && kmh > 1) {
        this.accelTimer = 0.0001;
      } else if (this.accelTimer !== null && this.accelTimer > 0) {
        this.accelTimer += dt;
        if (kmh >= 100) {
          this.accelBest = this.accelBest === null ? this.accelTimer : Math.min(this.accelBest, this.accelTimer);
          this.log(`Разгон 0–100 км/ч за ${this.accelTimer.toFixed(2)} с!`, 'ok');
          this.accelArmed = false;
        }
      }
    } else if (this.accelTimer !== null && this.accelTimer > 0 && kmh < 1) {
      this.accelTimer = null;
    }
  }

  snapshot(): SimSnapshot {
    const kmh = Math.abs(this.speed) * 3.6;
    const gearLabel = this.gear === 0 ? 'N' : this.gear < 0 ? 'R' : String(this.gear);
    const displayedTq = this.running && Number.isFinite(this.curTorque) ? Math.max(0, this.curTorque) : 0;
    const displayedKw = Number.isFinite(this.rpm) ? (displayedTq * this.rpm * TWO_PI) / 60 / 1000 : 0;

    return {
      key: this.key,
      running: this.running,
      cranking: this.cranking,
      seized: this.seized,
      rpm: this.rpm,
      speedKmh: kmh,
      signedSpeedMs: this.speed,
      gear: this.gear,
      gearLabel,
      throttle: this.effThrottle,
      loadKpa: this.mapKpa,
      torqueNm: displayedTq,
      powerKw: displayedKw,
      fuelLph: this.fuelLphSmooth,
      fuelL100: this.fuelL100Smooth,
      fuelUsedL: this.fuelUsed,
      stability: this.stability,
      vibration: this.vibration,
      knockLevel: this.knockSmooth,
      knockActive: this.knockLevel > 0.25,
      misfireRate: this.misfireRate,
      tempC: this.tempC,
      radT: this.radT,
      batteryV: this.batteryV,
      ampA: this.ampA,
      wearPct: this.wear,
      limiter: this.limiter,
      choke: this.choke,
      clutchTempC: this.clutchTempC,
      cylFire: [...this.cylFire],
      cylMisfire: [...this.cylMisfire],
      firingAngle: this.firingAngle,
      accelG: this.accelG,
      accelTimer: this.accelTimer,
      distanceKm: this.distance,
      pedalGas: this.throttleUser,
      pedalBrake: this.brakeUser,
      pedalClutch: this.clutchPedal,
      clutchEng: this.clutchEng,
      wheelAngleDeg: this.wheelAngleDeg,
      oilKgf: this.oilKgf,
      oilTempC: this.oilTempC,
      oilLow: this.running && this.oilKgf < 0.45,
      afr: this.afrSmooth,
      lambda: this.afrSmooth / 14.7,
      tireSpin: this.tireSpinSm,
      crankGearWarning: this.crankGearWarning,
      adv: this.adv,
      messages: [...this.messages],
    };
  }
}
