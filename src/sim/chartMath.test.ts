import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNiceTicks, sampleValveLiftCurve, valveLiftAtDeg } from './chartMath';

test('buildNiceTicks produces clean monotonic axis intervals covering dataMax', () => {
  const res = buildNiceTicks(173, 4, 80);
  assert.ok(res.max >= 173 * 1.05);
  assert.equal(res.ticks[0], 0);
  assert.ok(res.ticks[res.ticks.length - 1] === res.max);
  assert.ok(res.ticks.length >= 4 && res.ticks.length <= 7);
});

test('sampleValveLiftCurve peaks near intake/exhaust centers and shows overlap at 360 deg', () => {
  const pts = sampleValveLiftCurve(276, 10.2, 0, 5);
  assert.equal(pts[0].deg, 0);
  assert.equal(pts[pts.length - 1].deg, 720);

  const maxIntake = Math.max(...pts.map((p) => p.intakeMm));
  const maxExhaust = Math.max(...pts.map((p) => p.exhaustMm));
  assert.ok(maxIntake > 9.9 && maxIntake <= 10.25);
  assert.ok(maxExhaust > 9.9 && maxExhaust <= 10.25);

  const overlapPt = pts.find((p) => p.deg === 360)!;
  assert.ok(overlapPt.intakeMm > 0 && overlapPt.exhaustMm > 0, 'both valves open during overlap');
});

test('valveLiftAtDeg reports correct 4-stroke phases across 0..720', () => {
  assert.equal(valveLiftAtDeg(45, 260, 9.5, 0).phaseName, 'Рабочий ход');
  assert.equal(valveLiftAtDeg(250, 260, 9.5, 0).phaseName, 'Выпуск');
  assert.equal(valveLiftAtDeg(450, 260, 9.5, 0).phaseName, 'Впуск');
  assert.equal(valveLiftAtDeg(620, 260, 9.5, 0).phaseName, 'Сжатие');
});
