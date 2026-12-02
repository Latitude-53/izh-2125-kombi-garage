import { FUEL_LABELS, FUEL_RON } from './catalog';
import { KW_TO_PS, TWO_PI, clamp, estimateMapKpa, r118AdvanceDeg } from './engineModel';
import type { DynoPoint, DynoSheet, EngineModel, FuelId } from './types';

export type DynoPhase = 'idle' | 'stab' | 'pull' | 'coast' | 'brake' | 'report';

export interface DynoInitOptions {
  model: EngineModel;
  fd: number;
  gearTop: number;
  tireR: number;
  fuel: FuelId;
  lightFlywheel: boolean;
  wearPct: number;
  ambientC: number;
  altitudeM: number;
  coolantC: number;
}

export interface DynoFrame {
  phase: DynoPhase;
  rpm: number;
  drumRpm: number;
  kmh: number;
  whp: number;
  bhp: number;
  tqWheel: number;
  lossNm: number;
  knock: number;
  throttle: number;
  countdown: number;
  phaseProgress: number;
  squat: number;
  glow: number;
  exhaust: number;
  cutoffFlash: number;
}

const DRUM_RADIUS_M = 0.25;
const DRUM_INERTIA_KGM2 = 7.0;
const WHEEL_MASS_INERTIA_FACTOR = 1.08;
const STAB_DURATION_S = 1.8;
const STAB_RPM = 1850;
const COAST_END_RPM = 1400;

/** DIN 70020 atmospheric correction factor for naturally aspirated SI engines */
export function dinCorrectionFactor(ambientC: number, altitudeM: number): number {
  const pHpa = 1013.25 * Math.pow(1 - 0.0000225577 * clamp(altitudeM, -400, 6000), 5.25588);
  return (1013.25 / pHpa) * Math.sqrt((ambientC + 273.15) / 293.15);
}

function defaultLossTorqueWheel(omegaW: number, warmMul: number): number {
  const w = Math.max(0, omegaW);
  return (7 * WHEEL_MASS_INERTIA_FACTOR * warmMul + 0.11 * w * warmMul + 0.00135 * w * w * warmMul);
}

export class ChassisDyno {
  opts: DynoInitOptions;
  phase: DynoPhase = 'idle';
  tSim = 0;
  tPhase = 0;
  pullStartT = 0;

  omegaW = 0;
  omegaEng = 0;
  clutch = 0;
  thr = 0.1;
  alphaSm = 0;
  squatSm = 0;
  cutoffFlash = 0;
  knockLevel = 0;
  whineHz = 0;
  whineLevel = 0;
  axleHz = 0;
  axleLevel = 0;

  private iTotal: number;
  private jEffWheel: number;
  private lossK = 1;
  private warmMul = 1;
  private fitLoss: { a: number; b: number; c: number } | null = null;
  private sampleAccum = 0;
  private coastAccum = 0;

  samples: { t: number; rpm: number; whp: number; lossNm: number }[] = [];
  coastSamples: { w: number; lossNm: number }[] = [];
  logLines: string[] = [];
  sheet: DynoSheet | null = null;

  constructor(opts: DynoInitOptions) {
    this.opts = opts;
    this.iTotal = Math.max(1, opts.gearTop * opts.fd);
    const drumEff = DRUM_INERTIA_KGM2 * Math.pow(opts.tireR / DRUM_RADIUS_M, 2);
    const engReflected = (opts.lightFlywheel ? 0.09 : 0.16) * this.iTotal * this.iTotal;
    this.jEffWheel = drumEff + 1.8 + engReflected;
    this.warmMul = opts.coolantC < 70 ? 1 + (70 - opts.coolantC) * 0.008 : 1;
  }

  private log(msg: string): void {
    this.logLines.push(msg);
  }

  start(): void {
    this.phase = 'stab';
    this.tSim = 0;
    this.tPhase = 0;
    this.pullStartT = 0;
    this.samples = [];
    this.coastSamples = [];
    this.fitLoss = null;
    this.sheet = null;
    this.logLines = [];
    const targetOmegaW = (STAB_RPM * TWO_PI) / 60 / this.iTotal;
    this.omegaW = targetOmegaW * 0.9;
    this.omegaEng = (STAB_RPM * TWO_PI) / 60;
    this.clutch = 1;
    this.thr = 0.25;
    this.alphaSm = 0;
    this.log(`Заезд начат: передаточное i = ${this.iTotal.toFixed(2)}, стабилизация ${STAB_RPM} об/мин…`);
  }

  step(dt: number): void {
    if (this.phase === 'idle' || this.phase === 'report') return;
    this.tSim += dt;
    this.tPhase += dt;
    this.cutoffFlash = Math.max(0, this.cutoffFlash - dt * 4);

    if (this.phase === 'stab') {
      const targetOmegaW = (STAB_RPM * TWO_PI) / 60 / this.iTotal;
      this.omegaW += (targetOmegaW - this.omegaW) * Math.min(1, dt * 4);
      this.omegaEng = this.omegaW * this.iTotal;
      this.thr = 0.28;
      if (this.tPhase >= STAB_DURATION_S) {
        this.phase = 'pull';
        this.tPhase = 0;
        this.pullStartT = this.tSim;
        this.sampleAccum = 0;
        this.log('Полный газ (WOT)! Замер разгона барабанов до отсечки…');
      }
    } else if (this.phase === 'pull') {
      this.thr = 1;
      const rpm = (this.omegaW * this.iTotal * 60) / TWO_PI;
      const advDeg = r118AdvanceDeg(rpm, 100, 10);
      const tqEng =
        this.opts.model.netTorque(rpm, 1, this.opts.coolantC, advDeg) *
        (1 - Math.max(0, this.opts.wearPct - 20) * 0.0022);
      const mapKpa = estimateMapKpa(1, rpm);
      this.knockLevel = this.opts.model.knock(
        rpm,
        mapKpa,
        advDeg,
        this.opts.coolantC,
        FUEL_RON[this.opts.fuel]
      );

      const lossWheel = defaultLossTorqueWheel(this.omegaW, this.warmMul);
      const tqWheelNet = Math.max(-25, tqEng * this.iTotal - lossWheel);
      const alpha = tqWheelNet / this.jEffWheel;
      this.alphaSm += (alpha - this.alphaSm) * Math.min(1, dt * 22);
      this.omegaW += alpha * dt;
      this.omegaEng = this.omegaW * this.iTotal;
      this.squatSm += (clamp(tqWheelNet / 650, 0, 1) - this.squatSm) * Math.min(1, dt * 12);

      this.whineHz = clamp(rpm * 0.22, 65, 2200);
      this.whineLevel = clamp((rpm / 6500) * 0.05, 0, 0.06);
      this.axleHz = clamp(this.omegaW * 5.2, 45, 1400);
      this.axleLevel = clamp((rpm / 6500) * 0.035, 0, 0.045);

      this.sampleAccum += dt;
      if (this.sampleAccum >= 0.04) {
        this.sampleAccum = 0;
        const whp = ((this.jEffWheel * this.alphaSm * this.omegaW) / 1000) * KW_TO_PS;
        this.samples.push({ t: this.tSim, rpm, whp: Math.max(0, whp), lossNm: lossWheel });
      }

      if (rpm >= this.opts.model.redline || this.tPhase > 25) {
        this.cutoffFlash = 1;
        this.phase = 'coast';
        this.tPhase = 0;
        this.coastAccum = 0;
        this.clutch = 0;
        this.thr = 0;
        this.log('Отсечка! Выжим сцепления — снятие кривой выбега КПП и моста…');
      }
    } else if (this.phase === 'coast') {
      this.thr = 0;
      const lossWheel = defaultLossTorqueWheel(this.omegaW, this.warmMul);
      const alpha = -lossWheel / this.jEffWheel;
      this.omegaW = Math.max(0, this.omegaW + alpha * dt);
      this.omegaEng = Math.max(90, this.omegaEng - dt * 180);
      this.squatSm *= Math.pow(0.1, dt);
      this.whineLevel *= Math.pow(0.2, dt);

      this.coastAccum += dt;
      if (this.coastAccum >= 0.04) {
        this.coastAccum = 0;
        this.coastSamples.push({ w: this.omegaW, lossNm: lossWheel });
      }

      const eqRpm = (this.omegaW * this.iTotal * 60) / TWO_PI;
      if (eqRpm <= COAST_END_RPM || this.tPhase > 18) {
        this.fitLoss = this.fitCoastdownQuadratic();
        this.phase = 'brake';
        this.tPhase = 0;
        this.log('Выбег записан. Остановка барабанов…');
      }
    } else if (this.phase === 'brake') {
      this.omegaW = Math.max(0, this.omegaW - dt * 95);
      this.omegaEng = Math.max(90, this.omegaEng - dt * 180);
      this.squatSm *= Math.pow(0.05, dt);
      if (this.omegaW <= 0.05 || this.tPhase >= 3.5) {
        this.omegaW = 0;
        this.finish();
      }
    }
  }

  private fitCoastdownQuadratic(): { a: number; b: number; c: number } {
    const fallback = {
      a: 7 * WHEEL_MASS_INERTIA_FACTOR * this.warmMul,
      b: 0.11 * this.warmMul,
      c: 0.00135 * this.warmMul,
    };
    if (this.coastSamples.length < 12) return fallback;

    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    let s4 = 0;
    let y0 = 0;
    let y1 = 0;
    let y2 = 0;
    for (const s of this.coastSamples) {
      const w = s.w;
      const w2 = w * w;
      s0 += 1;
      s1 += w;
      s2 += w2;
      s3 += w2 * w;
      s4 += w2 * w2;
      y0 += s.lossNm;
      y1 += s.lossNm * w;
      y2 += s.lossNm * w2;
    }

    const det =
      s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s2 * s3) + s2 * (s1 * s3 - s2 * s2);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return fallback;

    const a =
      (y0 * (s2 * s4 - s3 * s3) - s1 * (y1 * s4 - s2 * y2) + s2 * (y1 * s3 - s2 * y2)) / det;
    const b =
      -(s1 * (y1 * s4 - s2 * y2) - y0 * (s1 * s4 - s2 * s3) + s2 * (s1 * y2 - y1 * s2)) / det;
    const c =
      (s0 * (s2 * y2 - y1 * s3) - s1 * (s1 * y2 - y1 * s2) + y0 * (s1 * s3 - s2 * s2)) / det;

    const wMin = (COAST_END_RPM * TWO_PI) / 60 / this.iTotal;
    const wMax = (this.opts.model.redline * TWO_PI) / 60 / this.iTotal;
    const valid = [wMin, (wMin + wMax) / 2, wMax].every((w) => a + b * w + c * w * w > 1);
    return valid ? { a, b, c } : fallback;
  }

  private lossAtRpm(rpm: number): number {
    const w = ((rpm / 60) * TWO_PI) / this.iTotal;
    const fit = this.fitLoss ?? {
      a: 7 * WHEEL_MASS_INERTIA_FACTOR * this.warmMul,
      b: 0.11 * this.warmMul,
      c: 0.00135 * this.warmMul,
    };
    return Math.max(1, (fit.a + fit.b * w + fit.c * w * w) * this.lossK);
  }

  finish(): void {
    this.phase = 'report';
    this.omegaW = 0;
    this.squatSm = 0;
    const kDin = dinCorrectionFactor(this.opts.ambientC, this.opts.altitudeM);
    const valid = this.samples.filter((s) => s.rpm > 1050);
    const points: DynoPoint[] = [];

    if (valid.length >= 4) {
      const startRpm = Math.max(1100, Math.ceil(valid[0].rpm / 50) * 50);
      const endRpm = Math.floor(this.opts.model.redline / 50) * 50;
      for (let rpm = startRpm; rpm <= endRpm; rpm += 50) {
        let idx = 0;
        while (idx < valid.length - 2 && valid[idx + 1].rpm < rpm) idx += 1;
        const left = valid[idx];
        const right = valid[Math.min(idx + 1, valid.length - 1)];
        const span = right.rpm - left.rpm;
        const t = span > 1 ? clamp((rpm - left.rpm) / span, 0, 1) : 0;
        const whpRaw = left.whp + (right.whp - left.whp) * t;
        const lossNm = this.lossAtRpm(rpm);
        const wWheel = ((rpm / 60) * TWO_PI) / this.iTotal;
        const lossHp = ((lossNm * wWheel) / 1000) * KW_TO_PS;
        const bhp = (whpRaw + lossHp) * kDin;
        const whp = whpRaw * kDin;
        const wEng = (rpm / 60) * TWO_PI;
        const tqNm = wEng > 1 ? (bhp * 735.5) / wEng : 0;
        points.push({ rpm, bhp, whp, tqNm });
      }
    }

    let peakBhp = 0;
    let peakBhpRpm = 0;
    let peakBhpWhp = 0;
    let peakWhp = 0;
    let peakWhpRpm = 0;
    let peakTqNm = 0;
    let peakTqRpm = 0;

    for (const p of points) {
      if (p.bhp > peakBhp) {
        peakBhp = p.bhp;
        peakBhpRpm = p.rpm;
        peakBhpWhp = p.whp;
      }
      if (p.whp > peakWhp) {
        peakWhp = p.whp;
        peakWhpRpm = p.rpm;
      }
      if (p.tqNm > peakTqNm) {
        peakTqNm = p.tqNm;
        peakTqRpm = p.rpm;
      }
    }

    const lossHp = Math.max(0, peakBhp - peakBhpWhp);
    const lastT = this.samples.length > 0 ? this.samples[this.samples.length - 1].t : this.tSim;

    this.sheet = {
      label: '',
      ts: Date.now(),
      n: 0,
      kDin,
      redline: this.opts.model.redline,
      points,
      peakBhp,
      peakBhpRpm,
      peakWhp,
      peakWhpRpm,
      peakTqNm,
      peakTqRpm,
      lossPct: peakBhp > 0 ? (lossHp / peakBhp) * 100 : 0,
      lossHp,
      pullTimeS: Math.max(0.5, lastT - this.pullStartT),
      vmaxKmh: (((this.opts.model.redline / 60) * TWO_PI) / this.iTotal) * this.opts.tireR * 3.6,
      ambientC: this.opts.ambientC,
      altitudeM: this.opts.altitudeM,
      coolantC: this.opts.coolantC,
      fuel: this.opts.fuel,
      knockHeavy: this.knockLevel > 0.45,
    };

    this.log(
      `Протокол готов: ${Math.round(this.sheet.peakBhp)} л.с. @ ${this.sheet.peakBhpRpm} об/мин, потери ${this.sheet.lossPct.toFixed(1)}%`
    );
  }

  get trace(): { rpm: number; whp: number; bhp: number }[] {
    return this.samples.map((s) => {
      const wWheel = ((s.rpm / 60) * TWO_PI) / this.iTotal;
      const lossHp = ((s.lossNm * wWheel) / 1000) * KW_TO_PS;
      return { rpm: s.rpm, whp: s.whp, bhp: s.whp + lossHp };
    });
  }

  frame(): DynoFrame {
    const rpm =
      this.phase === 'pull'
        ? ((this.omegaW * this.iTotal * 60) / TWO_PI)
        : this.phase === 'stab'
          ? ((this.omegaW * this.clutch * this.iTotal * 60) / TWO_PI)
          : 850;
    const whp = this.phase === 'pull' ? ((this.jEffWheel * this.alphaSm * this.omegaW) / 1000) * KW_TO_PS : 0;
    const lossNm =
      this.phase === 'pull' || this.phase === 'coast'
        ? defaultLossTorqueWheel(this.omegaW, this.warmMul)
        : 0;
    const lossHp = ((lossNm * Math.max(1, this.omegaW)) / 1000) * KW_TO_PS;
    const kDin = dinCorrectionFactor(this.opts.ambientC, this.opts.altitudeM);

    const stopped = this.phase === 'idle' || this.phase === 'report';
    return {
      phase: this.phase,
      rpm,
      drumRpm: stopped ? 0 : this.omegaW * (this.opts.tireR / DRUM_RADIUS_M) * (60 / TWO_PI),
      kmh: stopped ? 0 : this.omegaW * this.opts.tireR * 3.6,
      whp,
      bhp: this.phase === 'pull' ? (whp + lossHp) * kDin : 0,
      tqWheel: this.phase === 'pull' ? this.jEffWheel * this.alphaSm : 0,
      lossNm,
      knock: this.phase === 'pull' ? this.knockLevel : 0,
      throttle: this.phase === 'pull' ? 1 : this.thr,
      countdown: this.phase === 'stab' ? Math.max(1, Math.ceil(STAB_DURATION_S - this.tPhase)) : 0,
      phaseProgress:
        this.phase === 'stab'
          ? this.tPhase / STAB_DURATION_S
          : this.phase === 'pull'
            ? clamp(rpm / Math.max(1, this.opts.model.redline), 0, 1)
            : this.phase === 'coast'
              ? clamp((this.opts.model.redline - rpm) / Math.max(1, this.opts.model.redline - COAST_END_RPM), 0, 1)
              : 1,
      squat: this.squatSm,
      glow: this.phase === 'pull' ? clamp((rpm - 5000) / 1400, 0, 1) : 0,
      exhaust: this.phase === 'pull' ? 0.55 + 0.45 * clamp(rpm / 6000, 0, 1) : this.phase === 'stab' ? 0.25 : 0.1,
      cutoffFlash: this.cutoffFlash,
    };
  }
}

export function buildDynoVerdict(sheet: DynoSheet): string[] {
  const notes: string[] = [];
  if (sheet.coolantC < 72) {
    notes.push(`Двигатель не прогрет (${Math.round(sheet.coolantC)}°C): повышенные потери на густом масле.`);
  }
  if (sheet.knockHeavy) {
    notes.push(`Зафиксирована детонация на ${FUEL_LABELS[sheet.fuel]}! Увеличь октановое число или уменьши УОЗ.`);
  }
  if (sheet.lossPct > 18) {
    notes.push(`Высокие механические потери трансмиссии (${sheet.lossPct.toFixed(1)}%): проверь масло в КПП/редукторе.`);
  } else {
    notes.push(`Механические потери трансмиссии в норме: ${sheet.lossPct.toFixed(1)}% (${sheet.lossHp.toFixed(1)} л.с.).`);
  }
  const spanRpm = sheet.peakBhpRpm - sheet.peakTqRpm;
  if (spanRpm > 2000) {
    notes.push(`Широкая эластичная полка момента: пик ${Math.round(sheet.peakTqNm)} Н·м @ ${sheet.peakTqRpm}, пик мощности ${Math.round(sheet.peakBhp)} л.с. @ ${sheet.peakBhpRpm}.`);
  } else {
    notes.push(`Характер мотора собран на верхах: пик ${Math.round(sheet.peakBhp)} л.с. @ ${sheet.peakBhpRpm} об/мин.`);
  }
  return notes;
}

/** Exports dyno protocol card directly as a PNG Blob download without window.open */
export function exportDynoProtocolPng(sheet: DynoSheet): void {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#f4efe6';
  ctx.fillRect(0, 0, 960, 600);
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 932, 572);

  ctx.fillStyle = '#c1272d';
  ctx.fillRect(32, 32, 130, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px serif';
  ctx.fillText('ЗА РУЛЁМ', 46, 55);

  ctx.fillStyle = '#2b2b2b';
  ctx.font = 'bold 22px serif';
  ctx.fillText(`ПРОТОКОЛ ДИНОСТЕНДА № ${sheet.n || 1} · ИЖ-2125 «КОМБИ»`, 180, 56);

  ctx.font = '14px monospace';
  ctx.fillStyle = '#5b4a30';
  ctx.fillText(
    `${sheet.label || 'Сборка УЗАМ'} · kDIN ${sheet.kDin.toFixed(3)} · ${FUEL_LABELS[sheet.fuel]} · tОЖ ${Math.round(sheet.coolantC)}°C`,
    32,
    92
  );

  // KPI strip
  ctx.fillStyle = '#fbf8f1';
  ctx.fillRect(32, 108, 896, 68);
  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(32, 108, 896, 68);
  const kpis = [
    ['МАХОВИК (DIN)', `${sheet.peakBhp.toFixed(1)} л.с. @ ${sheet.peakBhpRpm}`],
    ['КОЛЁСА (WHP)', `${sheet.peakWhp.toFixed(1)} л.с. @ ${sheet.peakWhpRpm}`],
    ['МОМЕНТ', `${sheet.peakTqNm.toFixed(0)} Н·м @ ${sheet.peakTqRpm}`],
    ['ПОТЕРИ', `${sheet.lossPct.toFixed(1)}% (${sheet.lossHp.toFixed(1)} л.с.)`],
  ];
  kpis.forEach(([label, val], idx) => {
    const x = 48 + idx * 224;
    ctx.fillStyle = '#6b6353';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(label, x, 130);
    ctx.fillStyle = idx === 0 ? '#c1272d' : '#2b2b2b';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(val, x, 158);
  });

  // Chart area
  const gx = 76;
  const gy = 204;
  const gw = 836;
  const gh = 330;
  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(gx, gy, gw, gh);

  const maxHp = Math.max(90, Math.ceil((sheet.peakBhp * 1.15) / 20) * 20);
  const maxTq = Math.max(130, Math.ceil((sheet.peakTqNm * 1.15) / 20) * 20);
  const maxRpm = Math.max(6000, sheet.redline + 300);

  const px = (r: number) => gx + ((r - 1000) / (maxRpm - 1000)) * gw;
  const pyHp = (h: number) => gy + gh - (h / maxHp) * gh;
  const pyTq = (t: number) => gy + gh - (t / maxTq) * gh;

  ctx.strokeStyle = 'rgba(43,43,43,0.12)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i += 1) {
    const y = gy + (gh / 5) * i;
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + gw, y);
    ctx.stroke();
  }
  for (let r = 1000; r <= maxRpm; r += 1000) {
    const x = px(r);
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x, gy + gh);
    ctx.stroke();
    ctx.fillStyle = '#6b6353';
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(r), x, gy + gh + 16);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#c1272d';
  for (let i = 0; i <= 4; i += 1) {
    const val = Math.round((maxHp * i) / 4);
    ctx.fillText(`${val}`, gx - 8, pyHp(val) + 4);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1d5c8f';
  for (let i = 0; i <= 4; i += 1) {
    const val = Math.round((maxTq * i) / 4);
    ctx.fillText(`${val}`, gx + gw + 8, pyTq(val) + 4);
  }

  ctx.strokeStyle = '#2b2b2b';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(gx, gy, gw, gh);

  const drawCurve = (color: string, dash: number[], fn: (p: DynoPoint) => number) => {
    if (sheet.points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.8;
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    sheet.points.forEach((p, idx) => {
      const x = px(p.rpm);
      const y = fn(p);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  };

  drawCurve('#c1272d', [], (p) => pyHp(p.bhp));
  drawCurve('#b45309', [6, 4], (p) => pyHp(p.whp));
  drawCurve('#1d5c8f', [], (p) => pyTq(p.tqNm));

  // Legend row
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#c1272d';
  ctx.fillText('— BHP DIN (л.с.)', gx, gy - 8);
  ctx.fillStyle = '#b45309';
  ctx.fillText('-- WHP колёса (л.с.)', gx + 150, gy - 8);
  ctx.fillStyle = '#1d5c8f';
  ctx.fillText('— Момент (Н·м)', gx + 335, gy - 8);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `izh2125-dyno-${sheet.n || 1}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
