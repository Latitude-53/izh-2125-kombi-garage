import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IzhGarageScene, type LiveCarTelemetry } from '../scene/IzhGarageScene';
import { FUEL_LABELS, GEARBOX_OPTIONS, TIRE_OPTIONS } from '../sim/catalog';
import { tireRadiusFromSpec } from '../sim/drivetrainMath';
import {
  ChassisDyno,
  type DynoFrame,
  type DynoPhase,
  buildDynoVerdict,
  dinCorrectionFactor,
  exportDynoProtocolPng,
} from '../sim/dyno';
import { createEngineModel } from '../sim/engineModel';
import type {
  DashboardLightsState,
  DynoSheet,
  FaceliftStyle,
  PartStyleConfig,
  SimSnapshot,
  VehicleConfig,
} from '../sim/types';
import { DynoChartCanvas } from './Charts';

interface DynoStandViewProps {
  cfg: VehicleConfig;
  snap: SimSnapshot;
  ambientC: number;
  altitudeM: number;
  bodyColorId: string;
  facelift: FaceliftStyle;
  lights: DashboardLightsState;
  partStyles: PartStyleConfig;
  onFastWarmUp: () => void;
}

const PHASE_LABELS: Record<DynoFrame['phase'], string> = {
  idle: 'Ожидание на барабанах',
  stab: 'Стабилизация 1850 об/мин',
  pull: 'Разгон WOT до отсечки',
  coast: 'Выбег КПП и моста',
  brake: 'Торможение барабанов',
  report: 'Протокол DIN 70020 готов',
};

export const DynoStandView: React.FC<DynoStandViewProps> = ({
  cfg,
  snap,
  ambientC,
  altitudeM,
  bodyColorId,
  facelift,
  lights,
  partStyles,
  onFastWarmUp,
}) => {
  const dynoRef = useRef<ChassisDyno | null>(null);
  const dynoLiveRef = useRef<LiveCarTelemetry>({
    speedMs: 0,
    accelG: 0,
    gear: 0,
    pedalBrake: 0,
    rpm: 850,
    coolantC: 82,
    choke: 0,
    cutoffFlash: 0,
  });

  const [frame, setFrame] = useState<DynoFrame>({
    phase: 'idle',
    rpm: 850,
    drumRpm: 0,
    kmh: 0,
    whp: 0,
    bhp: 0,
    tqWheel: 0,
    lossNm: 0,
    knock: 0,
    throttle: 0,
    countdown: 0,
    phaseProgress: 0,
    squat: 0,
    glow: 0,
    exhaust: 0,
    cutoffFlash: 0,
  });
  const [liveTrace, setLiveTrace] = useState<{ rpm: number; whp: number; bhp: number }[]>([]);
  const [archive, setArchive] = useState<DynoSheet[]>([]);
  const [activeSheet, setActiveSheet] = useState<DynoSheet | null>(null);
  const [overlaySheet, setOverlaySheet] = useState<DynoSheet | null>(null);
  const [logLines, setLogLines] = useState<string[]>([
    'Стенд откалиброван по DIN 70020. Прогрей мотор и нажми «Начать замер».',
  ]);

  const frameRef = useRef<DynoFrame>(frame);
  frameRef.current = frame;
  const archiveLenRef = useRef(archive.length);
  archiveLenRef.current = archive.length;
  const cfgLabelRef = useRef({ presetId: cfg.presetId, bore: cfg.engine.bore, stroke: cfg.engine.stroke });
  cfgLabelRef.current = { presetId: cfg.presetId, bore: cfg.engine.bore, stroke: cfg.engine.stroke };

  const gearbox = GEARBOX_OPTIONS.find((g) => g.id === cfg.gearboxId) ?? GEARBOX_OPTIONS[0];
  const gears = gearbox.id === 'custom' ? cfg.customGears : gearbox.gears;
  const directGearIdx = gears.findIndex((g) => Math.abs(g - 1) < 0.08);
  const testGearIdx = directGearIdx >= 0 ? directGearIdx : Math.max(0, gears.length - 2);
  const directGear = gears[testGearIdx] ?? 1;
  const wheelRadius = cfg.tireCustom
    ? tireRadiusFromSpec(cfg.tireCustom)
    : (TIRE_OPTIONS.find((t) => t.id === cfg.tireId)?.radius ?? 0.283);

  const engineModel = useMemo(
    () => createEngineModel(cfg.engine, { altitudeM, ambientC }),
    [cfg.engine, altitudeM, ambientC]
  );
  const modelSpec = useMemo(() => engineModel.spec(), [engineModel]);
  const baselinePoints = useMemo(() => engineModel.wotCurve(100), [engineModel]);
  const currentKDin = useMemo(() => dinCorrectionFactor(ambientC, altitudeM), [ambientC, altitudeM]);

  const buildDynoInstance = () => {
    const model = createEngineModel(cfg.engine, { altitudeM, ambientC });
    return new ChassisDyno({
      model,
      fd: cfg.fd,
      gearTop: directGear,
      tireR: wheelRadius,
      fuel: cfg.fuel,
      lightFlywheel: cfg.engine.tuning.lightFlywheel,
      wearPct: snap.wearPct,
      ambientC,
      altitudeM,
      coolantC: Math.max(snap.tempC, 75),
    });
  };

  const startPull = () => {
    const d = buildDynoInstance();
    d.start();
    dynoRef.current = d;
    setActiveSheet(null);
    setLiveTrace([]);
    setFrame(d.frame());
    setLogLines([...d.logLines]);
  };

  const abortPull = () => {
    dynoRef.current = null;
    dynoLiveRef.current.speedMs = 0;
    dynoLiveRef.current.accelG = 0;
    dynoLiveRef.current.rpm = 850;
    dynoLiveRef.current.cutoffFlash = 0;
    setFrame((f) => ({ ...f, phase: 'idle', rpm: 850, kmh: 0, whp: 0, bhp: 0, squat: 0 }));
    setLogLines((prev) => ['Заезд прерван оператором.', ...prev]);
  };

  useEffect(() => {
    let rafId = 0;
    let prevT = performance.now();
    let lastTraceSync = prevT;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.002, (now - prevT) / 1000));
      prevT = now;

      const d = dynoRef.current;
      if (d && d.phase !== 'idle' && d.phase !== 'report') {
        const subSteps = 4;
        for (let s = 0; s < subSteps; s += 1) {
          d.step(dt / subSteps);
        }
        const curFrame = d.frame();
        frameRef.current = curFrame;
        setFrame(curFrame);
        setLogLines([...d.logLines]);

        if (now - lastTraceSync >= 50) {
          lastTraceSync = now;
          setLiveTrace(d.trace);
        }

        // Feed live 3D dyno bay scene telemetry
        dynoLiveRef.current.speedMs = curFrame.kmh / 3.6;
        dynoLiveRef.current.accelG = curFrame.squat * 0.95;
        dynoLiveRef.current.pedalBrake = curFrame.phase === 'brake' ? 1 : 0;
        dynoLiveRef.current.rpm = curFrame.rpm;
        dynoLiveRef.current.gear = curFrame.phase === 'coast' ? 0 : 4;
        dynoLiveRef.current.cutoffFlash = curFrame.cutoffFlash;
        dynoLiveRef.current.vibration = curFrame.throttle * 0.35;

        if ((d.phase as DynoPhase) === 'report' && d.sheet) {
          dynoLiveRef.current.speedMs = 0;
          dynoLiveRef.current.accelG = 0;
          dynoLiveRef.current.pedalBrake = 0;
          dynoLiveRef.current.cutoffFlash = 0;
          const meta = cfgLabelRef.current;
          const finished: DynoSheet = {
            ...d.sheet,
            label: `${meta.presetId} · ${((meta.bore * meta.bore * Math.PI * 0.25 * meta.stroke * 4) / 1000).toFixed(0)} см³`,
            n: archiveLenRef.current + 1,
          };
          setActiveSheet(finished);
          setLiveTrace(d.trace);
          setArchive((prev) => [finished, ...prev].slice(0, 8));
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const running = frame.phase !== 'idle' && frame.phase !== 'report';
  const verdict = activeSheet ? buildDynoVerdict(activeSheet) : [];
  const coolantReady = snap.tempC >= 72;

  return (
    <div className="flex h-full min-h-0 flex-col p-2.5 sm:p-3">
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#2b2b2b] pb-2">
        <div>
          <span className="izh-kicker izh-kicker-red">Инерционный 3D-диностенд · DIN 70020</span>
          <h2 className="mt-0.5 font-serif text-base font-bold sm:text-lg">
            Замер с колёс (WHP), выбег трансмиссии и протокол BHP
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={onFastWarmUp} className="izh-btn px-2 py-1 text-[10px]">
            Прогреть ДВС (82°C)
          </button>
          {!running ? (
            <button
              type="button"
              data-testid="btn-dyno-start"
              onClick={startPull}
              className="izh-btn border-[#c1272d] bg-[#c1272d] px-3 py-1 text-[10.5px] text-white"
            >
              ▶ Начать замер
            </button>
          ) : (
            <button
              type="button"
              onClick={abortPull}
              className="izh-btn border-[#2b2b2b] bg-[#2b2b2b] px-3 py-1 text-[10.5px] text-white"
            >
              ■ Прервать замер
            </button>
          )}
          {activeSheet && (
            <button
              type="button"
              onClick={() => exportDynoProtocolPng(activeSheet)}
              className="izh-btn border-[#1d5c8f] bg-[#1d5c8f] px-2.5 py-1 text-[10px] text-white"
            >
              Скачать PNG протокол
            </button>
          )}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[1.08fr_0.92fr]">
        {/* Left: True 3D Dyno Bay + Live Counters + Dual-Axis Dyno Chart */}
        <div className="flex min-h-0 flex-col gap-2">
          <div className="relative min-h-[180px] flex-[1.05]">
            <IzhGarageScene
              env="rollers"
              dynoRollers
              bodyColorId={bodyColorId}
              facelift={facelift}
              suspDrop={cfg.suspDrop}
              lights={lights}
              partStyles={partStyles}
              engine={cfg.engine}
              liveRef={dynoLiveRef}
              initialView="side"
              hideColorBar
              heightClass="h-full min-h-[180px]"
            />
            <div
              data-testid="dyno-phase-label"
              className={`pointer-events-none absolute right-9 top-2 flex h-[22px] items-center border px-2 font-mono text-[9.5px] font-bold uppercase leading-none ${
                frame.phase === 'pull'
                  ? 'border-[#ef4444] bg-[#c1272d] text-white'
                  : 'border-[#f4efe6]/40 bg-[#181c20]/90 text-[#f4efe6]'
              }`}
            >
              {PHASE_LABELS[frame.phase]}
            </div>
            {running && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-[#181c20]/70">
                <div
                  className="h-full bg-[#c1272d] transition-[width] duration-75"
                  style={{ width: `${Math.round(frame.phaseProgress * 100)}%` }}
                />
              </div>
            )}
          </div>

          <div className="grid shrink-0 grid-cols-4 gap-1.5">
            {[
              ['ОБОРОТЫ', `${Math.round(frame.rpm)}`],
              ['СКОРОСТЬ', `${Math.round(frame.kmh)} км/ч`],
              ['НА КОЛЁСАХ', `${frame.whp.toFixed(1)} л.с.`],
              ['МАХОВИК DIN', `${frame.bhp.toFixed(1)} л.с.`],
            ].map(([k, v]) => (
              <div key={k} className="border border-[#2b2b2b] bg-[#fbf8f1] px-2 py-1">
                <div className="font-mono text-[8.5px] font-bold text-[#6b6353]">{k}</div>
                <div className="font-mono text-[11.5px] font-bold tabular-nums text-[#2b2b2b]">{v}</div>
              </div>
            ))}
          </div>

          <div className="tech-paper flex min-h-[195px] flex-1 flex-col p-2">
            <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-2 font-mono text-[9.5px]">
              <div className="flex flex-wrap items-center gap-2.5 font-bold">
                <span className="text-[#c1272d]">— DIN BHP</span>
                <span className="text-[#b45309]">-- WHP колёса</span>
                <span className="text-[#1d5c8f]">— Момент Н·м</span>
                {overlaySheet && (
                  <span className="text-[#6b6353]">· Наложение: №{overlaySheet.n}</span>
                )}
              </div>
              <span className="text-[#6b6353]">
                {testGearIdx + 1}-я · i = {(directGear * cfg.fd).toFixed(2)}
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <DynoChartCanvas
                activeSheet={activeSheet}
                overlaySheet={overlaySheet}
                liveTrace={liveTrace}
                baselinePoints={baselinePoints}
                redline={modelSpec.redline}
                running={running}
                liveRpm={frame.rpm}
                heightClass="h-full min-h-[160px]"
              />
            </div>
          </div>
        </div>

        {/* Right: Calibration Passport / Official Protocol + Archive + Log */}
        <div className="flex min-h-0 flex-col gap-2">
          {activeSheet ? (
            <div className="izh-card shrink-0 space-y-2 p-2.5" data-testid="dyno-report-card">
              <div className="flex items-center justify-between border-b border-[#2b2b2b]/25 pb-1">
                <span className="font-mono text-[10.5px] font-bold text-[#c1272d]">
                  ПРОТОКОЛ ЗАМЕРА №{activeSheet.n} · kDIN {activeSheet.kDin.toFixed(3)}
                </span>
                <span className="font-mono text-[9.5px] text-[#6b6353]">
                  {FUEL_LABELS[activeSheet.fuel]} · tОЖ {Math.round(activeSheet.coolantC)}°C · {activeSheet.pullTimeS.toFixed(1)} с
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px] sm:grid-cols-4">
                <div className="border border-[#c1272d]/40 bg-[#fffcf4] p-1.5">
                  <div className="text-[8.5px] text-[#6b6353]">Мощность DIN</div>
                  <b className="tabular-nums text-[#c1272d]">{activeSheet.peakBhp.toFixed(1)} л.с.</b>
                  <div className="text-[8.5px]">@ {activeSheet.peakBhpRpm}</div>
                </div>
                <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                  <div className="text-[8.5px] text-[#6b6353]">На колёсах</div>
                  <b className="tabular-nums">{activeSheet.peakWhp.toFixed(1)} л.с.</b>
                  <div className="text-[8.5px]">@ {activeSheet.peakWhpRpm}</div>
                </div>
                <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                  <div className="text-[8.5px] text-[#6b6353]">Момент</div>
                  <b className="tabular-nums text-[#1d5c8f]">{activeSheet.peakTqNm.toFixed(0)} Н·м</b>
                  <div className="text-[8.5px]">@ {activeSheet.peakTqRpm}</div>
                </div>
                <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                  <div className="text-[8.5px] text-[#6b6353]">Потери выбега</div>
                  <b className="tabular-nums">{activeSheet.lossPct.toFixed(1)}%</b>
                  <div className="text-[8.5px]">({activeSheet.lossHp.toFixed(1)} л.с.)</div>
                </div>
              </div>

              <div className="space-y-0.5 border-t border-[#2b2b2b]/20 pt-1.5 font-mono text-[10px]">
                {verdict.map((line, i) => (
                  <div key={i}>• {line}</div>
                ))}
              </div>
            </div>
          ) : (
            <div className="izh-card shrink-0 space-y-2 p-2.5">
              <div className="flex items-center justify-between border-b border-[#2b2b2b]/20 pb-1 font-mono text-[10px]">
                <span className="font-bold uppercase text-[#2b2b2b]">Паспорт стендовой подготовки</span>
                <span className={coolantReady ? 'font-bold text-[#266b38]' : 'font-bold text-[#b45309]'}>
                  {coolantReady ? `✓ Прогрет ${Math.round(snap.tempC)}°C` : `▲ Холодный ${Math.round(snap.tempC)}°C`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] sm:grid-cols-4">
                <div className="border border-[#2b2b2b]/20 bg-[#f4efe6] p-1.5">
                  <div className="text-[8px] text-[#6b6353]">Сборка ДВС</div>
                  <b className="tabular-nums">{(modelSpec.displacementL * 1000).toFixed(0)} см³ · {modelSpec.compression.toFixed(1)}:1</b>
                </div>
                <div className="border border-[#2b2b2b]/20 bg-[#f4efe6] p-1.5">
                  <div className="text-[8px] text-[#6b6353]">Передача замера</div>
                  <b className="tabular-nums">{testGearIdx + 1}-я · i {(directGear * cfg.fd).toFixed(2)}</b>
                </div>
                <div className="border border-[#2b2b2b]/20 bg-[#f4efe6] p-1.5">
                  <div className="text-[8px] text-[#6b6353]">Поправка DIN</div>
                  <b className="tabular-nums">k = {currentKDin.toFixed(3)}</b>
                </div>
                <div className="border border-[#2b2b2b]/20 bg-[#f4efe6] p-1.5">
                  <div className="text-[8px] text-[#6b6353]">Условия и бак</div>
                  <b className="tabular-nums">{ambientC}°C · {FUEL_LABELS[cfg.fuel]}</b>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                <div className="border border-[#c1272d]/25 bg-[#fffcf4] p-1.5">
                  <div className="text-[8px] text-[#6b6353]">Ожидаемый BHP</div>
                  <b className="tabular-nums text-[#c1272d]">~{Math.round(modelSpec.peakPowerHp)} л.с.</b>
                  <div className="text-[8.5px] text-[#6b6353]">@ {modelSpec.peakPowerRpm}</div>
                </div>
                <div className="border border-[#1d5c8f]/25 bg-[#fbf8f1] p-1.5">
                  <div className="text-[8px] text-[#6b6353]">Ожидаемый Mmax</div>
                  <b className="tabular-nums text-[#1d5c8f]">~{Math.round(modelSpec.peakTorqueNm)} Н·м</b>
                  <div className="text-[8.5px] text-[#6b6353]">@ {modelSpec.peakTorqueRpm}</div>
                </div>
                <div className="border border-[#2b2b2b]/20 bg-[#fbf8f1] p-1.5">
                  <div className="text-[8px] text-[#6b6353]">Колёса и отсечка</div>
                  <b className="tabular-nums">R {(wheelRadius * 1000).toFixed(0)} мм</b>
                  <div className="text-[8.5px] text-[#6b6353]">{modelSpec.redline} об/мин</div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1 font-mono text-[9px]">
                {[
                  ['1. Стаб.', '1850 об/м', frame.phase === 'stab'],
                  ['2. Разгон', 'WOT до отсечки', frame.phase === 'pull'],
                  ['3. Выбег', 'Потери КПП', frame.phase === 'coast'],
                  ['4. Отчёт', 'DIN 70020', false],
                ].map(([st, desc, active]) => (
                  <div
                    key={String(st)}
                    className={`border px-1.5 py-1 ${
                      active
                        ? 'border-[#c1272d] bg-[#fee2e2] font-bold text-[#9e1b20]'
                        : 'border-[#2b2b2b]/20 bg-[#fbf8f1] text-[#6b6353]'
                    }`}
                  >
                    <div className="font-bold text-[#2b2b2b]">{st}</div>
                    <div>{desc}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Past Archive Runs (with Overlay comparison toggle) */}
          <div className="izh-card flex min-h-0 flex-1 flex-col p-2.5">
            <div className="mb-1.5 flex shrink-0 items-center justify-between font-mono text-[9.5px] font-bold uppercase text-[#6b6353]">
              <span>Архив заездов ({archive.length})</span>
              {overlaySheet && (
                <button
                  type="button"
                  onClick={() => setOverlaySheet(null)}
                  className="text-[#c1272d] underline"
                >
                  Снять наложение
                </button>
              )}
            </div>
            {archive.length === 0 ? (
              <div className="flex flex-1 flex-col justify-between gap-2 font-mono text-[10px] text-[#6b6353]">
                <p>
                  После завершения цикла замера (разгон WOT + выбег на нейтрали) протокол сохраняется в архив для наложения кривых «до / после» тюнинга.
                </p>
                <div className="grid grid-cols-2 gap-1.5 border-t border-[#2b2b2b]/15 pt-2 text-[9.5px]">
                  <div className="border border-dashed border-[#2b2b2b]/30 bg-[#f4efe6]/70 px-2 py-1.5">
                    <b className="text-[#2b2b2b]">Коррекция DIN 70020</b>
                    <div>Учёт {ambientC}°C и {altitudeM} м над ур. моря</div>
                  </div>
                  <div className="border border-dashed border-[#2b2b2b]/30 bg-[#f4efe6]/70 px-2 py-1.5">
                    <b className="text-[#2b2b2b]">Выбег трансмиссии</b>
                    <div>Прямой замер потерь в КПП и гипоидном мосту</div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                {archive.map((item, idx) => {
                  const isActive = activeSheet?.ts === item.ts && activeSheet?.n === item.n;
                  const isOverlay = overlaySheet?.ts === item.ts && overlaySheet?.n === item.n;
                  return (
                    <div
                      key={item.ts + idx}
                      className={`flex items-center justify-between gap-1.5 border px-2 py-1 font-mono text-[10px] ${
                        isActive ? 'border-[#c1272d] bg-[#fffcf4]' : 'border-[#2b2b2b]/25 bg-[#f4efe6]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveSheet(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        №{item.n} · <b>{item.peakBhp.toFixed(1)} л.с.</b> ({item.peakWhp.toFixed(1)} WHP) ·{' '}
                        {item.peakTqNm.toFixed(0)} Н·м · потери {item.lossPct.toFixed(1)}%
                      </button>
                      {!isActive && activeSheet && (
                        <button
                          type="button"
                          onClick={() => setOverlaySheet(isOverlay ? null : item)}
                          className={`izh-btn px-1.5 py-0.5 text-[9px] ${isOverlay ? 'border-[#1d5c8f] bg-[#1d5c8f] text-white' : ''}`}
                        >
                          {isOverlay ? 'Наложен' : 'Наложить'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Operator Log */}
          <div className="izh-card flex h-[128px] shrink-0 flex-col p-2.5">
            <div className="mb-1 shrink-0 font-mono text-[9.5px] font-bold uppercase text-[#6b6353]">
              Журнал стенда
            </div>
            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto font-mono text-[10px]">
              {logLines.map((l, idx) => (
                <div key={idx}>• {l}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
