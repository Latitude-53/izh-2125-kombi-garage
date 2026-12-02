import {
  CARB_OPTIONS,
  COOLING_OPTIONS,
  DEFAULT_VEHICLE_CONFIG,
  ENGINE_CONSTANTS,
  EXHAUST_OPTIONS,
  FUEL_LABELS,
  FUEL_RON,
  GEARBOX_OPTIONS,
  HEAD_OPTIONS,
  TIRE_OPTIONS,
  normalizeEngineConfig,
  sanitizeConfig,
} from './catalog';
import {
  calcBrakeHydraulics,
  calcCruiseRpmAt100,
  calcMaxSpeedKmh,
  calcWhpCurve,
  drivetrainEfficiency,
  estimateFuelConsumption,
  getSuspDropInfo,
  simulateAccelProfile,
  tireRadiusFromSpec,
  type AccelProfileResult,
  type FuelEconomyEstimate,
} from './drivetrainMath';
import { checkCompatibility, createEngineModel } from './engineModel';
import type {
  CompareSnapshot,
  EngineConfig,
  EngineModel,
  GearboxSpec,
  VehicleConfig,
  WotPoint,
} from './types';

export function formatInductionLabel(engine: EngineConfig): string {
  const ind = engine.induction ?? 'carb';
  if (ind === 'itb') return `4 дросселя (ITB Ø${engine.throttleMm ?? 54} мм)`;
  if (ind === 'injector') return 'Инжектор / ресивер';
  if (engine.tuning?.twinCarb) return '2× горизонтальные Weber/Dellorto';
  const carbShort = CARB_OPTIONS.find((c) => c.id === engine.carbId)?.short ?? engine.carbId;
  return `Карбюратор (${carbShort})`;
}

export function shortInductionLabel(engine: EngineConfig): string {
  const ind = engine.induction ?? 'carb';
  if (ind === 'itb') return `ITB Ø${engine.throttleMm ?? 54}`;
  if (ind === 'injector') return 'Инжектор';
  if (engine.tuning?.twinCarb) return '2× Weber/Dellorto';
  return CARB_OPTIONS.find((c) => c.id === engine.carbId)?.short ?? engine.carbId;
}

export interface DerivedCompareAnalysis {
  id: number;
  label: string;
  color: string;
  hidden: boolean;
  redline: number;
  config: VehicleConfig;
  gearbox: GearboxSpec;
  isAt: boolean;
  gears: number[];
  fd: number;
  wheelRadius: number;
  massKg: number;
  cd: number;
  dispCc: number;
  compression: number;
  powerHp: number;
  powerRpm: number;
  peakWhp: number;
  torqueNm: number;
  torqueRpm: number;
  vsh: WotPoint[];
  whpCurve: { rpm: number; whp: number }[];
  accel: AccelProfileResult;
  t060: number | null;
  t0100: number | null;
  maxSpeedKmh: number;
  cruiseRpm100: number;
  fuel: FuelEconomyEstimate;
  fuelRon: number;
  fuelLabel: string;
  brakeDiag: ReturnType<typeof calcBrakeHydraulics>;
  dropDiag: ReturnType<typeof getSuspDropInfo>;
}

function resolveGearboxForSnapshot(
  setup: VehicleConfig,
  snap?: Partial<CompareSnapshot>
): GearboxSpec {
  const fromId = GEARBOX_OPTIONS.find((g) => g.id === setup.gearboxId);
  if (fromId) {
    return fromId.id === 'custom' ? { ...fromId, gears: [...setup.customGears] } : fromId;
  }
  const short = snap?.metrics?.gearboxShort;
  if (short) {
    const byShort = GEARBOX_OPTIONS.find((g) => g.short === short);
    if (byShort) return byShort;
  }
  return GEARBOX_OPTIONS[0];
}

export function buildDerivedAnalysisFromConfig(
  cfg: VehicleConfig,
  opts: {
    id: number;
    label: string;
    color: string;
    hidden?: boolean;
    ambientC?: number;
    altitudeM?: number;
    model?: EngineModel;
  }
): DerivedCompareAnalysis {
  const ambientC = opts.ambientC ?? 18;
  const altitudeM = opts.altitudeM ?? 0;
  const model = opts.model ?? createEngineModel(cfg.engine, { ambientC, altitudeM });
  const spec = model.spec();
  const gearbox = resolveGearboxForSnapshot(cfg);
  const gears = gearbox.id === 'custom' ? cfg.customGears : gearbox.gears;
  const wheelRadius = cfg.tireCustom
    ? tireRadiusFromSpec(cfg.tireCustom)
    : (TIRE_OPTIONS.find((t) => t.id === cfg.tireId)?.radius ?? 0.283);
  const isAt = gearbox.type === 'at';
  const massKg = ENGINE_CONSTANTS.curbMassKg + cfg.payload;

  const driveParams = {
    mass: massKg,
    gearboxRatios: gears,
    fd: cfg.fd,
    wheelRadius,
    cd: cfg.cd,
    frontalArea: cfg.frontalArea,
    airDensity: model.airDensity,
    road: 'dry' as const,
    gearboxType: gearbox.type,
    torqueRatio: gearbox.torqueRatio,
    converterStall: gearbox.converterStall,
  };

  const vsh = model.wotCurve(100);
  const whpCurve = calcWhpCurve(vsh, gearbox.type);
  const peakWhp = Math.round(spec.peakPowerHp * drivetrainEfficiency(gearbox.type));
  const accel = simulateAccelProfile(model, driveParams);
  const maxSpeedKmh = calcMaxSpeedKmh(model, driveParams);
  const cruiseRpm100 = calcCruiseRpmAt100(gears, cfg.fd, wheelRadius);
  const fuel = estimateFuelConsumption(model, driveParams);

  return {
    id: opts.id,
    label: opts.label,
    color: opts.color,
    hidden: Boolean(opts.hidden),
    redline: spec.redline,
    config: cfg,
    gearbox,
    isAt,
    gears: [...gears],
    fd: cfg.fd,
    wheelRadius,
    massKg,
    cd: cfg.cd,
    dispCc: Math.round(spec.displacementL * 1000),
    compression: spec.compression,
    powerHp: Math.round(spec.peakPowerHp),
    powerRpm: spec.peakPowerRpm,
    peakWhp,
    torqueNm: Math.round(spec.peakTorqueNm),
    torqueRpm: spec.peakTorqueRpm,
    vsh,
    whpCurve,
    accel,
    t060: accel.t060,
    t0100: accel.t0100,
    maxSpeedKmh,
    cruiseRpm100,
    fuel,
    fuelRon: FUEL_RON[cfg.fuel],
    fuelLabel: FUEL_LABELS[cfg.fuel],
    brakeDiag: calcBrakeHydraulics(cfg.masterCyl),
    dropDiag: getSuspDropInfo(cfg.suspDrop),
  };
}

export function deriveSnapshotAnalysis(
  snap: CompareSnapshot,
  ambientC = 18,
  altitudeM = 0
): DerivedCompareAnalysis {
  const sanitized = sanitizeConfig(snap.setup);
  const mergedCfg: VehicleConfig = {
    ...DEFAULT_VEHICLE_CONFIG,
    ...sanitized,
    engine: normalizeEngineConfig({
      ...DEFAULT_VEHICLE_CONFIG.engine,
      ...(sanitized.engine ?? {}),
    }),
    fd: sanitized.fd ?? snap.gearing.fd ?? snap.metrics.fd ?? DEFAULT_VEHICLE_CONFIG.fd,
    payload: sanitized.payload ?? snap.metrics.payloadKg ?? DEFAULT_VEHICLE_CONFIG.payload,
    cd: sanitized.cd ?? snap.metrics.cd ?? DEFAULT_VEHICLE_CONFIG.cd,
    frontalArea: sanitized.frontalArea ?? snap.metrics.frontalArea ?? DEFAULT_VEHICLE_CONFIG.frontalArea,
  };

  const gearbox = resolveGearboxForSnapshot(mergedCfg, snap);
  mergedCfg.gearboxId = gearbox.id;
  if (gearbox.id === 'custom') {
    mergedCfg.customGears = [...snap.gearing.gears];
  }

  const derived = buildDerivedAnalysisFromConfig(mergedCfg, {
    id: snap.id,
    label: snap.label,
    color: snap.color,
    hidden: snap.hidden,
    ambientC,
    altitudeM,
  });

  // Recompute engine curves from normalized setup when available so physics updates apply consistently;
  // only fall back to recorded vsh/metrics for legacy snapshots lacking full engine setup.
  const hasEngineSetup = Boolean(snap.setup?.engine);
  const gears = snap.gearing.gears.length > 0 ? snap.gearing.gears : derived.gears;
  const fd = snap.gearing.fd || derived.fd;
  const isLegacyUnloaded14 =
    !sanitized.tireCustom &&
    mergedCfg.tireId === '175_70_14' &&
    Math.abs((snap.gearing.wheelRadius ?? 0) - 0.3005) < 0.001;
  const wheelRadius = isLegacyUnloaded14
    ? derived.wheelRadius
    : snap.gearing.wheelRadius || derived.wheelRadius;
  const vsh = hasEngineSetup ? derived.vsh : (snap.vsh.length >= 2 ? snap.vsh : derived.vsh);
  const whpCurve = calcWhpCurve(vsh, gearbox.type);
  const powerHp = hasEngineSetup ? derived.powerHp : (snap.metrics.powerHp || derived.powerHp);
  const peakWhp = Math.round(powerHp * drivetrainEfficiency(gearbox.type));

  return {
    ...derived,
    redline: hasEngineSetup ? derived.redline : (snap.redline || derived.redline),
    gears,
    fd,
    wheelRadius,
    vsh,
    whpCurve,
    powerHp,
    powerRpm: hasEngineSetup ? derived.powerRpm : (snap.metrics.powerRpm || derived.powerRpm),
    peakWhp,
    torqueNm: hasEngineSetup ? derived.torqueNm : (snap.metrics.torqueNm || derived.torqueNm),
    torqueRpm: hasEngineSetup ? derived.torqueRpm : (snap.metrics.torqueRpm || derived.torqueRpm),
    dispCc: hasEngineSetup ? derived.dispCc : (snap.metrics.dispCc || derived.dispCc),
    compression: hasEngineSetup ? derived.compression : (snap.metrics.compression || derived.compression),
    cruiseRpm100: calcCruiseRpmAt100(gears, fd, wheelRadius),
  };
}

export interface ComparisonFactorItem {
  category: string;
  headline: string;
  detail: string;
  tone: 'pos' | 'warn' | 'neutral';
}

export interface ComparisonReport {
  baselineLabel: string;
  targetLabel: string;
  sameConfig: boolean;
  factors: ComparisonFactorItem[];
}

function fmtSigned(val: number, decimals = 0, unit = ''): string {
  const rounded = decimals === 0 ? Math.round(val) : Number(val.toFixed(decimals));
  const prefix = rounded > 0 ? '+' : '';
  return `${prefix}${decimals === 0 ? rounded : rounded.toFixed(decimals)}${unit ? ` ${unit}` : ''}`;
}

function comparisonContrastScore(
  base: DerivedCompareAnalysis,
  cand: DerivedCompareAnalysis
): number {
  const eb = base.config.engine;
  const ec = cand.config.engine;
  return (
    Math.abs(cand.dispCc - base.dispCc) +
    Math.abs(cand.powerHp - base.powerHp) * 14 +
    Math.abs(cand.peakWhp - base.peakWhp) * 10 +
    (cand.gearbox.id !== base.gearbox.id ? 260 : 0) +
    Math.abs(cand.cruiseRpm100 - base.cruiseRpm100) * 0.25 +
    Math.abs(cand.fd - base.fd) * 200 +
    (shortInductionLabel(ec) !== shortInductionLabel(eb) ? 90 : 0) +
    (ec.headId !== eb.headId ? 60 : 0) +
    (ec.exhaust !== eb.exhaust ? 40 : 0) +
    Math.abs(ec.camDuration - eb.camDuration) +
    (ec.tuning.lightPistons !== eb.tuning.lightPistons || ec.tuning.lightFlywheel !== eb.tuning.lightFlywheel ? 30 : 0)
  );
}

/**
 * Picks the most informative comparison target vs `baseline`.
 * Respects `preferredId` if it points to a non-baseline build; otherwise chooses
 * the build with the largest meaningful engineering/drivetrain contrast.
 */
export function pickSmartComparisonTarget(
  builds: DerivedCompareAnalysis[],
  baseline: DerivedCompareAnalysis,
  preferredId?: number | null
): DerivedCompareAnalysis {
  if (builds.length === 0) return baseline;
  const others = builds.filter((d) => d.id !== baseline.id);
  if (others.length === 0) return baseline;

  if (preferredId != null) {
    const explicit = others.find((d) => d.id === preferredId);
    if (explicit) return explicit;
  }

  let best = others[0];
  let bestScore = -1;
  for (const cand of others) {
    const score = comparisonContrastScore(baseline, cand);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/**
 * Picks up to `limit` distinct non-baseline builds ordered by usefulness for PDF reports,
 * ensuring identical stock trims are skipped when genuinely modified builds exist.
 */
export function pickDistinctComparisonTargets(
  builds: DerivedCompareAnalysis[],
  baseline: DerivedCompareAnalysis,
  preferredTarget?: DerivedCompareAnalysis | null,
  limit = 2
): { targets: DerivedCompareAnalysis[]; identicalLabels: string[] } {
  const others = builds.filter((d) => d.id !== baseline.id);
  if (others.length === 0) return { targets: [], identicalLabels: [] };

  const identicalLabels: string[] = [];
  const distinct: DerivedCompareAnalysis[] = [];
  for (const cand of others) {
    const rep = buildComparisonAnalysis(baseline, cand);
    if (rep.sameConfig) {
      identicalLabels.push(cand.label);
    } else {
      distinct.push(cand);
    }
  }

  if (distinct.length === 0) {
    return { targets: [others[0]], identicalLabels: [] };
  }

  const ordered = [...distinct].sort(
    (a, b) => comparisonContrastScore(baseline, b) - comparisonContrastScore(baseline, a)
  );
  if (preferredTarget && distinct.some((d) => d.id === preferredTarget.id)) {
    const idx = ordered.findIndex((d) => d.id === preferredTarget.id);
    if (idx > 0) {
      const [item] = ordered.splice(idx, 1);
      ordered.unshift(item);
    }
  }

  return {
    targets: ordered.slice(0, limit),
    identicalLabels,
  };
}

export function buildComparisonAnalysis(
  base: DerivedCompareAnalysis,
  target: DerivedCompareAnalysis
): ComparisonReport {
  const e1 = base.config.engine;
  const e2 = target.config.engine;
  const sameConfig =
    base.id === target.id ||
    (base.dispCc === target.dispCc &&
      base.powerHp === target.powerHp &&
      base.torqueNm === target.torqueNm &&
      base.redline === target.redline &&
      Math.abs(base.compression - target.compression) < 0.02 &&
      e1.headId === e2.headId &&
      e1.induction === e2.induction &&
      (e1.carbId === e2.carbId ||
        ((e1.carbId === 'k126n' || e1.carbId === 'daaz2140') &&
          (e2.carbId === 'k126n' || e2.carbId === 'daaz2140'))) &&
      e1.tuning.twinCarb === e2.tuning.twinCarb &&
      (e1.throttleMm ?? 54) === (e2.throttleMm ?? 54) &&
      e1.exhaust === e2.exhaust &&
      e1.exhaustMm === e2.exhaustMm &&
      e1.camDuration === e2.camDuration &&
      Math.abs(e1.camLift - e2.camLift) < 0.05 &&
      e1.camPhaseShift === e2.camPhaseShift &&
      e1.tuning.lightPistons === e2.tuning.lightPistons &&
      e1.tuning.lightFlywheel === e2.tuning.lightFlywheel &&
      e1.coolingLevel === e2.coolingLevel &&
      base.gearbox.id === target.gearbox.id &&
      Math.abs(base.fd - target.fd) < 0.005 &&
      Math.abs(base.wheelRadius - target.wheelRadius) < 0.002 &&
      base.config.suspDrop === target.config.suspDrop &&
      base.config.masterCyl === target.config.masterCyl &&
      base.config.fuel === target.config.fuel &&
      base.config.payload === target.config.payload &&
      Math.abs(base.cd - target.cd) < 0.005);

  const dHp = target.powerHp - base.powerHp;
  const dWhp = target.peakWhp - base.peakWhp;
  const dTq = target.torqueNm - base.torqueNm;
  const dCc = target.dispCc - base.dispCc;
  const dCr = target.compression - base.compression;

  const baseHead = HEAD_OPTIONS.find((h) => h.id === e1.headId)?.short ?? 'ГБЦ-412';
  const targHead = HEAD_OPTIONS.find((h) => h.id === e2.headId)?.short ?? 'ГБЦ-412';
  const baseInd = shortInductionLabel(e1);
  const targInd = shortInductionLabel(e2);
  const baseExh = EXHAUST_OPTIONS.find((x) => x.id === e1.exhaust)?.short ?? e1.exhaust;
  const targExh = EXHAUST_OPTIONS.find((x) => x.id === e2.exhaust)?.short ?? e2.exhaust;
  const baseCool = COOLING_OPTIONS.find((c) => c.id === (e1.coolingLevel ?? 0))?.short ?? 'Сток';
  const targCool = COOLING_OPTIONS.find((c) => c.id === (e2.coolingLevel ?? 0))?.short ?? 'Сток';

  const engineHeadline =
    dHp === 0 && dTq === 0 && dWhp === 0
      ? `Отдача идентична (${target.powerHp} л.с. / ${target.peakWhp} WHP)`
      : dHp === 0 && dTq === 0
        ? `Маховик равен (${target.powerHp} л.с.), на колёсах ${fmtSigned(dWhp, 0, 'WHP')}`
        : `${fmtSigned(dHp, 0, 'л.с.')} маховик · ${fmtSigned(dWhp, 0, 'WHP')} на колёсах · ${fmtSigned(dTq, 0, 'Н·м')}`;

  const engineNotes: string[] = [];
  if (dCc !== 0) engineNotes.push(`объём ${base.dispCc}→${target.dispCc} см³ (${fmtSigned(dCc)})`);
  if (Math.abs(dCr) >= 0.05) {
    engineNotes.push(`СЖ ${base.compression.toFixed(2)}→${target.compression.toFixed(2)}:1 (${fmtSigned(dCr, 2)})`);
  }
  if (baseHead !== targHead) engineNotes.push(`${baseHead}→${targHead}`);
  if (baseInd !== targInd) engineNotes.push(`питание ${baseInd}→${targInd}`);
  if (e1.exhaust !== e2.exhaust || e1.exhaustMm !== e2.exhaustMm) {
    engineNotes.push(`выпуск ${baseExh} Ø${e1.exhaustMm}→${targExh} Ø${e2.exhaustMm}`);
  }
  if (e1.camDuration !== e2.camDuration || Math.abs(e1.camLift - e2.camLift) >= 0.1 || e1.camPhaseShift !== e2.camPhaseShift) {
    engineNotes.push(`вал ${e1.camDuration}°/${e1.camLift.toFixed(1)}мм→${e2.camDuration}°/${e2.camLift.toFixed(1)}мм`);
  }
  if (e1.tuning.lightPistons !== e2.tuning.lightPistons) {
    engineNotes.push(e2.tuning.lightPistons ? 'кованые поршни' : 'литые поршни');
  }
  if (e1.tuning.lightFlywheel !== e2.tuning.lightFlywheel) {
    engineNotes.push(e2.tuning.lightFlywheel ? 'лёгкий маховик' : 'штатный маховик');
  }
  if ((e1.coolingLevel ?? 0) !== (e2.coolingLevel ?? 0)) {
    engineNotes.push(`охлаждение ${baseCool}→${targCool}`);
  }
  if (base.redline !== target.redline) {
    engineNotes.push(`отсечка ${base.redline}→${target.redline}`);
  }
  if (engineNotes.length === 0) {
    engineNotes.push(`одинаковое железо УЗАМ (${target.dispCc} см³, ${target.compression.toFixed(2)}:1, ${targInd})`);
  }

  // 2. Drivetrain & Gearing factor
  const dCruise = target.cruiseRpm100 - base.cruiseRpm100;
  const d0100 =
    base.t0100 !== null && target.t0100 !== null ? target.t0100 - base.t0100 : null;
  const d060 =
    base.t060 !== null && target.t060 !== null ? target.t060 - base.t060 : null;
  const dVmax = target.maxSpeedKmh - base.maxSpeedKmh;

  const driveHeadlineParts: string[] = [];
  if (dCruise !== 0) driveHeadlineParts.push(`крейсер @100: ${fmtSigned(dCruise, 0, 'об/м')}`);
  if (d0100 !== null && Math.abs(d0100) >= 0.1) driveHeadlineParts.push(`0–100: ${fmtSigned(d0100, 1, 'с')}`);
  if (dVmax !== 0) driveHeadlineParts.push(`Vmax: ${fmtSigned(dVmax, 0, 'км/ч')}`);
  const driveHeadline =
    driveHeadlineParts.length > 0
      ? driveHeadlineParts.join(' · ')
      : `Трансмиссия без изменений (${target.cruiseRpm100} об/м @100)`;

  const driveNotes: string[] = [
    `КПП: ${base.gearbox.short} → ${target.gearbox.short}`,
    `ГП: ${base.fd.toFixed(2)} → ${target.fd.toFixed(2)}`,
  ];
  if (d060 !== null && Math.abs(d060) >= 0.1) {
    driveNotes.push(`город 0–60: ${fmtSigned(d060, 1, 'с')}`);
  }
  if (target.isAt && !base.isAt) {
    const mtEqWhp = Math.round(target.powerHp * 0.86);
    driveNotes.push(
      `гидротрансформатор «съедает» ~5–6% WHP (${target.peakWhp} vs ${mtEqWhp} на МКПП при ${target.powerHp} л.с.), но сглаживает старт и даёт длинный O/D 0.705`
    );
  } else if (!target.isAt && base.isAt) {
    driveNotes.push('переход на МКПП возвращает ~5–6% КПД на колёса и жёсткую связь с мотором');
  }

  // 3. Chassis, Brakes & Aero
  const dClearance = target.dropDiag.clearanceMm - base.dropDiag.clearanceMm;
  const dMass = target.massKg - base.massKg;
  const dCd = target.cd - base.cd;
  const hasBrakeFail = target.brakeDiag.failed;
  const hasUjointWarn = 'warn' in target.dropDiag;

  const chassisHeadline = hasBrakeFail
    ? `РИСК: провал педали тормоза (ГТЦ ${target.brakeDiag.mc.diameterMm} мм)`
    : hasUjointWarn
      ? `Вибрация кардана: крестовина ${target.dropDiag.ujointDeg}° (нужен клин)`
      : `Клиренс ${target.dropDiag.clearanceMm} мм (${fmtSigned(dClearance, 0, 'мм')}) · ГТЦ норма`;

  const chassisNotes: string[] = [
    `тормоза: ход педали ${Math.round(target.brakeDiag.pedalTravelMm)} мм (${target.brakeDiag.failed ? 'провал!' : 'OK'})`,
    `крестовина: ${target.dropDiag.ujointDeg}°`,
  ];
  if (dMass !== 0) chassisNotes.push(`масса ${fmtSigned(dMass, 0, 'кг')}`);
  if (Math.abs(dCd) >= 0.005) chassisNotes.push(`Cx ${base.cd.toFixed(2)}→${target.cd.toFixed(2)}`);

  // 4. Economy & Swap Complexity
  const dFuelHwy = target.fuel.highway90L100 - base.fuel.highway90L100;
  const dFuelCity = target.fuel.cityL100 - base.fuel.cityL100;

  let complexity = 'Заводская (болт-он)';
  let complexityTone: ComparisonFactorItem['tone'] = 'pos';
  const issues = checkCompatibility(target.config.engine, createEngineModel(target.config.engine).spec(), target.config.fuel, {
    gearboxId: target.gearbox.id,
    gearboxType: target.gearbox.type,
  });
  const hasErr = issues.some((i) => i.level === 'err') || hasBrakeFail;

  const hasTwinCarb = target.config.engine.induction === 'carb' && target.config.engine.tuning.twinCarb;
  if (target.gearbox.id === 'sierra_type9_5' || target.gearbox.id === 'getrag_240' || target.config.engine.induction === 'itb') {
    complexity = 'Высокая: переходная плита / резка тоннеля / перенастройка';
    complexityTone = hasErr ? 'warn' : 'neutral';
  } else if (target.gearbox.id === 'aisin_a42dl') {
    complexity = 'Высокая: планшайба, маховик-драйвплейт, масляный радиатор АКПП';
    complexityTone = issues.some((i) => i.level === 'warn' || i.level === 'err') ? 'warn' : 'neutral';
  } else if (hasTwinCarb) {
    complexity = 'Высокая: горизонтальный коллектор и синхронизация 2× Weber/Dellorto';
    complexityTone = hasErr ? 'warn' : 'neutral';
  } else if (target.gearbox.id !== 'izh2125_4' || target.dispCc > 1550) {
    complexity = 'Средняя: расточка/колено под 1.7, колокол/кардан под 5-ст';
    complexityTone = hasErr ? 'warn' : 'pos';
  } else if (hasErr) {
    complexity = 'Требует доработки (есть критические ошибки совместимости)';
    complexityTone = 'warn';
  }

  const econHeadline = `Трасса 90: ${target.fuel.highway90L100.toFixed(1)} л (${fmtSigned(dFuelHwy, 1)}) · Город: ${target.fuel.cityL100.toFixed(1)} л (${fmtSigned(dFuelCity, 1)})`;
  const econDetail = `Топливо ${target.fuelLabel} · Сложность: ${complexity}`;

  return {
    baselineLabel: base.label,
    targetLabel: target.label,
    sameConfig,
    factors: [
      {
        category: '1. ДВС и сжатие',
        headline: engineHeadline,
        detail: engineNotes.join(' · '),
        tone: dHp > 0 ? 'pos' : dHp < 0 ? 'warn' : 'neutral',
      },
      {
        category: '2. КПП, ГП и тяга',
        headline: driveHeadline,
        detail: driveNotes.join(' · '),
        tone: d0100 !== null && d0100 < -0.3 ? 'pos' : dCruise < -300 ? 'pos' : 'neutral',
      },
      {
        category: '3. Ходовая и тормоза',
        headline: chassisHeadline,
        detail: chassisNotes.join(' · '),
        tone: hasBrakeFail || hasUjointWarn ? 'warn' : 'pos',
      },
      {
        category: '4. Расход и сложность свапа',
        headline: econHeadline,
        detail: econDetail,
        tone: complexityTone,
      },
    ],
  };
}
