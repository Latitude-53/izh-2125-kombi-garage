import { calcCamPhaseTiming, clamp } from './engineModel';

export interface AxisTicksResult {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

export interface ValveLiftPoint {
  deg: number;
  intakeMm: number;
  exhaustMm: number;
}

/** Computes clean rounded engineering axis bounds & ticks (never awkward decimals) */
export function buildNiceTicks(
  dataMax: number,
  targetSegments = 4,
  minFloor = 10
): AxisTicksResult {
  const safeMax = Math.max(minFloor, Number.isFinite(dataMax) ? dataMax : minFloor) * 1.1;
  const rawStep = safeMax / Math.max(2, targetSegments);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let niceFactor = 1;
  if (norm <= 1.2) niceFactor = 1;
  else if (norm <= 2) niceFactor = 2;
  else if (norm <= 2.5) niceFactor = 2.5;
  else if (norm <= 5) niceFactor = 5;
  else niceFactor = 10;

  const step = niceFactor * mag;
  const max = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) {
    ticks.push(Math.round(v * 1000) / 1000);
  }
  return { min: 0, max, step, ticks };
}

/** Samples smooth intake and exhaust valve lift (mm) across a full 0..720 deg 4-stroke cycle */
export function sampleValveLiftCurve(
  durationDeg: number,
  maxLiftMm: number,
  phaseShiftDeg: number,
  stepDeg = 10
): ValveLiftPoint[] {
  const cam = calcCamPhaseTiming(durationDeg, maxLiftMm, phaseShiftDeg);
  const dur = clamp(durationDeg, 200, 340);
  const lift = clamp(maxLiftMm, 6, 15);
  const intakeCenter = 360 + cam.intakeCenter;
  const exhaustCenter = 360 - cam.exhaustCenter;

  const lobeAt = (deg: number, centerDeg: number): number => {
  const wrapped = ((((deg - centerDeg) % 720) + 1080) % 720) - 360;
  const d = Math.abs(wrapped);
    if (d >= dur / 2) return 0;
    const norm = d / (dur / 2);
    // Smooth cosine-squared cam acceleration profile matching OHC follower dynamics
    const c = Math.cos((norm * Math.PI) / 2);
    return lift * c * c;
  };

  const pts: ValveLiftPoint[] = [];
  const step = Math.max(2, stepDeg);
  for (let deg = 0; deg <= 720; deg += step) {
    pts.push({
      deg,
      intakeMm: lobeAt(deg, intakeCenter),
      exhaustMm: lobeAt(deg, exhaustCenter),
    });
  }
  return pts;
}

/** Instantaneous intake & exhaust valve lift (mm) at a specific crank angle (0..720 deg) */
export function valveLiftAtDeg(
  deg: number,
  durationDeg: number,
  maxLiftMm: number,
  phaseShiftDeg: number
): { intakeMm: number; exhaustMm: number; phaseName: string } {
  const normDeg = ((deg % 720) + 720) % 720;
  const cam = calcCamPhaseTiming(durationDeg, maxLiftMm, phaseShiftDeg);
  const dur = clamp(durationDeg, 200, 340);
  const lift = clamp(maxLiftMm, 6, 15);

  const lobe = (centerDeg: number) => {
    const wrapped = ((((normDeg - centerDeg) % 720) + 1080) % 720) - 360;
    const d = Math.abs(wrapped);
    if (d >= dur / 2) return 0;
    const c = Math.cos(((d / (dur / 2)) * Math.PI) / 2);
    return lift * c * c;
  };

  const phaseName =
    normDeg < 180
      ? 'Рабочий ход'
      : normDeg < 360
        ? 'Выпуск'
        : normDeg < 540
          ? 'Впуск'
          : 'Сжатие';

  return {
    intakeMm: lobe(360 + cam.intakeCenter),
    exhaustMm: lobe(360 - cam.exhaustCenter),
    phaseName,
  };
}
