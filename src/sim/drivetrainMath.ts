import {
  ENGINE_CONSTANTS,
  MASTER_CYLINDERS,
  ROAD_FRICTION,
  SUSP_DROPS,
} from './catalog';
import { TWO_PI, clamp } from './engineModel';
import type { EngineModel, RoadSurface, TireCustomSpec } from './types';

export function tireRadiusFromSpec(t: TireCustomSpec): number {
  const rMm = (t.rimIn * 25.4) / 2 + (t.widthMm * t.profilePct) / 100;
  return Math.round(rMm * 1.01 * 1.01) / 1000;
}

export function formatTireSize(t: TireCustomSpec): string {
  return `${Math.round(t.widthMm)}/${Math.round(t.profilePct)} R${Math.round(t.rimIn)}`;
}

export function rpmFromSpeed(
  speedKmh: number,
  gearRatio: number,
  fd: number,
  wheelRadiusM: number
): number {
  const vMs = speedKmh / 3.6;
  return ((vMs / Math.max(0.15, wheelRadiusM)) * gearRatio * fd * 60) / TWO_PI;
}

export function speedFromRpm(
  rpm: number,
  gearRatio: number,
  fd: number,
  wheelRadiusM: number
): number {
  return (((rpm * TWO_PI) / 60 / (gearRatio * fd)) * wheelRadiusM) * 3.6;
}

export function dragForceN(
  speedKmh: number,
  massKg: number,
  opts?: { cd?: number; frontalArea?: number; airDensity?: number }
): number {
  const v = Math.abs(speedKmh) / 3.6;
  const cd = opts?.cd ?? ENGINE_CONSTANTS.cdStock;
  const area = opts?.frontalArea ?? ENGINE_CONSTANTS.frontalAreaM2;
  const rho = opts?.airDensity ?? ENGINE_CONSTANTS.airDensitySeaLevel;
  const rolling = ENGINE_CONSTANTS.crr * massKg * 9.81 * (1 + v / 80);
  const aero = 0.5 * rho * cd * area * v * v;
  return rolling + aero;
}

export interface DrivetrainParams {
  mass: number;
  gearboxRatios: number[];
  fd: number;
  wheelRadius: number;
  cd: number;
  frontalArea: number;
  airDensity: number;
  road?: RoadSurface;
  gearboxType?: 'mt' | 'at';
  torqueRatio?: number;
  converterStall?: number;
}

export function drivetrainEfficiency(gearboxType?: 'mt' | 'at'): number {
  return gearboxType === 'at' ? 0.805 : ENGINE_CONSTANTS.drivetrainEff;
}

export function calcWhpCurve(
  vsh: { rpm: number; powerHp: number }[],
  gearboxType?: 'mt' | 'at'
): { rpm: number; whp: number }[] {
  const eff = drivetrainEfficiency(gearboxType);
  return vsh.map((p) => ({
    rpm: p.rpm,
    whp: Math.round(p.powerHp * eff * 10) / 10,
  }));
}

export function calcCruiseRpmAt100(
  gears: number[],
  fd: number,
  wheelRadiusM: number
): number {
  const topGear = gears[gears.length - 1] ?? 1;
  return Math.round(rpmFromSpeed(100, topGear, fd, wheelRadiusM));
}

export function calcMaxSpeedKmh(model: EngineModel, p: DrivetrainParams): number {
  const eff = drivetrainEfficiency(p.gearboxType);
  let best = 0;
  for (const ratio of p.gearboxRatios) {
    const vRedline = speedFromRpm(model.redline, ratio, p.fd, p.wheelRadius);
    let lo = 10;
    let hi = Math.min(260, vRedline);
    for (let iter = 0; iter < 30; iter += 1) {
      const mid = (lo + hi) / 2;
      const rpm = rpmFromSpeed(mid, ratio, p.fd, p.wheelRadius);
      const tq = model.netTorque(rpm, 1, 85, model.mbt(rpm, 100));
      const fWheel = (tq * ratio * p.fd * eff) / p.wheelRadius;
      const fDrag = dragForceN(mid, p.mass, p);
      if (fWheel > fDrag) lo = mid;
      else hi = mid;
    }
    if (lo > best) best = lo;
  }
  return Math.round(best);
}

export interface AccelProfilePoint {
  t: number;
  kmh: number;
  gear: number;
}

export interface AccelProfileResult {
  points: AccelProfilePoint[];
  t060: number | null;
  t0100: number | null;
  t0140: number | null;
}

/**
 * Computes deterministic acceleration curve 0-140 km/h with rotational drivetrain inertia,
 * tire traction limit, MT upshift torque cut vs AT hydraulic torque converter multiplication,
 * returning sampled curve points + exact 0-60 / 0-100 / 0-140 sprint times.
 */
export function simulateAccelProfile(
  model: EngineModel,
  p: DrivetrainParams,
  maxSimSec = 42
): AccelProfileResult {
  const dt = 0.01;
  const ratios = p.gearboxRatios;
  if (ratios.length === 0) {
    return { points: [{ t: 0, kmh: 0, gear: 1 }], t060: null, t0100: null, t0140: null };
  }

  const isAt = p.gearboxType === 'at';
  const eff = drivetrainEfficiency(p.gearboxType);
  const stallRpm = p.converterStall ?? 2100;
  const torqueRatio = p.torqueRatio ?? 1.85;
  const mu = ROAD_FRICTION[p.road ?? 'dry'];
  const weightShiftRear = clamp(
    (0.45 * ENGINE_CONSTANTS.curbMassKg + 0.85 * Math.max(0, p.mass - ENGINE_CONSTANTS.curbMassKg)) / p.mass,
    0.38,
    0.62
  );

  let v = 0.25;
  let t = isAt ? 0.18 : 0.32;
  let gearIdx = 0;
  let t060: number | null = null;
  let t0100: number | null = null;
  let t0140: number | null = null;

  const points: AccelProfilePoint[] = [{ t: 0, kmh: 0, gear: 1 }];
  let nextSampleT = 0.25;
  let stalled = false;

  while (t < maxSimSec && v * 3.6 < 142) {
    let ratio = ratios[gearIdx];
    let rpm = rpmFromSpeed(v * 3.6, ratio, p.fd, p.wheelRadius);

    // Upshift slightly before redline (or when next gear still accelerates cleanly)
    const shiftFrac = isAt ? 0.93 : 0.96;
    if (rpm >= model.redline * shiftFrac && gearIdx < ratios.length - 1) {
      points.push({ t: Math.round(t * 100) / 100, kmh: Math.round(v * 36) / 10, gear: gearIdx + 1 });
      gearIdx += 1;
      // Hydraulic shift is faster (~0.20 s) and carries mild load; manual H-pattern has ~0.36 s cut
      t += isAt ? 0.2 : 0.36;
      ratio = ratios[gearIdx];
      rpm = rpmFromSpeed(v * 3.6, ratio, p.fd, p.wheelRadius);
      points.push({ t: Math.round(t * 100) / 100, kmh: Math.round(v * 36) / 10, gear: gearIdx + 1 });
    }

    if (rpm > model.redline * 1.03 && gearIdx === ratios.length - 1) {
      break;
    }

    let activeRpm = Math.max(isAt ? stallRpm * 0.92 : 1850, rpm);
    let tcMul = 1;
    if (isAt && rpm < stallRpm) {
      const slip = clamp(1 - rpm / stallRpm, 0, 1);
      tcMul = 1 + (torqueRatio - 1) * slip * 0.65;
      activeRpm = Math.max(activeRpm, stallRpm * (0.85 + 0.15 * (1 - slip)));
    }

    const tq = Math.max(0, model.netTorque(activeRpm, 1, 85, model.mbt(activeRpm, 100))) * tcMul;
    const fRaw = (tq * ratio * p.fd * eff) / p.wheelRadius;
    const fTracCap = mu * p.mass * weightShiftRear * 9.81 * 1.14;
    const fDrive = Math.min(fRaw, fTracCap);
    const fDrag = dragForceN(v * 3.6, p.mass, p);
    const fNet = fDrive - fDrag;

    if (fNet <= 4 && v > 15) {
      stalled = true;
      break;
    }

    const totalRatio = ratio * p.fd;
    const effMass =
      p.mass + (model.inertia * totalRatio * totalRatio) / (p.wheelRadius * p.wheelRadius * eff) + 42;

    v += (fNet / effMass) * dt;
    t += dt;

    const kmh = v * 3.6;
    if (t060 === null && kmh >= 60) t060 = Math.round(t * 10) / 10;
    if (t0100 === null && kmh >= 100) t0100 = Math.round(t * 10) / 10;
    if (t0140 === null && kmh >= 140) t0140 = Math.round(t * 10) / 10;

    if (t >= nextSampleT) {
      points.push({ t: Math.round(t * 100) / 100, kmh: Math.round(kmh * 10) / 10, gear: gearIdx + 1 });
      nextSampleT += 0.25;
    }
    if (stalled) break;
  }

  const finalKmh = Math.round(v * 36) / 10;
  const lastPt = points[points.length - 1];
  if (!lastPt || Math.abs(lastPt.t - t) > 0.05) {
    points.push({ t: Math.round(t * 100) / 100, kmh: finalKmh, gear: gearIdx + 1 });
  }

  return { points, t060, t0100, t0140 };
}

/**
 * Computes theoretical 0-100 km/h sprint time using fixed-step integration
 * with reflected rotational drivetrain inertia, tire traction limit, and realistic
 * launch + upshift transient — aligning theoretical estimates with live sim runs.
 */
export function calcAccel0100(model: EngineModel, p: DrivetrainParams): number | null {
  return simulateAccelProfile(model, p, 60).t0100;
}

export interface FuelEconomyEstimate {
  highway90L100: number;
  cityL100: number;
}

export function estimateFuelConsumption(
  model: EngineModel,
  p: DrivetrainParams
): FuelEconomyEstimate {
  const topGear = p.gearboxRatios[p.gearboxRatios.length - 1] ?? 1;
  const isAt = p.gearboxType === 'at';
  // At steady 90 km/h lockup in O/D keeps highway AT efficiency reasonably close to MT (~0.83 vs 0.86)
  const hwyEff = isAt ? 0.83 : ENGINE_CONSTANTS.drivetrainEff;

  const fDrag90 = dragForceN(90, p.mass, p);
  const wheelPowerKw = (fDrag90 * (90 / 3.6)) / 1000;
  const reqEngKw = wheelPowerKw / hwyEff;

  const rpm90 = rpmFromSpeed(90, topGear, p.fd, p.wheelRadius);
  const crFactor = Math.pow(8.8 / clamp(model.compression, 6.5, 12.0), 0.35);
  const rpmPenalty = 1 + Math.max(0, rpm90 - 2900) * 0.000085;
  const ind = model.cfg.induction ?? 'carb';
  const isTwinCarb = ind === 'carb' && Boolean(model.cfg.tuning.twinCarb);
  const carbPenalty =
    ind === 'injector'
      ? 0.9
      : isTwinCarb
        ? 1.08
        : ind === 'itb'
          ? 1.07
          : model.cfg.carbId === 'solex21073' || model.cfg.carbId === 'solex21041'
            ? 0.96
            : 1.02;
  const camPenalty = 1 + Math.max(0, (model.camDuration ?? 260) - 265) * 0.0022;

  // BSFC baseline ~ 250 g/kWh; gasoline density ~ 0.745 kg/L; plus displacement pumping/idle floor
  const bsfcGKwh = 250 * crFactor * rpmPenalty * carbPenalty * camPenalty;
  const tractiveL100 = (((reqEngKw * bsfcGKwh) / 745) / 90) * 100;
  const displacementBaseL100 = model.displacementL * 1.15;
  const highway90L100 = Math.round((tractiveL100 + displacementBaseL100) * 10) / 10;

  // City cycle adds acceleration inertia (mass), stop-go idling, cold enrichment, and AT converter slip
  const massFactor = p.mass / 1120;
  const cityAtFactor = isAt ? 1.17 : 1.0;
  const cityBase = (7.2 + model.displacementL * 2.15) * massFactor * crFactor * carbPenalty * camPenalty * cityAtFactor;
  const cityL100 = Math.round(Math.max(highway90L100 + 1.8, cityBase) * 10) / 10;

  return { highway90L100, cityL100 };
}

export function calcBrakeHydraulics(masterCylId: string) {
  const mc = MASTER_CYLINDERS.find((m) => m.id === masterCylId) ?? MASTER_CYLINDERS[2];
  const frontAreaCm2 = 4 * (Math.PI * 1.7 * 1.7 + Math.PI * 1.9 * 1.9);
  const rearAreaCm2 = 2 * (Math.PI * 1.125 * 1.125);
  const gapVolumeCm3 = (frontAreaCm2 + rearAreaCm2) * 0.03;
  const effVolumeCm3 = gapVolumeCm3 + 0.7;
  const mcAreaCm2 = Math.PI * Math.pow(mc.diameterMm / 20, 2);
  const pedalTravelMm = (effVolumeCm3 / mcAreaCm2) * 5.7 * 10;
  const frontReq = frontAreaCm2 * 0.03 + 0.7 * 0.64;
  const failed = mcAreaCm2 * (mc.firstChamberStrokeMm / 10) * 0.55 < frontReq;
  const message = failed
    ? 'ОШИБКА: Провал педали! Объёма первой камеры не хватает для 4-поршневых суппортов (ход > 110 мм).'
    : pedalTravelMm <= 42
      ? `Ход педали ${Math.round(pedalTravelMm)} мм — короткая информативная педаль.`
      : pedalTravelMm <= 56
        ? `Ход педали ${Math.round(pedalTravelMm)} мм — нормативный ход для города.`
        : `Ход педали ${Math.round(pedalTravelMm)} мм — великоват, лучше ГТЦ большего диаметра.`;

  return {
    mc,
    frontAreaCm2,
    rearAreaCm2,
    pedalTravelMm,
    failed,
    message,
  };
}

export function getSuspDropInfo(id: string) {
  return SUSP_DROPS.find((s) => s.id === id) ?? SUSP_DROPS[0];
}
