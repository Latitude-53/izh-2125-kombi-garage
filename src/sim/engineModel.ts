import {
  CARB_OPTIONS,
  ENGINE_CONSTANTS,
  FUEL_LABELS,
  FUEL_RON,
  HEAD_OPTIONS,
  defaultPistonDiaMm,
  defaultPistonDomeCc,
  fuelFromRon,
} from './catalog';
import type {
  CompatibilityIssue,
  EngineConfig,
  EngineModel,
  EngineSpec,
  FuelId,
  WotPoint,
} from './types';

export const TWO_PI = Math.PI * 2;
export const KW_TO_PS = 1.3608;
export const STD_TEMP_K = 288.15;

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function smoothstep01(v: number): number {
  const x = clamp(v, 0, 1);
  return x * x * (3 - 2 * x);
}

export function approach(cur: number, target: number, maxDelta: number): number {
  if (Math.abs(target - cur) <= maxDelta) return target;
  return cur + Math.sign(target - cur) * maxDelta;
}

/** Empirical 1973 UZAM-412 (82x70, 8.8:1) WOT VE curve matching 114 Nm @ 3800 and 75 hp @ 5800 */
const RATED_TORQUE_5800_NM = (75 / KW_TO_PS) * 1000 * 60 / (5800 * TWO_PI);
const RATED_POWER_VE = (RATED_TORQUE_5800_NM * 0.9) / 114;

export const VE_1973_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.38],
  [500, 0.46],
  [700, 0.51],
  [850, 0.55],
  [1200, 0.58],
  [1600, 0.63],
  [2000, 0.68],
  [2600, 0.76],
  [3000, 0.82],
  [3400, 0.87],
  [3800, 0.9],
  [4200, 0.89],
  [4600, 0.86],
  [5000, 0.82],
  [5400, 0.765],
  [5800, RATED_POWER_VE],
  [6000, 0.68],
  [6200, 0.62],
  [6500, 0.54],
];

export function interpolateTable(
  points: ReadonlyArray<readonly [number, number]>,
  x: number
): number {
  if (!Number.isFinite(x)) return points[0][1];
  if (x <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < points.length; i += 1) {
    const right = points[i];
    if (x <= right[0]) {
      const left = points[i - 1];
      const t = (x - left[0]) / (right[0] - left[0]);
      return left[1] + (right[1] - left[1]) * t;
    }
  }
  return last[1];
}

export function airDensityFromEnv(altitudeM = 0, ambientC = 15): number {
  const alt = clamp(altitudeM, -400, 6000);
  const pRatio = Math.pow(1 - 0.0000225577 * alt, 4.25588);
  return ENGINE_CONSTANTS.airDensitySeaLevel * pRatio * (STD_TEMP_K / (ambientC + 273.15));
}

export function gasketVolumeCc(boreMm: number): number {
  const dCm = (boreMm + ENGINE_CONSTANTS.gasketBoreOversizeMm) / 10;
  return (Math.PI / 4) * dCm * dCm * (ENGINE_CONSTANTS.gasketThicknessMm / 10);
}

/** Piston travel from TDC in mm for theta (rad) measured from TDC firing */
export function pistonTravelMm(
  thetaRad: number,
  strokeMm = 70,
  rodLengthMm = ENGINE_CONSTANTS.rodLengthMm
): number {
  const r = strokeMm / 2;
  const l = Math.max(rodLengthMm, r + 1e-6);
  const sinT = Math.sin(thetaRad);
  const ratio = (r / l) * sinT;
  return r * (1 - Math.cos(thetaRad)) + l * (1 - Math.sqrt(Math.max(0, 1 - ratio * ratio)));
}

/** Instantaneous single-cylinder volume (clearance + swept) in cc */
export function cylinderVolumeCc(
  thetaRad: number,
  boreMm = 82,
  strokeMm = 70,
  compressionRatio = 8.8,
  rodLengthMm = ENGINE_CONSTANTS.rodLengthMm
): number {
  const sweptCc = ((Math.PI / 4) * boreMm * boreMm * strokeMm) / 1000;
  const cr = Math.max(1.01, compressionRatio);
  const clearanceCc = sweptCc / (cr - 1);
  const areaMm2 = (Math.PI * boreMm * boreMm) / 4;
  return clearanceCc + (areaMm2 * pistonTravelMm(thetaRad, strokeMm, rodLengthMm)) / 1000;
}

/** R-118 distributor centrifugal + vacuum ignition advance in deg BTDC */
export function r118AdvanceDeg(rpm: number, mapKpa: number, baseAdvanceDeg = 10): number {
  const centrifugal = 24 * smoothstep01((rpm - 1000) / (5600 - 1000));
  const vacuum = 19 * smoothstep01((65 - mapKpa) / 40);
  return baseAdvanceDeg + centrifugal + vacuum;
}

export function timingEfficiency(advanceDeg: number, mbtDeg: number): number {
  return clamp(1 - Math.abs(advanceDeg - mbtDeg) * 0.004, 0.88, 1);
}

/** K-126N mechanical secondary venturi progressive opening after 60% pedal */
export function k126nSecondaryOpening(throttle: number): number {
  return smoothstep01((throttle - 0.6) / 0.3);
}

/** Choke fast-idle target RPM as coolant warms */
export function chokeFastIdleRpm(choke: number, coolantC: number): number {
  const coldFactor = clamp((60 - coolantC) / 40, 0, 1);
  return clamp(1500 + 700 * clamp(choke, 0, 1) * coldFactor, 1500, 2200);
}

/** Manifold absolute pressure (kPa) from effective throttle angle & RPM */
export function estimateMapKpa(throttle: number, rpm: number): number {
  const th = clamp(throttle, 0, 1);
  if (th >= 0.98) {
    return clamp(101.3 - (rpm / 7500) * 1.4, 99.5, 101.3);
  }
  const eff = Math.pow(th, 2.05);
  const rpmFlow = Math.max(0.08, Math.pow(clamp(rpm / 4800, 0.08, 1.35), 0.75));
  const vacFloor = 20 + (1 - eff) * 8 * (1 - clamp(rpmFlow, 0, 1) * 0.45);
  return clamp(vacFloor + (101.3 - vacFloor) * (eff / (eff + 0.28 * rpmFlow)), 18, 101.3);
}

/** Carburetor air-fuel ratio as function of throttle & RPM */
export function carbAfr(throttle: number, rpm: number, isInjector = false): number {
  if (isInjector) {
    if (throttle > 0.72) return 12.6 + (rpm > 5200 ? -0.3 : 0);
    if (throttle < 0.08) return 14.5;
    return 14.7 - throttle * 1.4;
  }
  const sec = throttle > 0.62 ? smoothstep01((throttle - 0.62) / 0.28) : 0;
  const wotEnrich = sec * 2.1 + clamp((rpm - 4500) / 3000, 0, 1) * 0.4;
  const idleRich = throttle < 0.08 ? 0.6 : 0;
  return clamp(14.7 - wotEnrich - idleRich, 11.4, 15.6);
}

export function requiredRonAt(
  compression: number,
  mapKpa: number,
  coolantC: number,
  advanceDeg: number,
  mbtDeg: number
): number {
  const load = clamp((mapKpa - 20) / 75, 0, 1);
  const thermalStress = clamp((coolantC - 88) / 30, 0, 1.2);
  const timingStress = clamp((advanceDeg - mbtDeg - 1) / 6, 0, 1.5);
  return (
    84.5 +
    (compression - 8.8) * 5.0 +
    5.5 * load +
    2.5 * thermalStress +
    3.5 * timingStress
  );
}

export function knockIntensity(params: {
  rpm: number;
  mapKpa: number;
  advanceDeg: number;
  coolantC: number;
  fuelRon: number;
  compression: number;
  mbtDeg: number;
}): number {
  const load = clamp((params.mapKpa - 20) / 75, 0, 1);
  if (load <= 0 || !Number.isFinite(params.fuelRon)) return 0;
  const need = requiredRonAt(
    params.compression,
    params.mapKpa,
    params.coolantC,
    params.advanceDeg,
    params.mbtDeg
  );
  const deficit = Math.max(0, need - params.fuelRon);
  if (deficit <= 0) return 0;
  const rpmFactor = 0.65 + 0.35 * clamp(params.rpm / 6000, 0, 1);
  return clamp(deficit / 14, 0, 1.5) * Math.pow(load, 1.45) * rpmFactor;
}

/** Valve-to-piston and cam phase kinematics helper for cutaway & diagnostics */
export function calcCamPhaseTiming(durationDeg: number, liftMm: number, phaseShiftDeg: number) {
  const half = durationDeg / 2;
  const intakeCenter = 108 - phaseShiftDeg;
  const exhaustCenter = 108 + phaseShiftDeg;
  const ivo = intakeCenter - half; // deg BTDC when negative -> before TDC
  const ivc = intakeCenter + half - 180; // ABDC
  const evo = exhaustCenter + half - 180; // BBDC
  const evc = exhaustCenter - half; // ATDC
  const overlapDeg = Math.max(0, half - intakeCenter + (half - exhaustCenter));
  return {
    ivoDeg: -ivo,
    ivcDeg: ivc,
    evoDeg: evo,
    evcDeg: -evc,
    intakeCenter,
    exhaustCenter,
    overlapDeg,
    liftMm,
  };
}

export function createEngineModel(
  cfg: EngineConfig,
  env?: { altitudeM?: number; ambientC?: number }
): EngineModel {
  const bore = clamp(cfg.bore, 64, 100);
  const stroke = clamp(cfg.stroke, 56, 110);
  const chamber = clamp(cfg.chamber, 18, 80);
  const tuning = cfg.tuning;

  const strokeBore = stroke / bore;
  const altM = env?.altitudeM ?? 0;
  const ambC = env?.ambientC ?? 15;
  const airDensity = airDensityFromEnv(altM, ambC);
  const airRatio = airDensity / ENGINE_CONSTANTS.airDensitySeaLevel;

  const dispM3 = ((Math.PI / 4) * bore * bore * stroke * 4) / 1e9;
  const sweptCylCc = (dispM3 * 1e6) / 4;

  const autoDeck = ((cfg.pistonNativeStroke ?? stroke) - stroke) / 2;
  const deckClearMm = Math.max(
    0,
    typeof cfg.deckClearMm === 'number' && Number.isFinite(cfg.deckClearMm)
      ? clamp(cfg.deckClearMm, 0, 5)
      : autoDeck
  );
  const deckClearCc = (Math.PI * bore * bore * deckClearMm) / 4000;
  const headMillMm = clamp(cfg.headMillMm ?? 0, 0, 2.5);
  const headMillCc = (((Math.PI / 4) * Math.pow(0.88 * bore, 2)) / 100) * (headMillMm / 10);

  const domeOverride = typeof cfg.pistonDomeCc === 'number' && Number.isFinite(cfg.pistonDomeCc);
  const pistonDomeCc = clamp(
    domeOverride ? (cfg.pistonDomeCc as number) : defaultPistonDomeCc(cfg.pistonNativeStroke, bore),
    -15,
    15
  );
  const gasketCc = gasketVolumeCc(bore);
  const effChamberCc = Math.max(20, chamber + deckClearCc + gasketCc - headMillCc - pistonDomeCc);
  const compression = (sweptCylCc + effChamberCc) / effChamberCc;
  const zeroDeckChamberCc = chamber + gasketCc;
  const staticCompression = (sweptCylCc + zeroDeckChamberCc) / zeroDeckChamberCc;

  const pistonMass = 0.36 * Math.pow(bore / 79, 2.4) * (tuning.lightPistons ? 0.82 : 1);

  let maxPistonSpeed = 16.5;
  if (strokeBore < 0.9) maxPistonSpeed += 1.2;
  maxPistonSpeed -= Math.max(0, strokeBore - 1.08) * 14;
  if (tuning.lightPistons) maxPistonSpeed += 1.5;
  maxPistonSpeed = clamp(maxPistonSpeed, 12, 19);

  const speedLimitedRedline = (maxPistonSpeed * 30000) / stroke;
  let valvetrainLimit = 6200;
  if (strokeBore < 0.9) valvetrainLimit += 300;
  valvetrainLimit -= Math.max(0, strokeBore - 1.05) * 2000;
  const redlineAuto = clamp(Math.min(speedLimitedRedline, valvetrainLimit), 4200, 7800);
  const redlineOverridden =
    typeof cfg.redlineOverride === 'number' && Number.isFinite(cfg.redlineOverride);
  const redline = Math.round(
    redlineOverridden ? clamp(cfg.redlineOverride as number, 4200, 7800) : redlineAuto
  );

  const camDuration = clamp(cfg.camDuration ?? (tuning.sportCam ? 290 : 260), 250, 315);
  const camLift = clamp(cfg.camLift ?? (tuning.sportCam ? 10.8 : 9.5), 9, 12.5);
  const camPhaseShift = clamp(cfg.camPhaseShift ?? 0, -6, 6);
  const camFactor = (camDuration - 260) / 55;
  const liftFactor = (camLift - 9.5) / 3;

  const inertia = (tuning.lightFlywheel ? 0.08 : 0.15) + pistonMass * 0.02;

  const head = HEAD_OPTIONS.find((h) => h.id === (cfg.headId ?? '412')) ?? HEAD_OPTIONS[0];
  const carb = CARB_OPTIONS.find((c) => c.id === (cfg.carbId ?? 'daaz2140')) ?? CARB_OPTIONS[0];
  const induction = cfg.induction ?? 'carb';
  const exhaust = cfg.exhaust ?? 'stock';
  const exhaustMm = clamp(cfg.exhaustMm ?? 43, 38, 76);

  // Check whether this build is close to the baseline 1973 UZAM-412
  const isStockUzam412 =
    Math.abs(bore - 82) <= 0.6 &&
    Math.abs(stroke - 70) <= 0.6 &&
    !tuning.sportCam &&
    !tuning.twinCarb &&
    camDuration <= 265 &&
    induction === 'carb' &&
    head.id === '412';

  // Resonance peaks & restrictions
  const fPeak = clamp(5200 + (1 - strokeBore) * 5200 + (tuning.twinCarb ? 250 : 0) + camFactor * 700, 2900, 6800);
  const lowPeakRpm = fPeak * 0.57 - camPhaseShift * 65;
  const highPeakRpm = fPeak * 1.03 - camPhaseShift * 35;
  const lowWidth = 1500 - camFactor * 350;
  const highWidth = 1900 + camFactor * 450 + (tuning.twinCarb ? 150 : 0);
  const flowWidthFactor = head.flowFactor + camFactor * (0.9 - head.flowFactor);
  const falloffWidth = highWidth * flowWidthFactor;
  const ampLow = Math.max(0.1, 0.42 - camFactor * 0.1 + camPhaseShift * 0.008);
  const ampHigh = Math.max(
    0.12,
    0.34 +
      camFactor * 0.12 +
      (tuning.twinCarb ? 0.06 : 0) +
      head.ampH +
      liftFactor * 0.04 -
      camPhaseShift * 0.001
  );
  const gauss = (x: number, mu: number, sig: number) => Math.exp(-0.5 * Math.pow((x - mu) / sig, 2));

  // Airflow & exhaust choke RPMs for diagnostics & breathing losses
  const dispL = dispM3 * 1000;
  const intakeCapLrpm =
    induction === 'itb'
      ? 16.5 * Math.pow((cfg.throttleMm ?? 54) / 54, 1.35)
      : induction === 'injector'
        ? 13.8
        : carb.capacityLrpm * (tuning.twinCarb ? 1.55 : 1);
  const flowLimitRpm = clamp((intakeCapLrpm / Math.max(dispL, 0.8)) * 900, 3400, 8600);

  const exhaustCap =
    (exhaust === 'stock' ? 12.5 : exhaust === '421' ? 15.5 : 16.5) * Math.pow(exhaustMm / 51, 1.15);
  const exhaustLimitRpm = clamp((exhaustCap / Math.max(dispL, 0.8)) * 660, 3200, 8800);

  const exhaustMultiplier = (rpm: number) => {
    const headerBonus =
      exhaust === 'stock'
        ? 1 - 0.12 * smoothstep01((rpm - exhaustLimitRpm) / 1600)
        : exhaust === '421'
          ? 1 + 0.04 * gauss(rpm, 3600, 1400) - 0.04 * smoothstep01((rpm - exhaustLimitRpm) / 1800)
          : 0.96 + 0.065 * smoothstep01((rpm - 3500) / 2200) - 0.03 * smoothstep01((rpm - exhaustLimitRpm) / 1800);
    return headerBonus;
  };

  const intakeMultiplier = (rpm: number) => {
    const indBoost =
      induction === 'itb'
        ? 1.07
        : induction === 'carb' && tuning.twinCarb
          ? 1.055
          : induction === 'injector'
            ? 1.04
            : 1.0;
    const choke =
      induction === 'carb'
        ? 1 - carb.choke * (tuning.twinCarb ? 0.35 : 1.15) * smoothstep01((rpm - flowLimitRpm) / 1600)
        : 1 - 0.04 * smoothstep01((rpm - flowLimitRpm) / 1800);
    return indBoost * choke;
  };

  const powerScale = cfg.powerScale ?? 1;

  // Baseline thermal efficiency multiplier from compression (1.0 at CR=8.8)
  const compEffScale = 1 + 0.024 * (compression - 8.8);

  const ve = (rpm: number): number => {
    const r = clamp(rpm, 0, 9000);
    if (isStockUzam412) {
      const baseVe = interpolateTable(VE_1973_POINTS, r);
      const compAdjust = 1 + 0.018 * (compression - 8.8);
      // VE_1973_POINTS already reflects stock 43mm cast exhaust & K-126N/DAAZ; only apply bonus if upgraded
      const exhUp = exhaust === 'stock' ? 1 : exhaustMultiplier(r);
      const carbUp = carb.id === 'k126n' || carb.id === 'daaz2140' ? 1 : intakeMultiplier(r);
      return clamp(baseVe * exhUp * carbUp * compAdjust * (powerScale / 0.945), 0.3, 1.15);
    }
    const raw =
      0.5 +
      ampLow * gauss(r, lowPeakRpm, lowWidth) +
      ampHigh * gauss(r, highPeakRpm, r > highPeakRpm ? falloffWidth : highWidth);
    return clamp(raw * exhaustMultiplier(r) * intakeMultiplier(r), 0.3, 1.18);
  };

  const fmep = (rpm: number): number => {
    const vMean = (2 * stroke * rpm) / 60000;
    const baseFmepBar = 0.68 + 0.042 * vMean + 0.0022 * vMean * vMean;
    return baseFmepBar;
  };

  const grossTorque = (rpm: number, veMul = 1): number => {
    if (isStockUzam412 && veMul === 1) {
      // Directly matches 114 Nm @ 3800 and 75 hp @ 5800 for stock 82x70 8.8:1 at STP
      const baseScale = (114 / 0.9) * airRatio;
      return baseScale * ve(rpm);
    }
    const v = ve(rpm) * veMul;
    const indicatedBar = 10.65 * v * airRatio * compEffScale * powerScale;
    return (indicatedBar * 1e5 * dispM3) / (4 * Math.PI);
  };

  const mbt = (rpm: number, mapKpa: number): number => {
    const load = clamp((mapKpa - 25) / 75, 0, 1);
    const rpmSlope = 18 * smoothstep01((rpm - 1000) / 4800);
    const vacAdvance = 11 * (1 - load);
    return 11 + rpmSlope + vacAdvance - (compression - 8.8) * 1.1;
  };

  const netTorque = (rpm: number, throttle: number, tempC = 85, advanceDeg?: number): number => {
    const r = Math.max(50, rpm);
    const mapKpa = estimateMapKpa(throttle, r);
    const loadRatio = clamp((mapKpa - 18) / (101.3 - 18), 0, 1);

    // Cold oil drag penalty
    const coldOilDrag = tempC < 75 ? 1 + ((75 - tempC) / 75) * 0.65 : 1;
    const fricTorque = (fmep(r) * coldOilDrag * 1e5 * dispM3) / (4 * Math.PI);
    const pumpingTorque = ((101.3 - mapKpa) * 1e3 * dispM3) / (4 * Math.PI) * 0.72;

    if (throttle <= 0.015 && r > 1100) {
      // Clean overrun / engine braking torque without any step discontinuity
      return -(fricTorque + pumpingTorque);
    }

    const optMbt = mbt(r, mapKpa);
    const adv = advanceDeg ?? r118AdvanceDeg(r, mapKpa, 10);
    const eff = timingEfficiency(adv, optMbt);

    if (isStockUzam412) {
      const wotGross = grossTorque(r, 1);
      // Gross->net ratio adjusted so WOT hits 114 Nm @ 3800 and ~75 hp @ 5800 cleanly
      const stockFric = (fmep(r) * (coldOilDrag - 1) * 1e5 * dispM3) / (4 * Math.PI);
      const t = wotGross * loadRatio * eff - pumpingTorque * (1 - loadRatio) * 0.65 - stockFric;
      return t;
    }

    const gross = grossTorque(r, 1) * loadRatio * eff;
    return gross - fricTorque * 0.75 - pumpingTorque * (1 - loadRatio) * 0.6;
  };

  const wotCurve = (step = 200): WotPoint[] => {
    const pts: WotPoint[] = [];
    for (let rpm = 1000; rpm <= redline; rpm += step) {
      const m = mbt(rpm, 100);
      const tq = Math.max(0, netTorque(rpm, 1, 85, m));
      const hp = ((tq * rpm * TWO_PI) / 60 / 1000) * KW_TO_PS;
      pts.push({ rpm, torque: tq, powerHp: hp, ve: ve(rpm) });
    }
    if (pts.length > 0 && pts[pts.length - 1].rpm !== redline) {
      const m = mbt(redline, 100);
      const tq = Math.max(0, netTorque(redline, 1, 85, m));
      const hp = ((tq * redline * TWO_PI) / 60 / 1000) * KW_TO_PS;
      pts.push({ rpm: redline, torque: tq, powerHp: hp, ve: ve(redline) });
    }
    return pts;
  };

  const spec = (): EngineSpec => {
    const curve = wotCurve(100);
    let peakTorqueNm = 0;
    let peakTorqueRpm = 3500;
    let peakPowerHp = 0;
    let peakPowerRpm = 5500;
    for (const pt of curve) {
      if (pt.torque > peakTorqueNm) {
        peakTorqueNm = pt.torque;
        peakTorqueRpm = pt.rpm;
      }
      if (pt.powerHp > peakPowerHp) {
        peakPowerHp = pt.powerHp;
        peakPowerRpm = pt.rpm;
      }
    }

    const pistonDiaMm = defaultPistonDiaMm(cfg.pistonNativeStroke, bore);
    const pistonFitsBore = Math.abs(pistonDiaMm - bore) <= 0.6;
    const pistonSpeedAtRedline = (2 * stroke * redline) / 60000;
    const rodRatio = ENGINE_CONSTANTS.rodLengthMm / stroke;
    const crankR = stroke / 2000;
    const omegaRed = (redline * TWO_PI) / 60;
    const inertiaForceKn = (pistonMass * crankR * omegaRed * omegaRed * (1 + crankR / (ENGINE_CONSTANTS.rodLengthMm / 1000))) / 1000;

    const reqRon = clamp(
      81.0 + (compression - 7.2) * 5.3 + head.ronShift + (tuning.sportCam ? -0.5 : 0),
      78,
      100
    );

    const character: EngineSpec['character'] =
      strokeBore < 0.9 ? 'over' : strokeBore > 1.04 ? 'long' : 'balanced';

    return {
      displacementL: dispL,
      compression,
      staticCompression,
      chamberEffectiveCc: effChamberCc,
      chamberZeroDeckCc: zeroDeckChamberCc,
      deckClearMm,
      headMillMm,
      headMillCc,
      pistonDomeCc,
      pistonDiaMm,
      pistonFitsBore,
      gasketCc,
      strokeBore,
      rodRatio,
      pistonMassKg: pistonMass,
      redline,
      redlineAuto,
      redlineOverridden,
      peakTorqueNm,
      peakTorqueRpm,
      peakPowerHp,
      peakPowerKw: peakPowerHp / KW_TO_PS,
      peakPowerRpm,
      pistonSpeedAtRedline,
      inertiaForceKn,
      requiredRon: reqRon,
      character,
      headName: head.short,
      carbName:
        induction === 'itb'
          ? `4 дросселя Ø${cfg.throttleMm ?? 54}`
          : induction === 'injector'
            ? 'Инжектор'
            : tuning.twinCarb
              ? '2× Weber/Dellorto'
              : carb.short,
      flowLimitRpm,
      exhaustLimitRpm,
    };
  };

  return {
    cfg,
    displacement: dispM3,
    displacementL: dispL,
    compression,
    strokeBore,
    pistonMass,
    inertia,
    redline,
    airDensity,
    camDuration,
    camLift,
    camPhaseShift,
    exhaustLimitRpm,
    flowLimitRpm,
    isStockUzam412,
    ve,
    fmep,
    grossTorque,
    netTorque,
    mbt,
    knock: (rpm, mapKpa, advanceDeg, tempC, fuelRon) =>
      knockIntensity({
        rpm,
        mapKpa,
        advanceDeg,
        coolantC: tempC,
        fuelRon,
        compression,
        mbtDeg: mbt(rpm, mapKpa),
      }),
    requiredRonAt: (mapKpa, tempC, advanceDeg, rpm = 3500) =>
      requiredRonAt(compression, mapKpa, tempC, advanceDeg, mbt(rpm, mapKpa)),
    wotCurve,
    spec,
  };
}

export function checkCompatibility(
  cfg: EngineConfig,
  spec: EngineSpec,
  fuelId: FuelId,
  limits?: { exhaustLimitRpm?: number; gearboxId?: string; gearboxType?: 'mt' | 'at' }
): CompatibilityIssue[] {
  const issues: CompatibilityIssue[] = [];
  const push = (level: CompatibilityIssue['level'], text: string) => issues.push({ level, text });

  if (!spec.pistonFitsBore) {
    push(
      'err',
      `Поршень Ø${spec.pistonDiaMm.toFixed(1)} мм не подходит к гильзе ${cfg.bore.toFixed(1)} мм — зазор недопустим, сборка нежизнеспособна.`
    );
  }
  if (spec.deckClearMm < -0.05) {
    push(
      'err',
      `Поршни выходят над плоскостью гильзы на ${Math.abs(spec.deckClearMm).toFixed(1)} мм — упрутся в ГБЦ.`
    );
  }
  if (spec.deckClearMm > 0.05) {
    push(
      'warn',
      `Недоход поршня ${spec.deckClearMm.toFixed(1)} мм: сжатие упало до ${spec.compression.toFixed(1)}:1 — мотор вялый и прожорливый.`
    );
  }
  if (spec.compression > 11.5) {
    push('warn', `Сжатие ${spec.compression.toFixed(1)}:1 — обязателен АИ-98 и аккуратный УОЗ.`);
  }
  if (spec.compression < 7.2) {
    push('warn', `Сжатие ${spec.compression.toFixed(1)}:1 — слишком низкое: мотор не тянет.`);
  }
  if (spec.strokeBore > 1.15) {
    push('warn', 'Ход/диаметр > 1.15: длинноходный мотор с высокой вибрацией на верхах.');
  }
  if (spec.strokeBore < 0.75) {
    push('warn', 'Ход/диаметр < 0.75: короткоходный мотор со слабыми низами.');
  }
  if (spec.inertiaForceKn > 10.5) {
    push(
      'warn',
      `Инерция ШПГ ${spec.inertiaForceKn.toFixed(1)} кН на отсечке — на пределе шатунных болтов.`
    );
  }
  if (spec.pistonSpeedAtRedline > 19.5) {
    push(
      'warn',
      `Средняя скорость поршня ${spec.pistonSpeedAtRedline.toFixed(1)} м/с на отсечке — критический износ.`
    );
  }
  if (cfg.bore >= 89.5) {
    push('err', `Гильзы Ø${cfg.bore.toFixed(1)} мм в блок 1.5 (колодцы 89 мм) физически не встают.`);
  } else if (cfg.bore > 82.5) {
    push('info', `Гильзы Ø${cfg.bore.toFixed(1)} мм ставятся в блок 1.5 только через расточку/переходники.`);
  }

  const fuelRon = FUEL_RON[fuelId];
  const deficit = spec.requiredRon - fuelRon;
  const recFuel = FUEL_LABELS[fuelFromRon(spec.requiredRon)];
  if (deficit > 4) {
    push(
      'err',
      `Залито ${FUEL_LABELS[fuelId]}, а сжатию ${spec.compression.toFixed(1)}:1 нужен минимум ${recFuel} — сильная детонация!`
    );
  } else if (deficit > 0.3) {
    push(
      'warn',
      `Залито ${FUEL_LABELS[fuelId]}, требуется ${recFuel} — под нагрузкой и в жару возможна детонация.`
    );
  }

  if (spec.displacementL > 1.65 && (cfg.headId ?? '412') === '412') {
    push('warn', `ГБЦ-412 (каналы 33/31 мм) на ${spec.displacementL.toFixed(2)} л душит верха после ~4500 об/мин.`);
  }
  if (
    spec.displacementL > 1.65 &&
    (cfg.induction ?? 'carb') === 'carb' &&
    !cfg.tuning.twinCarb &&
    (cfg.carbId === 'daaz2140' || cfg.carbId === 'k126n')
  ) {
    push('warn', `Штатный карбюратор на ${spec.displacementL.toFixed(2)} л режет наполнение после ~4500 об/мин.`);
  }
  if (spec.displacementL > 1.7 && (cfg.exhaustMm ?? 43) <= 43) {
    push(
      'warn',
      `Труба 43 мм — пробка для ${spec.displacementL.toFixed(2)} л после ~${Math.round(limits?.exhaustLimitRpm ?? 4500)} об/мин.`
    );
  }
  if (
    (cfg.camDuration ?? 260) >= 290 &&
    (cfg.headId ?? '412') === '412' &&
    (cfg.induction ?? 'carb') === 'carb' &&
    !cfg.tuning.twinCarb
  ) {
    push('warn', `Вал ${cfg.camDuration}° на сток-карбюраторе и ГБЦ-412 даёт неровный ХХ без отдачи наверху.`);
  }
  if (cfg.exhaust === '41' && (cfg.camDuration ?? 260) <= 270) {
    push('info', 'Паук 4-1 рассчитан на верха: со стоковым валом на низах эффективнее 4-2-1.');
  }
  if (
    (limits?.gearboxId === 'aisin_a42dl' || limits?.gearboxType === 'at') &&
    (spec.peakPowerHp < 82 || spec.displacementL < 1.62)
  ) {
    push(
      'warn',
      'Для Aisin с длинной 1-й (2.45) и O/D (0.705) рекомендуется мотор 1.7L+ — на 1.5L разгон будет вялым.'
    );
  }

  return issues;
}
