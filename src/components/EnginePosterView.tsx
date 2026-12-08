import React, { useMemo, useState } from 'react';
import { Engine3DScene } from '../scene/Engine3DScene';
import type { LiveCarTelemetry } from '../scene/IzhGarageScene';
import { ENGINE_CONSTANTS } from '../sim/catalog';
import { sampleValveLiftCurve, valveLiftAtDeg } from '../sim/chartMath';
import { calcCamPhaseTiming, cylinderVolumeCc, pistonTravelMm } from '../sim/engineModel';
import type { EngineConfig, EngineSpec, SimSnapshot } from '../sim/types';
import { EngineCutawayCanvas, type CutawayStyle } from './EngineCutawayCanvas';

interface EnginePosterViewProps {
  engine: EngineConfig;
  spec: EngineSpec;
  gearboxId?: string;
  snap: SimSnapshot;
  snapRef: React.MutableRefObject<SimSnapshot>;
  liveRef?: React.MutableRefObject<LiveCarTelemetry>;
}

type PosterRenderMode = '3d' | 'engraving' | 'crt';

export const EnginePosterView: React.FC<EnginePosterViewProps> = ({
  engine,
  spec,
  gearboxId,
  snap,
  snapRef,
  liveRef,
}) => {
  const [renderMode, setRenderMode] = useState<PosterRenderMode>('3d');
  const [manualLock, setManualLock] = useState(false);
  const [crankDeg, setCrankDeg] = useState(0);
  const [explodeFrac, setExplodeFrac] = useState(0);
  const [cutawayOpen, setCutawayOpen] = useState(true);

  const camDuration = engine.camDuration ?? 260;
  const camLift = engine.camLift ?? 9.5;
  const camShift = engine.camPhaseShift ?? 0;

  const cam = calcCamPhaseTiming(camDuration, camLift, camShift);
  const thetaRad = (crankDeg * Math.PI) / 180;
  const curTravelMm = pistonTravelMm(thetaRad, engine.stroke, ENGINE_CONSTANTS.rodLengthMm);
  const curVolCc = cylinderVolumeCc(
    thetaRad,
    engine.bore,
    engine.stroke,
    spec.compression,
    ENGINE_CONSTANTS.rodLengthMm
  );

  const liftCurve = useMemo(
    () => sampleValveLiftCurve(camDuration, camLift, camShift, 10),
    [camDuration, camLift, camShift]
  );
  const liveValve = useMemo(
    () => valveLiftAtDeg(crankDeg, camDuration, camLift, camShift),
    [crankDeg, camDuration, camLift, camShift]
  );

  const liftSvgPaths = useMemo(() => {
    const plotL = 28;
    const plotR = 352;
    const plotT = 10;
    const plotB = 84;
    const pw = plotR - plotL;
    const ph = plotB - plotT;
    const maxMm = Math.max(12, Math.ceil(camLift + 1));

    const mapX = (d: number) => plotL + (d / 720) * pw;
    const mapY = (mm: number) => plotB - (mm / maxMm) * ph;

    const exPts = liftCurve.map((p) => `${mapX(p.deg).toFixed(1)},${mapY(p.exhaustMm).toFixed(1)}`).join(' ');
    const inPts = liftCurve.map((p) => `${mapX(p.deg).toFixed(1)},${mapY(p.intakeMm).toFixed(1)}`).join(' ');

    const exArea = `M ${mapX(0).toFixed(1)} ${plotB} L ${liftCurve
      .map((p) => `${mapX(p.deg).toFixed(1)} ${mapY(p.exhaustMm).toFixed(1)}`)
      .join(' L ')} L ${mapX(720).toFixed(1)} ${plotB} Z`;
    const inArea = `M ${mapX(0).toFixed(1)} ${plotB} L ${liftCurve
      .map((p) => `${mapX(p.deg).toFixed(1)} ${mapY(p.intakeMm).toFixed(1)}`)
      .join(' L ')} L ${mapX(720).toFixed(1)} ${plotB} Z`;

    return { plotL, plotR, plotT, plotB, pw, ph, maxMm, mapX, mapY, exPts, inPts, exArea, inArea };
  }, [liftCurve, camLift]);

  const crankHandAngleRad = ((crankDeg - 90) * Math.PI) / 180;

  return (
    <div className="flex h-full min-h-0 flex-col p-2.5 sm:p-3">
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#2b2b2b] pb-2">
        <div>
          <span className="izh-kicker">Плакат-разрез · КШМ и ГРМ УЗАМ</span>
          <h2 className="mt-0.5 font-serif text-base font-bold sm:text-lg">
            Кинематика 0–720° ({engine.bore}×{engine.stroke} мм · {(spec.displacementL * 1000).toFixed(0)} см³)
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-active={renderMode === '3d'}
            onClick={() => setRenderMode('3d')}
            className="izh-btn px-2 py-1 text-[10px]"
          >
            3D Разрез ДВС
          </button>
          <button
            type="button"
            data-active={renderMode === 'engraving'}
            onClick={() => setRenderMode('engraving')}
            className="izh-btn px-2 py-1 text-[10px]"
          >
            Гравюра 2D
          </button>
          <button
            type="button"
            data-active={renderMode === 'crt'}
            onClick={() => setRenderMode('crt')}
            className="izh-btn px-2 py-1 text-[10px]"
          >
            Осциллограф
          </button>
          {renderMode === '3d' && (
            <button
              type="button"
              data-active={cutawayOpen}
              onClick={() => setCutawayOpen((v) => !v)}
              className="izh-btn px-2 py-1 text-[10px]"
            >
              {cutawayOpen ? 'Срез блока: ВКЛ' : 'Закрытый блок'}
            </button>
          )}
          <button
            type="button"
            data-active={manualLock}
            onClick={() => setManualLock((v) => !v)}
            className="izh-btn px-2 py-1 text-[10px]"
          >
            {manualLock ? 'Живой ход (авто)' : 'Ручная прокрутка'}
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[1.25fr_0.95fr]">
        {/* Left: 3D Engine Scene / 2D Blueprint + Crank & Explode Controls */}
        <div className="flex min-h-0 flex-col gap-2">
          <div className="min-h-[240px] flex-1">
            {renderMode === '3d' ? (
              <Engine3DScene
                engine={engine}
                compression={spec.compression}
                gearboxId={gearboxId}
                snapRef={snapRef}
                liveRef={liveRef}
                manualCrankDeg={manualLock ? crankDeg : null}
                explodeFrac={explodeFrac}
                cutawayOpen={cutawayOpen}
                heightClass="h-full min-h-[240px]"
              />
            ) : (
              <EngineCutawayCanvas
                engine={engine}
                compression={spec.compression}
                snapRef={snapRef}
                liveRef={liveRef}
                styleMode={renderMode as CutawayStyle}
                manualCrankDeg={manualLock ? crankDeg : null}
                heightClass="h-full min-h-[240px]"
              />
            )}
          </div>

          <div className="izh-card shrink-0 p-2">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
              <span className="font-bold">
                Коленвал: {manualLock ? `${crankDeg}° (${liveValve.phaseName})` : `${Math.round(snap.rpm)} об/м`}
              </span>
              <div className="flex flex-wrap gap-1">
                {[
                  [0, 'ВМТ 0°'],
                  [180, 'НМТ 180°'],
                  [360, 'Перекр. 360°'],
                ].map(([d, label]) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setManualLock(true);
                      setCrankDeg(Number(d));
                    }}
                    className="izh-btn px-1.5 py-0.5 text-[9px]"
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setManualLock(true);
                    setCrankDeg((d) => (d + 15) % 720);
                  }}
                  className="izh-btn px-1.5 py-0.5 text-[9px]"
                >
                  +15°
                </button>
              </div>
            </div>
            <div className={`grid gap-2 ${renderMode === '3d' ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <input
                type="range"
                min={0}
                max={719}
                value={crankDeg}
                onChange={(e) => {
                  setManualLock(true);
                  setCrankDeg(Number(e.target.value));
                }}
                aria-label="Угол поворота коленвала 0-720 градусов"
                className="izh-range"
              />
              {renderMode === '3d' && (
                <div className="flex items-center gap-2 font-mono text-[9.5px]">
                  <span className="shrink-0 font-bold text-[#6b6353]">Разборка 3D:</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(explodeFrac * 100)}
                    onChange={(e) => setExplodeFrac(Number(e.target.value) / 100)}
                    aria-label="Разборка 3D узлов двигателя"
                    className="izh-range"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Valve Timing Diagram + Lift Curve 0..720 + KShM Specs (Zero Empty Gap) */}
        <div className="flex min-h-0 flex-col gap-2">
          <div className="tech-paper flex min-h-0 flex-1 flex-col justify-between p-2.5">
            <div className="flex shrink-0 items-center justify-between font-mono text-[10px] font-bold">
              <span>ФАЗЫ ГРМ И ПОДЪЁМ КЛАПАНОВ</span>
              <span className="text-[#c1272d]">Перекрытие {Math.round(cam.overlapDeg)}°</span>
            </div>

            {/* Circular Phase Diagram + Live Crank Needle */}
            <div className="my-1 grid min-h-0 flex-1 grid-cols-[1fr_auto] items-center gap-2.5">
              <svg viewBox="0 0 240 166" className="mx-auto h-full max-h-[212px] w-full max-w-[280px]">
                <circle cx="120" cy="83" r="62" fill="none" stroke="#2b2b2b" strokeWidth="1.2" />
                <circle cx="120" cy="83" r="32" fill="none" stroke="rgba(43,43,43,0.12)" strokeWidth="1" />
                <line x1="120" y1="14" x2="120" y2="152" stroke="#6b6353" strokeDasharray="3 3" />
                <line x1="50" y1="83" x2="190" y2="83" stroke="#6b6353" strokeDasharray="3 3" />
                <text x="120" y="10" fontSize="9.5" fontFamily="monospace" fontWeight="bold" textAnchor="middle" fill="#2b2b2b">
                  ВМТ
                </text>
                <text x="120" y="163" fontSize="9.5" fontFamily="monospace" fontWeight="bold" textAnchor="middle" fill="#2b2b2b">
                  НМТ
                </text>

                {(() => {
                  const startRad = ((-cam.ivoDeg - 90) * Math.PI) / 180;
                  const endRad = ((180 + cam.ivcDeg - 90) * Math.PI) / 180;
                  const r = 51;
                  const x1 = 120 + r * Math.cos(startRad);
                  const y1 = 83 + r * Math.sin(startRad);
                  const x2 = 120 + r * Math.cos(endRad);
                  const y2 = 83 + r * Math.sin(endRad);
                  return (
                    <path
                      d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 1 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                      fill="none"
                      stroke="#1d5c8f"
                      strokeWidth="6.5"
                      strokeOpacity="0.88"
                    />
                  );
                })()}

                {(() => {
                  const startRad = ((180 - cam.evoDeg - 90) * Math.PI) / 180;
                  const endRad = ((360 + cam.evcDeg - 90) * Math.PI) / 180;
                  const r = 39;
                  const x1 = 120 + r * Math.cos(startRad);
                  const y1 = 83 + r * Math.sin(startRad);
                  const x2 = 120 + r * Math.cos(endRad);
                  const y2 = 83 + r * Math.sin(endRad);
                  return (
                    <path
                      d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 1 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                      fill="none"
                      stroke="#c1272d"
                      strokeWidth="6.5"
                      strokeOpacity="0.88"
                    />
                  );
                })()}

                {manualLock && (
                  <line
                    x1="120"
                    y1="83"
                    x2={(120 + 58 * Math.cos(crankHandAngleRad)).toFixed(1)}
                    y2={(83 + 58 * Math.sin(crankHandAngleRad)).toFixed(1)}
                    stroke="#b45309"
                    strokeWidth="2.2"
                  />
                )}
                <circle cx="120" cy="83" r="4.2" fill="#2b2b2b" />
              </svg>

              <div className="flex min-w-[122px] flex-col gap-1.5 pr-1 font-mono text-[9.5px]">
                <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] px-2 py-1.5">
                  <div className="text-[8px] uppercase text-[#6b6353]">Распредвал</div>
                  <b className="tabular-nums">{camDuration}° / {camLift.toFixed(1)} мм</b>
                </div>
                <div className="border border-[#1d5c8f]/35 bg-[#fbf8f1] px-2 py-1.5">
                  <div className="text-[8px] uppercase text-[#1d5c8f]">Ход впуска</div>
                  <b className="tabular-nums text-[#1d5c8f]">{liveValve.intakeMm.toFixed(1)} мм</b>
                </div>
                <div className="border border-[#c1272d]/35 bg-[#fbf8f1] px-2 py-1.5">
                  <div className="text-[8px] uppercase text-[#c1272d]">Ход выпуска</div>
                  <b className="tabular-nums text-[#c1272d]">{liveValve.exhaustMm.toFixed(1)} мм</b>
                </div>
                <div className="border border-[#2b2b2b]/20 bg-[#f4efe6] px-2 py-1">
                  <div className="text-[8px] uppercase text-[#6b6353]">Такт ({crankDeg}°)</div>
                  <b className="text-[9px]">{liveValve.phaseName}</b>
                </div>
              </div>
            </div>

            {/* Valve Lift Profile Chart 0..720 deg */}
            <div className="shrink-0 border-t border-[#2b2b2b]/15 pt-1.5">
              <div className="mb-1 flex items-center justify-between font-mono text-[8.5px] text-[#6b6353]">
                <span>ПРОФИЛЬ ПОДЪЁМА (0–720° КВ, мм)</span>
                <div className="flex items-center gap-2 font-bold">
                  <span className="text-[#c1272d]">— Выпуск</span>
                  <span className="text-[#1d5c8f]">— Впуск</span>
                </div>
              </div>
              <svg viewBox="0 0 364 100" className="block h-[106px] w-full">
                {[0, 180, 360, 540, 720].map((deg) => {
                  const x = liftSvgPaths.mapX(deg);
                  return (
                    <g key={deg}>
                      <line
                        x1={x}
                        y1={liftSvgPaths.plotT}
                        x2={x}
                        y2={liftSvgPaths.plotB}
                        stroke={deg === 360 ? 'rgba(193,39,45,0.3)' : 'rgba(43,43,43,0.1)'}
                        strokeDasharray={deg === 360 ? '3 2' : undefined}
                      />
                      <text x={x} y={96} fontSize="8" fontFamily="monospace" textAnchor="middle" fill="#6b6353">
                        {deg}°
                      </text>
                    </g>
                  );
                })}

                <line
                  x1={liftSvgPaths.plotL}
                  y1={liftSvgPaths.mapY(liftSvgPaths.maxMm / 2)}
                  x2={liftSvgPaths.plotR}
                  y2={liftSvgPaths.mapY(liftSvgPaths.maxMm / 2)}
                  stroke="rgba(43,43,43,0.08)"
                />
                <rect
                  x={liftSvgPaths.plotL}
                  y={liftSvgPaths.plotT}
                  width={liftSvgPaths.pw}
                  height={liftSvgPaths.ph}
                  fill="none"
                  stroke="#2b2b2b"
                  strokeWidth="1"
                />

                <text x={liftSvgPaths.plotL - 4} y={liftSvgPaths.plotT + 6} fontSize="7.5" fontFamily="monospace" textAnchor="end" fill="#6b6353">
                  {liftSvgPaths.maxMm}
                </text>
                <text x={liftSvgPaths.plotL - 4} y={liftSvgPaths.mapY(liftSvgPaths.maxMm / 2) + 3} fontSize="7.5" fontFamily="monospace" textAnchor="end" fill="#6b6353">
                  {Math.round(liftSvgPaths.maxMm / 2)}
                </text>
                <text x={liftSvgPaths.plotL - 4} y={liftSvgPaths.plotB} fontSize="7.5" fontFamily="monospace" textAnchor="end" fill="#6b6353">
                  0
                </text>

                <path d={liftSvgPaths.exArea} fill="rgba(193,39,45,0.11)" />
                <path d={liftSvgPaths.inArea} fill="rgba(29,92,143,0.11)" />
                <polyline fill="none" stroke="#c1272d" strokeWidth="1.9" points={liftSvgPaths.exPts} />
                <polyline fill="none" stroke="#1d5c8f" strokeWidth="1.9" points={liftSvgPaths.inPts} />

                {manualLock && (
                  <line
                    x1={liftSvgPaths.mapX(crankDeg)}
                    y1={liftSvgPaths.plotT}
                    x2={liftSvgPaths.mapX(crankDeg)}
                    y2={liftSvgPaths.plotB}
                    stroke="#b45309"
                    strokeWidth="1.6"
                  />
                )}
              </svg>
            </div>

            <div className="mt-1 grid shrink-0 grid-cols-2 gap-1.5 font-mono text-[9.5px]">
              <div className="border border-[#1d5c8f]/35 bg-[#fbf8f1] px-2 py-1">
                <b className="text-[#1d5c8f]">Впуск:</b> до ВМТ {cam.ivoDeg.toFixed(0)}° / п. НМТ {cam.ivcDeg.toFixed(0)}°
              </div>
              <div className="border border-[#c1272d]/35 bg-[#fbf8f1] px-2 py-1">
                <b className="text-[#c1272d]">Выпуск:</b> до НМТ {cam.evoDeg.toFixed(0)}° / п. ВМТ {cam.evcDeg.toFixed(0)}°
              </div>
            </div>
          </div>

          <div className="izh-card shrink-0 p-2.5">
            <div className="mb-1.5 font-mono text-[9.5px] font-bold uppercase text-[#6b6353]">
              Расчётные параметры КШМ и камеры сгорания
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
              <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                <div className="text-[8.5px] text-[#6b6353]">Степень сжатия ε</div>
                <b className="tabular-nums">{spec.compression.toFixed(2)}:1</b>
              </div>
              <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                <div className="text-[8.5px] text-[#6b6353]">Камера с прокладкой</div>
                <b className="tabular-nums">{spec.chamberEffectiveCc.toFixed(1)} см³</b>
              </div>
              <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                <div className="text-[8.5px] text-[#6b6353]">Объём цилиндра ({crankDeg}°)</div>
                <b className="tabular-nums">{curVolCc.toFixed(1)} см³ · {curTravelMm.toFixed(1)} мм</b>
              </div>
              <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                <div className="text-[8.5px] text-[#6b6353]">R/S шатун {ENGINE_CONSTANTS.rodLengthMm} мм</div>
                <b className="tabular-nums">
                  {spec.rodRatio.toFixed(2)} · {spec.pistonSpeedAtRedline.toFixed(1)} м/с
                </b>
              </div>
              <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                <div className="text-[8.5px] text-[#6b6353]">Пик момента</div>
                <b className="tabular-nums">
                  {Math.round(spec.peakTorqueNm)} Н·м @ {spec.peakTorqueRpm}
                </b>
              </div>
              <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-1.5">
                <div className="text-[8.5px] text-[#6b6353]">Пик мощности</div>
                <b className="tabular-nums">
                  {Math.round(spec.peakPowerHp)} л.с. @ {spec.peakPowerRpm}
                </b>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
