import { clamp } from '../sim/engineModel';
import type { ExhaustId, InductionId } from '../sim/types';

export interface AudioFrameInput {
  rpm: number;
  load: number;
  running: boolean;
  cranking: boolean;
  keyOn: boolean;
  speedKmh?: number;
  tempC?: number;
  misfireEvents: number;
  knockEvents: number;
  grind: boolean;
  keyClick: boolean;
  catchEvent: boolean;
  whineHz?: number;
  whineLevel?: number;
  axleHz?: number;
  axleLevel?: number;
  squeal?: number;
  dispCc?: number;
  camDuration?: number;
  exhaustMm?: number;
  exhaust?: ExhaustId;
  induction?: InductionId;
  overrun?: boolean;
}

function makeNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function makeTanhCurve(drive: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

function makePopBuffer(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.12);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / len;
    const env = Math.exp(-t * 14) * (1 - t);
    const n = (Math.random() * 2 - 1) * env;
    lp += (n - lp) * 0.22;
    data[i] = lp * 2.2;
  }
  return buf;
}

function makeClackBuffer(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.05);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let a = 0;
  let b = 0;
  for (let i = 0; i < len; i += 1) {
    const env = Math.exp(-(i / len) * 60);
    const n = (Math.random() * 2 - 1) * env;
    a += (n - a) * 0.5;
    b += (a - b) * 0.6;
    data[i] = b * 1.8;
  }
  return buf;
}

function makePingBuffer(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.07);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    const t = i / ctx.sampleRate;
    const env = Math.exp(-t * 90);
    data[i] = (Math.sin(t * 2 * Math.PI * 3150) * 0.7 + (Math.random() * 2 - 1) * 0.3) * env;
  }
  return buf;
}

function makeGrindBuffer(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.35);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let acc = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / ctx.sampleRate;
    acc += t * 40;
    const gate = Math.sin(acc * Math.PI * 2) > 0 ? 1 : -1;
    const env = Math.min(1, t * 20) * Math.exp(-t * 5);
    data[i] = (Math.random() * 2 - 1) * 0.6 * gate * env;
  }
  return buf;
}

function makeAsymmetricPulseWave(ctx: AudioContext): PeriodicWave {
  const sampleCount = 2048;
  const harmonics = 64;
  const samples = new Float64Array(sampleCount);
  let mean = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const ph = i / sampleCount;
    const v =
      ph < 0.065
        ? Math.exp(-ph / 0.014)
        : -0.12 * Math.exp(-(ph - 0.065) / 0.19);
    samples[i] = v;
    mean += v;
  }
  mean /= sampleCount;
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let h = 1; h <= harmonics; h += 1) {
    let c = 0;
    let s = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      const ph = (2 * Math.PI * h * i) / sampleCount;
      const val = samples[i] - mean;
      c += val * Math.cos(ph);
      s -= val * Math.sin(ph);
    }
    real[h] = (2 * c) / sampleCount;
    imag[h] = (2 * s) / sampleCount;
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

export class EngineAudioSynth {
  private ctx: AudioContext | null = null;
  private started = false;
  private muted = false;
  private volume = 0.6;
  private tPrev = 0;
  private jit = 0;
  private lopeT = 0;
  private lopeRate = 4;
  private lopeAmt = 0;
  private prevCranking = false;

  private master!: GainNode;
  private comp!: DynamicsCompressorNode;
  private engineGain!: GainNode;
  private preGain!: GainNode;
  private shaper!: WaveShaperNode;
  private makeup!: GainNode;
  private lowpass!: BiquadFilterNode;
  private peakManifold!: BiquadFilterNode;
  private peakPipe!: BiquadFilterNode;
  private exhDrive!: GainNode;
  private exhShaper!: WaveShaperNode;
  private exhMakeup!: GainNode;
  private chopGain!: GainNode;
  private modOsc!: OscillatorNode;
  private modDepth!: GainNode;

  private oscSub!: OscillatorNode;
  private gSub!: GainNode;
  private oscBase!: OscillatorNode;
  private gBase!: GainNode;
  private osc2nd!: OscillatorNode;
  private g2nd!: GainNode;
  private osc3rd!: OscillatorNode;
  private g3rd!: GainNode;
  private osc4th!: OscillatorNode;
  private g4th!: GainNode;

  private exhaustPulseOsc!: OscillatorNode;
  private exhaustPulseFilter!: BiquadFilterNode;
  private exhaustPulseGain!: GainNode;

  private intakeFilter!: BiquadFilterNode;
  private intakeGain!: GainNode;
  private clatterFilter!: BiquadFilterNode;
  private clatterGain!: GainNode;
  private tireFilter!: BiquadFilterNode;
  private tireGain!: GainNode;

  private starterOsc!: OscillatorNode;
  private starterOsc2!: OscillatorNode;
  private starterFilter!: BiquadFilterNode;
  private starterGain!: GainNode;
  private starterMod!: OscillatorNode;
  private starterModGain!: GainNode;
  private starterFreqModGain!: GainNode;

  private whineOsc!: OscillatorNode;
  private whineFilter!: BiquadFilterNode;
  private whineGain!: GainNode;
  private axleOsc!: OscillatorNode;
  private axleFilter!: BiquadFilterNode;
  private axleGain!: GainNode;

  private squealOsc!: OscillatorNode;
  private squealOsc2!: OscillatorNode;
  private squealFilter!: BiquadFilterNode;
  private squealGain!: GainNode;
  private squealMod!: OscillatorNode;
  private squealModGain!: GainNode;

  private popBuf!: AudioBuffer;
  private clackBuf!: AudioBuffer;
  private pingBuf!: AudioBuffer;
  private grindBuf!: AudioBuffer;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.build();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  setVolume(v: number): void {
    this.volume = clamp(v, 0, 1);
    if (this.master && this.ctx && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  private build(): void {
    const ctx = this.ctx;
    if (!ctx || this.started) return;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -5;
    this.comp.ratio.value = 2.0;
    this.comp.attack.value = 0.015;
    this.comp.release.value = 0.25;
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    this.preGain = ctx.createGain();
    this.preGain.gain.value = 1.4;
    const subsonicHP = ctx.createBiquadFilter();
    subsonicHP.type = 'highpass';
    subsonicHP.frequency.value = 34;
    subsonicHP.Q.value = 0.7;

    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = makeTanhCurve(1.65);
    this.shaper.oversample = '2x';
    this.makeup = ctx.createGain();
    this.makeup.gain.value = 0.65;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 520;
    this.lowpass.Q.value = 0.85;

    this.peakManifold = ctx.createBiquadFilter();
    this.peakManifold.type = 'peaking';
    this.peakManifold.frequency.value = 115;
    this.peakManifold.Q.value = 2.2;
    this.peakManifold.gain.value = 4.2;

    this.peakPipe = ctx.createBiquadFilter();
    this.peakPipe.type = 'peaking';
    this.peakPipe.frequency.value = 260;
    this.peakPipe.Q.value = 1.8;
    this.peakPipe.gain.value = 2.6;

    this.exhDrive = ctx.createGain();
    this.exhDrive.gain.value = 1.0;
    this.exhShaper = ctx.createWaveShaper();
    this.exhShaper.curve = makeTanhCurve(1.25);
    this.exhShaper.oversample = '2x';
    this.exhMakeup = ctx.createGain();
    this.exhMakeup.gain.value = 1.0;

    this.chopGain = ctx.createGain();
    this.chopGain.gain.value = 1;
    this.modOsc = ctx.createOscillator();
    this.modOsc.type = 'sine';
    this.modOsc.frequency.value = 25;
    this.modDepth = ctx.createGain();
    this.modDepth.gain.value = 0;
    this.modOsc.connect(this.modDepth);
    this.modDepth.connect(this.chopGain.gain);
    this.modOsc.start();

    this.preGain.connect(subsonicHP);
    subsonicHP.connect(this.shaper);
    this.shaper.connect(this.makeup);
    this.makeup.connect(this.lowpass);
    this.lowpass.connect(this.peakManifold);
    this.peakManifold.connect(this.peakPipe);
    this.peakPipe.connect(this.exhDrive);
    this.exhDrive.connect(this.exhShaper);
    this.exhShaper.connect(this.exhMakeup);
    this.exhMakeup.connect(this.chopGain);
    this.chopGain.connect(this.engineGain);
    this.engineGain.connect(this.master);

    const makeOsc = (type: OscillatorType, gainVal: number): [OscillatorNode, GainNode] => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 20;
      const g = ctx.createGain();
      g.gain.value = gainVal;
      o.connect(g);
      g.connect(this.preGain);
      o.start();
      return [o, g];
    };

    [this.oscSub, this.gSub] = makeOsc('sine', 0.22);
    [this.oscBase, this.gBase] = makeOsc('sawtooth', 0.42);
    [this.osc2nd, this.g2nd] = makeOsc('sawtooth', 0.22);
    [this.osc3rd, this.g3rd] = makeOsc('triangle', 0.1);
    [this.osc4th, this.g4th] = makeOsc('sawtooth', 0.06);

    this.exhaustPulseOsc = ctx.createOscillator();
    this.exhaustPulseOsc.setPeriodicWave(makeAsymmetricPulseWave(ctx));
    this.exhaustPulseOsc.frequency.value = 30;
    this.exhaustPulseFilter = ctx.createBiquadFilter();
    this.exhaustPulseFilter.type = 'bandpass';
    this.exhaustPulseFilter.frequency.value = 160;
    this.exhaustPulseFilter.Q.value = 1.25;
    this.exhaustPulseGain = ctx.createGain();
    this.exhaustPulseGain.gain.value = 0;
    this.exhaustPulseOsc.connect(this.exhaustPulseFilter);
    this.exhaustPulseFilter.connect(this.exhaustPulseGain);
    this.exhaustPulseGain.connect(this.engineGain);
    this.exhaustPulseOsc.start();

    const noise = makeNoiseBuffer(ctx, 2);

    const srcIntake = ctx.createBufferSource();
    srcIntake.buffer = noise;
    srcIntake.loop = true;
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.frequency.value = 600;
    this.intakeFilter.Q.value = 0.7;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    srcIntake.connect(this.intakeFilter);
    this.intakeFilter.connect(this.intakeGain);
    this.intakeGain.connect(this.preGain);
    srcIntake.start();

    const srcClatter = ctx.createBufferSource();
    srcClatter.buffer = noise;
    srcClatter.loop = true;
    this.clatterFilter = ctx.createBiquadFilter();
    this.clatterFilter.type = 'bandpass';
    this.clatterFilter.frequency.value = 1500;
    this.clatterFilter.Q.value = 1.2;
    this.clatterGain = ctx.createGain();
    this.clatterGain.gain.value = 0;
    srcClatter.connect(this.clatterFilter);
    this.clatterFilter.connect(this.clatterGain);
    this.clatterGain.connect(this.engineGain);
    srcClatter.start();

    const srcTire = ctx.createBufferSource();
    srcTire.buffer = noise;
    srcTire.loop = true;
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 700;
    this.tireFilter.Q.value = 0.4;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;
    srcTire.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.preGain);
    srcTire.start();

    this.starterOsc = ctx.createOscillator();
    this.starterOsc.type = 'sawtooth';
    this.starterOsc.frequency.value = 640;
    this.starterOsc2 = ctx.createOscillator();
    this.starterOsc2.type = 'sawtooth';
    this.starterOsc2.frequency.value = 1230;
    this.starterFilter = ctx.createBiquadFilter();
    this.starterFilter.type = 'bandpass';
    this.starterFilter.frequency.value = 880;
    this.starterFilter.Q.value = 1.6;
    this.starterGain = ctx.createGain();
    this.starterGain.gain.value = 0;
    this.starterOsc.connect(this.starterFilter);
    this.starterOsc2.connect(this.starterFilter);
    this.starterFilter.connect(this.starterGain);
    this.starterGain.connect(this.master);

    this.starterMod = ctx.createOscillator();
    this.starterMod.type = 'sine';
    this.starterMod.frequency.value = 9;
    this.starterModGain = ctx.createGain();
    this.starterModGain.gain.value = 0;
    this.starterFreqModGain = ctx.createGain();
    this.starterFreqModGain.gain.value = 0;
    this.starterMod.connect(this.starterModGain);
    this.starterModGain.connect(this.starterGain.gain);
    this.starterMod.connect(this.starterFreqModGain);
    this.starterFreqModGain.connect(this.starterOsc.frequency);
    this.starterMod.start();
    this.starterOsc.start();
    this.starterOsc2.start();

    this.whineOsc = ctx.createOscillator();
    this.whineOsc.type = 'triangle';
    this.whineFilter = ctx.createBiquadFilter();
    this.whineFilter.type = 'bandpass';
    this.whineFilter.Q.value = 9;
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whineOsc.connect(this.whineFilter);
    this.whineFilter.connect(this.whineGain);
    this.whineGain.connect(this.master);
    this.whineOsc.start();

    this.axleOsc = ctx.createOscillator();
    this.axleOsc.type = 'sine';
    this.axleFilter = ctx.createBiquadFilter();
    this.axleFilter.type = 'bandpass';
    this.axleFilter.Q.value = 6;
    this.axleGain = ctx.createGain();
    this.axleGain.gain.value = 0;
    this.axleOsc.connect(this.axleFilter);
    this.axleFilter.connect(this.axleGain);
    this.axleGain.connect(this.master);
    this.axleOsc.start();

    this.squealOsc = ctx.createOscillator();
    this.squealOsc.type = 'sawtooth';
    this.squealOsc2 = ctx.createOscillator();
    this.squealOsc2.type = 'sawtooth';
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.Q.value = 2.4;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    this.squealOsc.connect(this.squealFilter);
    this.squealOsc2.connect(this.squealFilter);
    this.squealFilter.connect(this.squealGain);
    this.squealGain.connect(this.master);
    this.squealMod = ctx.createOscillator();
    this.squealMod.type = 'sine';
    this.squealMod.frequency.value = 11;
    this.squealModGain = ctx.createGain();
    this.squealModGain.gain.value = 0;
    this.squealMod.connect(this.squealModGain);
    this.squealModGain.connect(this.squealGain.gain);
    this.squealMod.start();
    this.squealOsc.start();
    this.squealOsc2.start();

    this.popBuf = makePopBuffer(ctx);
    this.clackBuf = makeClackBuffer(ctx);
    this.pingBuf = makePingBuffer(ctx);
    this.grindBuf = makeGrindBuffer(ctx);

    this.tPrev = ctx.currentTime;
    this.started = true;
  }

  update(a: AudioFrameInput): void {
    if (!this.started || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const dt = clamp(now - this.tPrev, 0.001, 0.1);
    this.tPrev = now;

    const rpm = clamp(a.rpm, 0, 9000);
    const fireHz = Math.max(rpm, 40) / 30;
    const disp = clamp(a.dispCc ?? 1500, 600, 3200);
    const pitchScale = Math.pow(1500 / disp, 0.35);
    const camDur = a.camDuration ?? 260;

    if (a.running && !a.cranking && camDur >= 274 && rpm < 1100) {
      const lopeEnv = clamp(1 - rpm / 1100, 0.15, 1) * (camDur < 290 ? 0.45 : 1);
      if (Math.random() < dt * 6) {
        this.lopeRate = camDur < 290 ? 3.8 + Math.random() * 0.4 : 3.5 + Math.random() * 1.5;
      }
      this.lopeT += dt * this.lopeRate;
      this.lopeAmt = Math.sin(this.lopeT * Math.PI * 2) * 0.055 * lopeEnv + (Math.random() - 0.5) * 0.02 * lopeEnv;
    } else {
      this.lopeT = 0;
      this.lopeAmt *= Math.pow(0.08, dt);
    }

    // Steady combustion frequency tracking: minimal idle wobble, rock-solid under RPM/load
    const jitScale = (rpm < 980 ? 0.0045 : 0.0005) * Math.sqrt(dt * 60);
    this.jit = this.jit * Math.pow(0.06, dt) + (Math.random() - 0.5) * jitScale;

    const fundHz = fireHz * pitchScale * (1 + clamp(this.jit, -0.006, 0.006) + this.lopeAmt);
    this.oscSub.frequency.setTargetAtTime(fundHz * 0.5, now, 0.015);
    this.oscBase.frequency.setTargetAtTime(fundHz, now, 0.015);
    this.osc2nd.frequency.setTargetAtTime(fundHz * 2, now, 0.015);
    this.osc3rd.frequency.setTargetAtTime(fundHz * 3, now, 0.015);
    this.osc4th.frequency.setTargetAtTime(fundHz * 4.01, now, 0.015);
    this.modOsc.frequency.setTargetAtTime(fundHz, now, 0.02);
    this.exhaustPulseOsc.frequency.setTargetAtTime(fundHz, now, 0.015);

    const isOverrun = Boolean(a.overrun) && a.running && rpm > 1100;
    const rawLoad = clamp(a.load, 0, 1);
    const load = isOverrun ? 0.04 : rawLoad;
    const revNorm = clamp(rpm / 6500, 0, 1.3);
    const active = a.running || a.cranking ? 1 : 0;

    this.gSub.gain.setTargetAtTime(
      0.22 * clamp(1 - rpm / 2600, 0.04, 1) * (0.55 + 0.45 * load) * active * (1 + clamp((disp - 1500) / 2500, 0, 0.45)),
      now,
      0.04
    );
    this.gBase.gain.setTargetAtTime((0.36 + 0.38 * load) * active, now, 0.04);
    this.g2nd.gain.setTargetAtTime((0.14 + 0.22 * load + revNorm * 0.16) * active, now, 0.04);
    this.g3rd.gain.setTargetAtTime((0.05 + revNorm * 0.11) * (0.35 + 0.65 * load) * active, now, 0.04);
    this.g4th.gain.setTargetAtTime(revNorm * 0.08 * (0.25 + 0.75 * load) * active, now, 0.04);

    const targetEngineGain = a.cranking
      ? 0.46
      : a.running
        ? (isOverrun ? 0.34 : 0.38 + 0.52 * load) * (0.7 + revNorm * 0.44)
        : 0;
    this.engineGain.gain.setTargetAtTime(targetEngineGain, now, a.running ? 0.045 : 0.16);
    this.preGain.gain.setTargetAtTime(isOverrun ? 0.95 + revNorm * 0.4 : 1.05 + load * 1.45 + revNorm * 0.65, now, 0.05);
    this.makeup.gain.setTargetAtTime(0.68 / (0.82 + load * 0.55), now, 0.05);
    this.lowpass.frequency.setTargetAtTime(
      clamp(
        isOverrun
          ? 210 + rpm * 0.22
          : 230 + rpm * 0.42 + load * 1650 + (a.cranking ? 180 : 0),
        180,
        7400
      ),
      now,
      0.045
    );

    const exhMm = clamp(a.exhaustMm ?? 43, 43, 63);
    const pipeFreq =
      a.exhaust === '421' || a.exhaust === '41'
        ? exhMm <= 51
          ? 180 + (51 - exhMm) * 1.875
          : 180 - (exhMm - 51) * 1.667
        : 310 - ((exhMm - 43) / 20) * 150;
    this.peakPipe.frequency.setTargetAtTime(pipeFreq, now, 0.08);
    this.exhaustPulseFilter.frequency.setTargetAtTime(clamp(115 + rpm * 0.065, 110, 520), now, 0.06);
    this.exhaustPulseGain.gain.setTargetAtTime(
      active * (isOverrun ? 0.12 : 0.16 + load * 0.22),
      now,
      0.04
    );

    // Subtle low-idle pulse + sport-cam lope only (zero AM tremolo buzz while driving)
    this.modDepth.gain.setTargetAtTime(
      a.cranking ? 0.16 : active * (0.06 * clamp(1 - rpm / 1050, 0, 1)) + active * Math.abs(this.lopeAmt) * 1.4,
      now,
      0.04
    );

    const indMult = a.induction === 'itb' ? 1.85 : a.induction === 'injector' ? 1.25 : 1;
    this.intakeFilter.frequency.setTargetAtTime(420 + rpm * 0.24 + load * 920, now, 0.05);
    this.intakeGain.gain.setTargetAtTime(active * (isOverrun ? 0.015 : load * (0.05 + revNorm * 0.11) * indMult), now, 0.04);

    const clatterVal = a.running ? (0.002 + 0.024 * Math.min(1, rpm / 6000)) * (0.5 + 0.5 * load) : a.cranking ? 0.004 : 0;
    this.clatterFilter.frequency.setTargetAtTime(1500 + 1000 * Math.min(1, rpm / 6000), now, 0.08);
    this.clatterGain.gain.setTargetAtTime(clatterVal, now, 0.06);

    // Starter & Bendix engagement
    const grindingStarter = a.cranking && a.running;
    const stGain = grindingStarter ? 0.16 : a.cranking ? 0.12 : 0;
    this.starterGain.gain.setTargetAtTime(stGain, now, 0.03);
    this.starterModGain.gain.setTargetAtTime(grindingStarter ? 0 : a.cranking ? 0.065 : 0, now, 0.03);
    this.starterFreqModGain.gain.setTargetAtTime(grindingStarter ? 0 : a.cranking ? 27 : 0, now, 0.03);
    if (a.cranking) {
      this.starterMod.frequency.setTargetAtTime(Math.max(4, fireHz), now, 0.05);
      const sHz = grindingStarter ? 1150 : 850;
      this.starterOsc.frequency.setTargetAtTime(sHz, now, 0.05);
      this.starterOsc2.frequency.setTargetAtTime(sHz * 1.92, now, 0.05);
      this.starterFilter.frequency.setTargetAtTime(grindingStarter ? 1400 : 1050, now, 0.05);
    }
    if (a.cranking && !this.prevCranking) {
      this.playOneShot(this.clackBuf, 0.55, 260);
      window.setTimeout(() => this.playOneShot(this.clackBuf, 0.3, 640), 55);
    }
    this.prevCranking = a.cranking;

    // Gearbox & axle whine
    const wHz = clamp(a.whineHz ?? 0, 60, 2400);
    const wLvl = clamp(a.whineLevel ?? 0, 0, 0.08);
    this.whineOsc.frequency.setTargetAtTime(wHz, now, 0.04);
    this.whineFilter.frequency.setTargetAtTime(wHz, now, 0.04);
    this.whineGain.gain.setTargetAtTime(wHz > 60 ? wLvl : 0, now, 0.07);

    const aHz = clamp(a.axleHz ?? 0, 40, 1600);
    const aLvl = clamp(a.axleLevel ?? 0, 0, 0.05);
    this.axleOsc.frequency.setTargetAtTime(aHz, now, 0.05);
    this.axleFilter.frequency.setTargetAtTime(aHz, now, 0.05);
    this.axleGain.gain.setTargetAtTime(aHz > 40 ? aLvl : 0, now, 0.09);

    // Tire squeal & rolling tire hum
    const sq = clamp(a.squeal ?? 0, 0, 1);
    const sqHz = 620 + 260 * sq;
    this.squealOsc.frequency.setTargetAtTime(sqHz, now, 0.05);
    this.squealOsc2.frequency.setTargetAtTime(sqHz * 1.53, now, 0.05);
    this.squealFilter.frequency.setTargetAtTime(sqHz * 1.26, now, 0.05);
    this.squealGain.gain.setTargetAtTime(sq > 0.04 ? 0.014 + sq * 0.03 : 0, now, 0.06);
    this.squealModGain.gain.setTargetAtTime(sq > 0.04 ? 0.006 + sq * 0.012 : 0, now, 0.06);
    this.squealMod.frequency.setTargetAtTime(11 + sq * 7, now, 0.1);

    const vKmh = Math.abs(a.speedKmh ?? 0);
    const tireHum = vKmh > 25 ? clamp((vKmh - 25) / 110, 0, 0.05) * (a.running ? 1 : 0.4) : 0;
    this.tireFilter.frequency.setTargetAtTime(500 + vKmh * 4.5, now, 0.15);
    this.tireGain.gain.setTargetAtTime(tireHum, now, 0.25);

    for (let i = 0; i < Math.min(a.misfireEvents, 4); i += 1) {
      this.playOneShot(this.popBuf, 0.5 + load * 0.3, 130);
    }
    for (let i = 0; i < Math.min(a.knockEvents, 4); i += 1) {
      this.playOneShot(this.pingBuf, 0.4, 3200);
    }
    if (a.grind) this.playOneShot(this.grindBuf, 0.5, 0);
    if (a.catchEvent) {
      this.playOneShot(this.popBuf, 0.65, 110);
    }
    if (a.keyClick) this.playOneShot(this.pingBuf, 0.12, 2600);
  }

  private playOneShot(buf: AudioBuffer, gainVal: number, cutoffHz: number): void {
    if (!this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = gainVal;
    if (cutoffHz > 0) {
      const f = this.ctx.createBiquadFilter();
      f.type = buf === this.pingBuf ? 'highpass' : 'lowpass';
      f.frequency.value = cutoffHz;
      src.connect(f);
      f.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(this.master);
    src.start();
    src.stop(this.ctx.currentTime + buf.duration + 0.05);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.started = false;
  }
}
