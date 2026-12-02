import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VEHICLE_CONFIG,
  ENGINE_PRESETS,
  GEARBOX_OPTIONS,
} from './catalog';
import { createEngineModel } from './engineModel';
import { ChassisDyno, buildDynoVerdict } from './dyno';
import { VehicleSimulator, type SimVehicleSetup } from './vehicleSim';

function makeSetup(autoClutch = true, gearboxId = 'izh2125_4'): SimVehicleSetup {
  const gb = GEARBOX_OPTIONS.find((g) => g.id === gearboxId)!;
  return {
    engine: DEFAULT_VEHICLE_CONFIG.engine,
    gearbox: gb,
    fd: gb.defaultFd,
    tire: { radius: 0.283, name: '165/80 R13' },
    mass: 1140,
    cd: 0.45,
    frontalArea: 1.93,
    fuel: 'ai93',
    ignitionBase: 10,
    autoClutch,
    masterCyl: 'gaz3110',
    suspDrop: 'stock',
  };
}

test('Fast warm-up starts engine cleanly at idle and sustains without input', () => {
  const sim = new VehicleSimulator(makeSetup(true), false);
  sim.fastWarmUp();

  for (let i = 0; i < 2000; i += 1) {
    sim.step(0.001);
  }
  const snap = sim.snapshot();
  assert.equal(snap.running, true);
  assert.ok(snap.rpm > 650 && snap.rpm < 1300, `Idle RPM=${snap.rpm}`);
  assert.ok(snap.oilKgf > 0.45, `Oil pressure should be safe: ${snap.oilKgf}`);
  assert.ok(snap.batteryV > 13.4, `Alternator charging: ${snap.batteryV}`);
});

test('Starter cranking in gear without clutch depressed bogs starter & sets warning', () => {
  const sim = new VehicleSimulator(makeSetup(false), false);
  sim.fastWarmUp();
  sim.setKey('off');
  for (let i = 0; i < 2000; i += 1) {
    sim.step(0.001);
  }

  sim.setGear(1);
  sim.clutchPedalTarget = 0;
  sim.setKey('on');
  sim.setCranking(true);
  for (let i = 0; i < 400; i += 1) {
    sim.step(0.001);
  }
  const snap = sim.snapshot();
  assert.equal(snap.crankGearWarning, true);
  assert.ok(snap.rpm < 120, `Cranking in gear must bog down starter RPM=${snap.rpm}`);
});

test('Car launches, shifts through gears, and climbs past 60 km/h cleanly', () => {
  const sim = new VehicleSimulator(makeSetup(true), false);
  sim.fastWarmUp();
  sim.setGear(1);
  sim.throttleTarget = 1;

  for (let i = 0; i < 12000; i += 1) {
    sim.step(0.001);
    if (sim.rpm > sim.model.redline * 0.94 && sim.gear < 4) {
      sim.shiftUp();
    }
  }
  const snap = sim.snapshot();
  assert.ok(snap.speedKmh > 60, `Expected car speed > 60 km/h after 12s, got ${snap.speedKmh.toFixed(1)}`);
  assert.ok(snap.distanceKm > 0.08, `Odometer must advance: ${snap.distanceKm}`);
  assert.ok(snap.fuelUsedL > 0, 'Fuel must be consumed');
});

test('Aisin A42DL automatic transmission shifts up automatically under throttle', () => {
  const sim = new VehicleSimulator(makeSetup(true, 'aisin_a42dl'), false);
  sim.fastWarmUp();
  sim.setGear(1);
  sim.throttleTarget = 0.75;

  for (let i = 0; i < 12000; i += 1) {
    sim.step(0.001);
  }
  const snap = sim.snapshot();
  assert.ok(snap.gear >= 2, `A42DL should shift up to >=2nd gear, got gear=${snap.gear}`);
  assert.ok(snap.speedKmh > 50, `A42DL speed=${snap.speedKmh}`);
});

test('Rolling-road ChassisDyno completes stab -> pull -> coastdown -> DIN 70020 report', () => {
  const gfunk = ENGINE_PRESETS.find((p) => p.id === 'folk17')!;
  const model = createEngineModel(gfunk.cfg);
  const dyno = new ChassisDyno({
    model,
    fd: 4.22,
    gearTop: 1.0,
    tireR: 0.297,
    fuel: 'ai92',
    lightFlywheel: false,
    wearPct: 0,
    ambientC: 20,
    altitudeM: 120,
    coolantC: 85,
  });

  dyno.start();
  let steps = 0;
  while (dyno.phase !== 'report' && steps < 3000) {
    dyno.step(0.016);
    steps += 1;
  }

  assert.equal(dyno.phase, 'report');
  assert.equal(dyno.frame().kmh, 0);
  assert.equal(dyno.frame().drumRpm, 0);
  assert.ok(dyno.sheet !== null);
  assert.ok(dyno.sheet!.peakBhp > 85 && dyno.sheet!.peakBhp < 120, `BHP=${dyno.sheet!.peakBhp}`);
  assert.ok(dyno.sheet!.peakWhp > 75 && dyno.sheet!.peakWhp < dyno.sheet!.peakBhp);
  assert.ok(dyno.sheet!.lossPct > 5 && dyno.sheet!.lossPct < 25, `lossPct=${dyno.sheet!.lossPct}`);
  const verdict = buildDynoVerdict(dyno.sheet!);
  assert.ok(verdict.length >= 2);
});

test('Stock 1973 0-100 km/h acceleration stays in realistic 16-20.5 s range', () => {
  const sim = new VehicleSimulator(makeSetup(true), false);
  sim.fastWarmUp();
  sim.setGear(1);
  sim.throttleTarget = 1;

  let t100: number | null = null;
  for (let i = 0; i < 24000; i += 1) {
    sim.step(0.001);
    if (sim.rpm > sim.model.redline * 0.94 && sim.gear < 4) {
      sim.shiftUp();
    }
    if (t100 === null && sim.speed * 3.6 >= 100) {
      t100 = (i + 1) * 0.001;
      break;
    }
  }

  assert.ok(t100 !== null, 'Stock 1973 should reach 100 km/h within 24 s');
  assert.ok(t100 >= 16.0 && t100 <= 20.5, `Expected realistic 0-100 in [16, 20.5] s, got ${t100.toFixed(2)} s`);
});

test('Upshift 1->2 drops engine RPM cleanly on overrun and locks clutch within 0.5 s', () => {
  const sim = new VehicleSimulator(makeSetup(true), false);
  sim.fastWarmUp();
  sim.setGear(1);
  sim.throttleTarget = 1;

  for (let i = 0; i < 5000; i += 1) {
    sim.step(0.001);
    if (sim.rpm >= 5600) break;
  }
  const rpmBeforeShift = sim.rpm;
  sim.shiftUp();

  let sawOverrun = false;
  for (let i = 0; i < 360; i += 1) {
    sim.step(0.001);
    if (sim.overrun) sawOverrun = true;
  }
  assert.equal(sawOverrun, true, 'Engine should enter overrun fuel/throttle cut during shift pause');

  for (let i = 0; i < 500; i += 1) {
    sim.step(0.001);
  }
  assert.ok(sim.clutchEng >= 0.95, `Clutch should re-lock within 0.5 s post-shift, got ${sim.clutchEng.toFixed(3)}`);
  assert.ok(sim.rpm < rpmBeforeShift - 1000, `RPM should drop after 1->2 shift (${rpmBeforeShift.toFixed(0)} -> ${sim.rpm.toFixed(0)})`);
});

test('Part-throttle (35%) maintains progressive MAP below 65 kPa rather than saturating to WOT', () => {
  const sim = new VehicleSimulator(makeSetup(true), false);
  sim.fastWarmUp();
  sim.setGear(1);
  sim.throttleTarget = 0.35;

  for (let i = 0; i < 4000; i += 1) {
    sim.step(0.001);
  }
  const snap = sim.snapshot();
  assert.ok(snap.loadKpa < 65, `Expected progressive part-throttle MAP < 65 kPa, got ${snap.loadKpa.toFixed(1)} kPa`);
  assert.ok(snap.speedKmh > 10 && snap.speedKmh < 40, `Expected gentle part-throttle pull, got ${snap.speedKmh.toFixed(1)} km/h`);
});

