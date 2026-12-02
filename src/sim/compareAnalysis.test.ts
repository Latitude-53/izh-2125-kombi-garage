import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_VEHICLE_CONFIG, GEARBOX_OPTIONS, SHOWROOM_PRESETS } from './catalog';
import {
  buildComparisonAnalysis,
  buildDerivedAnalysisFromConfig,
  deriveSnapshotAnalysis,
  pickDistinctComparisonTargets,
  pickSmartComparisonTarget,
} from './compareAnalysis';
import {
  calcCruiseRpmAt100,
  calcWhpCurve,
  estimateFuelConsumption,
  simulateAccelProfile,
} from './drivetrainMath';
import { createEngineModel } from './engineModel';
import type { CompareSnapshot, VehicleConfig } from './types';

function makeVehicleConfigFromShowroom(id: string): VehicleConfig {
  const preset = SHOWROOM_PRESETS.find((p) => p.id === id)!;
  return {
    ...DEFAULT_VEHICLE_CONFIG,
    ...preset.cfg,
    engine: {
      ...DEFAULT_VEHICLE_CONFIG.engine,
      ...(preset.cfg.engine ?? {}),
    },
    showroomId: preset.id,
  };
}

test('WHP accounts for hydraulic AT losses vs MT on equal 1.7L engine', () => {
  const gfunkCfg = makeVehicleConfigFromShowroom('gfunk');
  const caliCfg = makeVehicleConfigFromShowroom('cali');

  const gfunk = buildDerivedAnalysisFromConfig(gfunkCfg, {
    id: 1,
    label: 'gfunk',
    color: '#1d5c8f',
  });
  const cali = buildDerivedAnalysisFromConfig(caliCfg, {
    id: 2,
    label: 'cali',
    color: '#266b38',
  });

  assert.equal(gfunk.powerHp, cali.powerHp);
  assert.ok(gfunk.peakWhp > cali.peakWhp, `MT WHP (${gfunk.peakWhp}) should exceed AT WHP (${cali.peakWhp})`);
  assert.ok(gfunk.peakWhp >= 78 && gfunk.peakWhp <= 82);
  assert.ok(cali.peakWhp >= 73 && cali.peakWhp <= 77);

  const curveMt = calcWhpCurve(gfunk.vsh, 'mt');
  const curveAt = calcWhpCurve(cali.vsh, 'at');
  assert.ok(curveMt[curveMt.length - 1].whp > curveAt[curveAt.length - 1].whp);
});

test('Cruise RPM at 100 km/h and fuel economy reflect overdrive and AT converter physics', () => {
  const stockCfg = makeVehicleConfigFromShowroom('stock1982');
  const gfunkCfg = makeVehicleConfigFromShowroom('gfunk');
  const caliCfg = makeVehicleConfigFromShowroom('cali');

  const stock = buildDerivedAnalysisFromConfig(stockCfg, { id: 1, label: 'stock1982', color: '#b45309' });
  const gfunk = buildDerivedAnalysisFromConfig(gfunkCfg, { id: 2, label: 'gfunk', color: '#1d5c8f' });
  const cali = buildDerivedAnalysisFromConfig(caliCfg, { id: 3, label: 'cali', color: '#266b38' });

  assert.ok(stock.cruiseRpm100 > 3800 && stock.cruiseRpm100 < 4100, `stock cruise=${stock.cruiseRpm100}`);
  assert.ok(gfunk.cruiseRpm100 >= 3190 && gfunk.cruiseRpm100 <= 3220, `gfunk cruise=${gfunk.cruiseRpm100}`);
  assert.ok(cali.cruiseRpm100 >= 2740 && cali.cruiseRpm100 <= 2770, `cali cruise=${cali.cruiseRpm100}`);
  assert.ok(gfunk.cruiseRpm100 < stock.cruiseRpm100 - 700, `gfunk cruise=${gfunk.cruiseRpm100}`);
  assert.ok(cali.cruiseRpm100 < gfunk.cruiseRpm100 - 300, `cali cruise=${cali.cruiseRpm100}`);

  assert.equal(calcCruiseRpmAt100([3.494, 2.042, 1.334, 1], 4.22, 0.283), stock.cruiseRpm100);

  // Overdrive 5th + higher CR keeps G-Funk highway fuel below revving 4-speed stock
  assert.ok(gfunk.fuel.highway90L100 < stock.fuel.highway90L100);
  // AT converter increases urban stop-go fuel consumption vs MT on same 1.7L engine
  assert.ok(cali.fuel.cityL100 > gfunk.fuel.cityL100);

  const gb4 = GEARBOX_OPTIONS.find((g) => g.id === 'izh2125_4')!;
  const stockModel = createEngineModel(stockCfg.engine);
  const f = estimateFuelConsumption(stockModel, {
    mass: 1140,
    gearboxRatios: gb4.gears,
    fd: 4.22,
    wheelRadius: 0.283,
    cd: 0.47,
    frontalArea: 1.93,
    airDensity: 1.225,
    gearboxType: 'mt',
  });
  assert.ok(f.highway90L100 > 7 && f.highway90L100 < 11);
  assert.ok(f.cityL100 > f.highway90L100);
});

test('0-140 accel profile produces valid points, 0-60 < 0-100 < 0-140, and handles MT vs AT', () => {
  const gfunkCfg = makeVehicleConfigFromShowroom('gfunk');
  const gb5 = GEARBOX_OPTIONS.find((g) => g.id === 'vaz2107_5')!;
  const gfunkModel = createEngineModel(gfunkCfg.engine);
  const res = simulateAccelProfile(gfunkModel, {
    mass: 1140,
    gearboxRatios: gb5.gears,
    fd: 4.22,
    wheelRadius: 0.286,
    cd: 0.47,
    frontalArea: 1.93,
    airDensity: 1.225,
    gearboxType: 'mt',
  });

  assert.ok(res.points.length > 15);
  assert.ok(res.t060 !== null && res.t0100 !== null && res.t0140 !== null);
  assert.ok(res.t060! < res.t0100! && res.t0100! < res.t0140!);
});

test('deriveSnapshotAnalysis handles legacy snapshots and buildComparisonAnalysis returns 4 factor items', () => {
  const stockCfg = makeVehicleConfigFromShowroom('stock1982');
  const caliCfg = makeVehicleConfigFromShowroom('cali');
  const stockDerived = buildDerivedAnalysisFromConfig(stockCfg, { id: 10, label: 'stock1982', color: '#b45309' });

  const legacyCaliSnap: CompareSnapshot = {
    id: 20,
    label: 'cali (1698 см³)',
    color: '#266b38',
    redline: caliCfg.engine.redlineOverride ?? 6000,
    vsh: createEngineModel(caliCfg.engine).wotCurve(100),
    gearing: { gears: [2.45, 1.45, 1, 0.705], fd: 4.22, wheelRadius: 0.3005 },
    metrics: {
      dispCc: 1698,
      powerHp: 93,
      powerRpm: 5600,
      torqueNm: 146,
      torqueRpm: 3500,
      compression: 9.26,
      requiredRon: 92,
      accel0100: 14.5,
      maxSpeedKmh: 160,
      gearboxShort: 'Aisin 4-АКПП',
      gearsCount: 4,
      fd: 4.22,
      massKg: 1140,
      pistonSpeedMs: 15,
      rodRatio: 1.82,
      fuelRon: 92,
      payloadKg: 100,
      cd: 0.47,
      frontalArea: 1.93,
      tireName: '175/70 R14 (G-Funk)',
      tireRadius: 0.3005,
    },
    issues: [],
    setup: caliCfg,
  };

  const caliDerived = deriveSnapshotAnalysis(legacyCaliSnap);
  assert.equal(caliDerived.isAt, true);
  assert.equal(caliDerived.wheelRadius, 0.286);
  assert.ok(caliDerived.cruiseRpm100 >= 2740 && caliDerived.cruiseRpm100 <= 2770);

  const report = buildComparisonAnalysis(stockDerived, caliDerived);
  assert.equal(report.sameConfig, false);
  assert.equal(report.factors.length, 4);
  assert.ok(report.factors[1].detail.includes('Aisin'));
  assert.ok(report.factors[3].headline.includes('Трасса 90'));
});

test('pickSmartComparisonTarget and pickDistinctComparisonTargets skip identical trims', () => {
  const early = buildDerivedAnalysisFromConfig(makeVehicleConfigFromShowroom('early1973'), {
    id: 1,
    label: 'early1973',
    color: '#7c3aed',
  });
  const stock82 = buildDerivedAnalysisFromConfig(makeVehicleConfigFromShowroom('stock1982'), {
    id: 2,
    label: 'stock1982',
    color: '#b45309',
  });
  const cali = buildDerivedAnalysisFromConfig(makeVehicleConfigFromShowroom('cali'), {
    id: 3,
    label: 'cali',
    color: '#266b38',
  });
  const gfunk = buildDerivedAnalysisFromConfig(makeVehicleConfigFromShowroom('gfunk'), {
    id: 4,
    label: 'gfunk',
    color: '#1d5c8f',
  });

  const smart = pickSmartComparisonTarget([early, stock82, cali, gfunk], early, null);
  assert.notEqual(smart.id, stock82.id);
  assert.ok(smart.id === gfunk.id || smart.id === cali.id);

  const { targets, identicalLabels } = pickDistinctComparisonTargets([early, stock82, cali, gfunk], early, null, 2);
  assert.equal(targets.length, 2);
  assert.deepEqual(identicalLabels, ['stock1982']);
});

test('twinCarb, exhaust, and flywheel tuning affect comparison metrics, sameConfig, fuel, and Factor 1/4 notes', () => {
  const baseCfg = makeVehicleConfigFromShowroom('stock1982');
  const twinCfg: VehicleConfig = {
    ...baseCfg,
    engine: {
      ...baseCfg.engine,
      exhaust: '421',
      exhaustMm: 51,
      tuning: { ...baseCfg.engine.tuning, twinCarb: true, lightPistons: true, lightFlywheel: true },
    },
  };

  const base = buildDerivedAnalysisFromConfig(baseCfg, { id: 100, label: 'stock1982', color: '#b45309' });
  const twin = buildDerivedAnalysisFromConfig(twinCfg, { id: 101, label: 'twin_weber', color: '#1d5c8f' });

  assert.ok(twin.powerHp > base.powerHp, `twin=${twin.powerHp} vs base=${base.powerHp}`);
  assert.ok(twin.fuel.highway90L100 > base.fuel.highway90L100);
  assert.ok(twin.fuel.cityL100 > base.fuel.cityL100);

  const report = buildComparisonAnalysis(base, twin);
  assert.equal(report.sameConfig, false);
  assert.ok(report.factors[0].detail.includes('Weber/Dellorto'), `detail=${report.factors[0].detail}`);
  assert.ok(report.factors[0].detail.includes('Паук 4-2-1'), `detail=${report.factors[0].detail}`);
  assert.ok(report.factors[0].detail.includes('кованые поршни'), `detail=${report.factors[0].detail}`);
  assert.ok(report.factors[0].detail.includes('лёгкий маховик'), `detail=${report.factors[0].detail}`);
  assert.ok(report.factors[3].detail.includes('Weber/Dellorto'), `swap=${report.factors[3].detail}`);
});

