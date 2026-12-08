import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VEHICLE_CONFIG,
  ENGINE_CONSTANTS,
  ENGINE_PRESETS,
  GEARBOX_OPTIONS,
  HEAD_OPTIONS,
  SHOWROOM_PRESETS,
  TIRE_OPTIONS,
  fuelFromRon,
} from './catalog';
import {
  airDensityFromEnv,
  calcCamPhaseTiming,
  checkCompatibility,
  chokeFastIdleRpm,
  createEngineModel,
  cylinderVolumeCc,
  k126nSecondaryOpening,
  pistonTravelMm,
  r118AdvanceDeg,
} from './engineModel';
import {
  calcAccel0100,
  calcBrakeHydraulics,
  calcMaxSpeedKmh,
  rpmFromSpeed,
  speedFromRpm,
  tireRadiusFromSpec,
} from './drivetrainMath';

test('UZAM-412 stock specs match 1478 cc, ~8.8 CR, 114 Nm & ~75 hp', () => {
  const uzam = ENGINE_PRESETS.find((p) => p.id === 'uzam412')!;
  const model = createEngineModel(uzam.cfg);
  const spec = model.spec();

  const dispCc = Math.round(spec.displacementL * 1000);
  assert.ok(dispCc === 1478 || dispCc === 1479, `dispCc=${dispCc}`);
  assert.ok(spec.compression > 8.6 && spec.compression < 9.1, `CR=${spec.compression}`);
  assert.ok(spec.peakTorqueNm >= 110 && spec.peakTorqueNm <= 118, `Tq=${spec.peakTorqueNm}`);
  assert.ok(spec.peakPowerHp >= 72 && spec.peakPowerHp <= 78, `Hp=${spec.peakPowerHp}`);
  assert.equal(ENGINE_CONSTANTS.rodLengthMm, 134.4);
  assert.ok(Math.abs(spec.rodRatio - 1.92) < 1e-4, `rodRatio=${spec.rodRatio}`);
  assert.equal(fuelFromRon(spec.requiredRon), 'ai92');
  assert.equal(model.isStockUzam412, true);

  const h412 = HEAD_OPTIONS.find((h) => h.id === '412')!;
  const h248 = HEAD_OPTIONS.find((h) => h.id === '248')!;
  assert.equal(h412.valves, '38 / 34');
  assert.equal(h412.ports, '33/31');
  assert.equal(h248.valves, '39.5 / 34');
  assert.equal(h248.ports, '35/31');
  assert.equal(TIRE_OPTIONS[0].name, '165/80 R13 (штат)');
  assert.equal(TIRE_OPTIONS[0].radius, 0.283);
});

test('G-Funk 1.7 and Rally 2.0 scale power & displacement accurately', () => {
  const gfunk = ENGINE_PRESETS.find((p) => p.id === 'folk17')!;
  const gfSpec = createEngineModel(gfunk.cfg).spec();
  assert.ok(gfSpec.displacementL > 1.68 && gfSpec.displacementL < 1.72);
  assert.ok(gfSpec.compression > 9.15 && gfSpec.compression < 9.35, `CR=${gfSpec.compression}`);
  assert.ok(gfSpec.peakTorqueNm >= 142 && gfSpec.peakTorqueNm <= 150, `Tq=${gfSpec.peakTorqueNm}`);
  assert.ok(gfSpec.peakPowerHp >= 92 && gfSpec.peakPowerHp <= 99, `Hp=${gfSpec.peakPowerHp}`);
  assert.equal(fuelFromRon(gfSpec.requiredRon), 'ai92');

  const rally = SHOWROOM_PRESETS.find((p) => p.id === 'rally20')!;
  const rSpec = createEngineModel(rally.cfg.engine!).spec();
  assert.ok(rSpec.displacementL > 1.92 && rSpec.displacementL < 1.98);
  assert.ok(rSpec.peakPowerHp > 155, `Rally Hp=${rSpec.peakPowerHp}`);
});

test('KShM piston travel & cylinder volume match TDC/BDC kinematics with 134.4 mm rod', () => {
  assert.equal(pistonTravelMm(0, 70, 134.4), 0);
  const bdc = pistonTravelMm(Math.PI, 70, 134.4);
  assert.ok(Math.abs(bdc - 70) < 1e-6);

  const vTdc = cylinderVolumeCc(0, 82, 70, 8.8, 134.4);
  const vBdc = cylinderVolumeCc(Math.PI, 82, 70, 8.8, 134.4);
  assert.ok(Math.abs(vBdc / vTdc - 8.8) < 1e-4);
});

test('netTorque produces smooth engine braking on overrun without step discontinuity', () => {
  const model = createEngineModel(DEFAULT_VEHICLE_CONFIG.engine);
  const overrunTq = model.netTorque(3500, 0, 85);
  assert.ok(overrunTq < -10, `Expected negative overrun torque, got ${overrunTq}`);
  const partLoadTq = model.netTorque(3500, 0.35, 85);
  assert.ok(partLoadTq > 20, `Expected positive part load torque, got ${partLoadTq}`);
});

test('R-118 distributor, K-126N secondary, choke fast idle, and altitude density behave monotonically', () => {
  assert.ok(r118AdvanceDeg(4500, 95, 10) > r118AdvanceDeg(1000, 95, 10));
  assert.ok(r118AdvanceDeg(2000, 35, 10) > r118AdvanceDeg(2000, 95, 10));

  assert.equal(k126nSecondaryOpening(0.55), 0);
  assert.ok(k126nSecondaryOpening(0.75) > 0 && k126nSecondaryOpening(0.75) < 1);
  assert.equal(k126nSecondaryOpening(0.95), 1);

  assert.ok(chokeFastIdleRpm(1, 0) > chokeFastIdleRpm(1, 55));
  assert.ok(airDensityFromEnv(0, 15) > airDensityFromEnv(2500, 15));
  assert.ok(airDensityFromEnv(0, -15) > airDensityFromEnv(0, 35));
});

test('Compatibility checks catch mismatched piston, low-octane fuel, and brake hydraulics', () => {
  const badCfg = { ...DEFAULT_VEHICLE_CONFIG.engine, bore: 90 };
  const badModel = createEngineModel(badCfg);
  const issues = checkCompatibility(badCfg, badModel.spec(), 'ai80');
  assert.ok(issues.some((i) => i.level === 'err' && i.text.includes('90.0')));
  assert.ok(issues.some((i) => i.level === 'err' && i.text.includes('АИ-80')));

  const mcBad = calcBrakeHydraulics('vaz2108');
  assert.equal(mcBad.failed, true);
  const mcGood = calcBrakeHydraulics('gaz3110');
  assert.equal(mcGood.failed, false);
});

test('Drivetrain RPM/speed roundtrip and inertia-aware 0-100 monotonicity', () => {
  const r = tireRadiusFromSpec({ widthMm: 175, profilePct: 70, rimIn: 13 });
  assert.ok(r > 0.285 && r < 0.305);

  const rpm = rpmFromSpeed(100, 1.0, 4.22, 0.283);
  const vBack = speedFromRpm(rpm, 1.0, 4.22, 0.283);
  assert.ok(Math.abs(vBack - 100) < 1e-6);

  const stockModel = createEngineModel(ENGINE_PRESETS[0].cfg);
  const gb4 = GEARBOX_OPTIONS.find((g) => g.id === 'izh2125_4')!;
  const tLight = calcAccel0100(stockModel, {
    mass: 1080,
    gearboxRatios: gb4.gears,
    fd: 4.22,
    wheelRadius: 0.283,
    cd: 0.45,
    frontalArea: 1.93,
    airDensity: 1.225,
    road: 'dry',
  });
  const tHeavy = calcAccel0100(stockModel, {
    mass: 1540,
    gearboxRatios: gb4.gears,
    fd: 4.22,
    wheelRadius: 0.283,
    cd: 0.45,
    frontalArea: 1.93,
    airDensity: 1.225,
    road: 'dry',
  });
  const tIce = calcAccel0100(stockModel, {
    mass: 1080,
    gearboxRatios: gb4.gears,
    fd: 4.22,
    wheelRadius: 0.283,
    cd: 0.45,
    frontalArea: 1.93,
    airDensity: 1.225,
    road: 'ice',
  });
  assert.ok(tLight !== null && tHeavy !== null && tIce !== null);
  assert.ok(tLight > 11 && tLight < 19, `Realistic stock 0-100 expected ~14-17s, got ${tLight}`);
  assert.ok(tHeavy > tLight);
  assert.ok(tIce > tLight);

  const vmax = calcMaxSpeedKmh(stockModel, {
    mass: 1140,
    gearboxRatios: gb4.gears,
    fd: 4.22,
    wheelRadius: 0.283,
    cd: 0.47,
    frontalArea: 1.93,
    airDensity: 1.225,
  });
  assert.ok(vmax >= 135 && vmax <= 160, `Expected ~142-152 km/h, got ${vmax}`);

  const stockPhase = calcCamPhaseTiming(260, 9.5, 0);
  assert.equal(stockPhase.ivoDeg, 22);
  assert.equal(stockPhase.ivcDeg, 58);
  assert.equal(stockPhase.evoDeg, 58);
  assert.equal(stockPhase.evcDeg, 22);
  assert.equal(stockPhase.overlapDeg, 44);

  const phase = calcCamPhaseTiming(276, 10.2, 4);
  assert.ok(phase.overlapDeg > 0);
});

test('Showroom presets map to authentic 1973/1982/Rally AZLK front-end styles', async () => {
  const { PART_STYLE_OPTIONS } = await import('./catalog');
  const headIds = new Set(PART_STYLE_OPTIONS.head.map((h) => h.id));
  const grilleIds = new Set(PART_STYLE_OPTIONS.grille.map((g) => g.id));
  assert.ok(headIds.has('izh-ref'));
  assert.ok(headIds.has('round-82'));
  assert.ok(headIds.has('black-fer'));
  assert.ok(headIds.has('azlk-rally'));
  assert.ok(grilleIds.has('izh-ref'));
  assert.ok(grilleIds.has('black'));
  assert.ok(grilleIds.has('azlk'));

  const stock82 = SHOWROOM_PRESETS.find((p) => p.id === 'stock1982')!;
  const early73 = SHOWROOM_PRESETS.find((p) => p.id === 'early1973')!;
  const rally20 = SHOWROOM_PRESETS.find((p) => p.id === 'rally20')!;
  const cargo = SHOWROOM_PRESETS.find((p) => p.id === 'cargo')!;

  assert.deepEqual(stock82.partStyle, { grille: 'black', head: 'round-82' });
  assert.deepEqual(early73.partStyle, { grille: 'izh-ref', head: 'izh-ref' });
  assert.deepEqual(rally20.partStyle, {
    grille: 'azlk',
    head: 'azlk-rally',
    mudflaps: 'rally',
    rallyFog: true,
  });
  assert.deepEqual(cargo.partStyle, {
    grille: 'black',
    head: 'round-82',
    roofRack: true,
  });
});

test('FWD azlk2141_5 removed in favor of RWD Ford Sierra Type 9, vaz2107_5 renamed, IZH/VAZ FDs annotated', async () => {
  const { FINAL_DRIVE_OPTIONS, sanitizeConfig } = await import('./catalog');
  assert.equal(GEARBOX_OPTIONS.some((g) => g.id === 'azlk2141_5'), false);

  const sierra = GEARBOX_OPTIONS.find((g) => g.id === 'sierra_type9_5')!;
  assert.ok(sierra);
  assert.deepEqual(sierra.gears, [3.65, 1.97, 1.37, 1, 0.82]);

  const vaz5 = GEARBOX_OPTIONS.find((g) => g.id === 'vaz2107_5')!;
  assert.equal(vaz5.name.includes('пятнашка'), false);

  const rally = SHOWROOM_PRESETS.find((p) => p.id === 'rally20')!;
  assert.equal(rally.cfg.gearboxId, 'sierra_type9_5');

  const migrated = sanitizeConfig({ gearboxId: 'azlk2141_5' });
  assert.equal(migrated.gearboxId, 'sierra_type9_5');

  const fdRatios = FINAL_DRIVE_OPTIONS.map((f) => f.ratio);
  assert.ok(fdRatios.includes(3.89));
  assert.ok(fdRatios.includes(3.91));
  assert.ok(fdRatios.includes(4.22));
  assert.ok(fdRatios.includes(4.55));
  assert.ok(FINAL_DRIVE_OPTIONS.find((f) => f.ratio === 3.7)?.origin === 'ВАЗ');
});

test('Aisin A42DL warns when paired with 1.5L / <82 hp engine but clears 1.7L+', () => {
  const stock15 = createEngineModel(ENGINE_PRESETS[0].cfg);
  const warnIssues = checkCompatibility(ENGINE_PRESETS[0].cfg, stock15.spec(), 'ai93', {
    gearboxId: 'aisin_a42dl',
    gearboxType: 'at',
  });
  assert.ok(warnIssues.some((i) => i.level === 'warn' && i.text.includes('1.7L+')));

  const gfunk17 = ENGINE_PRESETS.find((p) => p.id === 'folk17')!;
  const okSpec = createEngineModel(gfunk17.cfg).spec();
  const clearIssues = checkCompatibility(gfunk17.cfg, okSpec, 'ai92', {
    gearboxId: 'aisin_a42dl',
    gearboxType: 'at',
  });
  assert.equal(clearIssues.some((i) => i.text.includes('1.7L+')), false);
});

test('twinCarb (Weber/Dellorto) increases power, updates spec.carbName, and suppresses single-carb choke warnings', () => {
  const singleCfg = {
    ...DEFAULT_VEHICLE_CONFIG.engine,
    bore: 85,
    stroke: 74.8,
    headId: '248' as const,
    carbId: 'daaz2140' as const,
    camDuration: 290,
    camLift: 10.6,
    induction: 'carb' as const,
    tuning: { ...DEFAULT_VEHICLE_CONFIG.engine.tuning, sportCam: true, twinCarb: false },
  };
  const twinCfg = {
    ...singleCfg,
    tuning: { ...singleCfg.tuning, twinCarb: true },
  };

  const singleSpec = createEngineModel(singleCfg).spec();
  const twinSpec = createEngineModel(twinCfg).spec();

  assert.equal(singleSpec.carbName, 'ДААЗ-2140');
  assert.equal(twinSpec.carbName, '2× Weber/Dellorto');
  assert.ok(twinSpec.peakPowerHp > singleSpec.peakPowerHp + 5, `twin=${twinSpec.peakPowerHp} vs single=${singleSpec.peakPowerHp}`);
  assert.ok(twinSpec.peakTorqueNm > singleSpec.peakTorqueNm + 5);

  const singleIssues = checkCompatibility(singleCfg, singleSpec, 'ai95');
  const twinIssues = checkCompatibility(twinCfg, twinSpec, 'ai95');
  assert.ok(singleIssues.some((i) => i.text.includes('Штатный карбюратор')));
  assert.equal(twinIssues.some((i) => i.text.includes('Штатный карбюратор')), false);
});

test('3D Gearbox profile (4MT/5MT/AT), 4-stroke flame phases, and exterior style defaults work consistently', async () => {
  const { getGearbox3DProfile, getStrokeVisualColor } = await import('./gearbox3d');
  const { PART_STYLE_DEFAULT, PART_STYLE_OPTIONS } = await import('./catalog');

  assert.equal(PART_STYLE_DEFAULT.mudflaps, 'stock');
  assert.equal(PART_STYLE_DEFAULT.roofRack, false);
  assert.equal(PART_STYLE_DEFAULT.rallyFog, false);
  assert.equal(PART_STYLE_DEFAULT.strutBrace, false);
  assert.deepEqual(
    PART_STYLE_OPTIONS.mudflaps.map((m) => m.id),
    ['stock', 'rally', 'none']
  );

  const gb4N = getGearbox3DProfile('izh2125_4', 0);
  assert.equal(gb4N.kind, '4mt');
  assert.equal(gb4N.outputSpinMult, 0);

  const gb5G1 = getGearbox3DProfile('sierra_type9_5', 1);
  assert.equal(gb5G1.kind, '5mt');
  assert.ok(gb5G1.outputSpinMult > 0 && gb5G1.outputSpinMult < 0.35);

  const gb5G5 = getGearbox3DProfile('sierra_type9_5', 5);
  assert.ok(gb5G5.outputSpinMult > 1.1);

  const gbAtRev = getGearbox3DProfile('aisin_a42dl', -1);
  assert.equal(gbAtRev.kind, 'at');
  assert.ok(gbAtRev.outputSpinMult < 0);

  assert.equal(getStrokeVisualColor(30, false).opacity, 0);
  assert.equal(getStrokeVisualColor(40, true).colorHex, 0xff7b1c);
  assert.equal(getStrokeVisualColor(250, true).colorHex, 0xd9480f);
  assert.equal(getStrokeVisualColor(450, true).colorHex, 0x38bdf8);
  assert.equal(getStrokeVisualColor(640, true).colorHex, 0xfde68a);
});


