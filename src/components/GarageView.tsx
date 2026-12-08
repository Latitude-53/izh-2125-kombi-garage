import React, { useState } from 'react';
import { Engine3DScene } from '../scene/Engine3DScene';
import { IzhGarageScene, type LiveCarTelemetry } from '../scene/IzhGarageScene';
import type {
  DashboardLightsState,
  FaceliftStyle,
  GearboxSpec,
  IgnitionKeyPos,
  KeyScheme,
  PartStyleConfig,
  RoadSurface,
  SceneEnvMode,
  SimSnapshot,
  VehicleConfig,
} from '../sim/types';
import { DashboardCluster } from './DashboardCluster';

type GarageStageMode = '3d' | 'cutaway' | 'split';

const ENV_OPTIONS: { id: SceneEnvMode; label: string }[] = [
  { id: 'road', label: 'Трасса' },
  { id: 'box', label: 'Бокс' },
  { id: 'studio', label: 'Студия' },
  { id: 'night', label: 'Ночь' },
  { id: 'rain', label: 'Дождь' },
  { id: 'winter', label: 'Зима' },
  { id: 'sunset', label: 'Закат' },
  { id: 'paper', label: 'Бумага' },
];

const ROAD_OPTIONS: { id: RoadSurface; label: string }[] = [
  { id: 'dry', label: 'Сухой' },
  { id: 'wet', label: 'Мокрый' },
  { id: 'ice', label: 'Лёд' },
  { id: 'gravel', label: 'Гравий' },
];

interface GarageViewProps {
  cfg: VehicleConfig;
  gearbox: GearboxSpec;
  redline: number;
  compression: number;
  snap: SimSnapshot;
  snapRef: React.MutableRefObject<SimSnapshot>;
  liveRef: React.MutableRefObject<LiveCarTelemetry>;
  env: SceneEnvMode;
  onEnvChange: (e: SceneEnvMode) => void;
  bodyColorId: string;
  onBodyColorChange: (id: string) => void;
  facelift: FaceliftStyle;
  lights: DashboardLightsState;
  onLightsChange: (next: DashboardLightsState) => void;
  partStyles: PartStyleConfig;
  road: RoadSurface;
  onRoadChange: (r: RoadSurface) => void;
  slopeDeg: number;
  onSlopeChange: (deg: number) => void;
  accelBest: number | null;
  accelArmed: boolean;
  keyScheme: KeyScheme;
  onSetKey: (pos: IgnitionKeyPos) => void;
  onSetCrank: (active: boolean) => void;
  onFastWarmUp: () => void;
  onColdStart: (tempC: number) => void;
  onSetChoke: (v: number) => void;
  onArmAccel: () => void;
  onRepair: () => void;
  onSetGear: (g: number) => void;
  onPedalTarget: (pedal: 'gas' | 'brake' | 'clutch', val: number) => void;
  onOpenJournal: () => void;
}

function HoldPedal({
  label,
  hint,
  value,
  accentClass,
  disabled,
  testId,
  onHold,
}: {
  label: string;
  hint: string;
  value: number;
  accentClass: string;
  disabled?: boolean;
  testId: string;
  onHold: (down: boolean) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid={testId}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        onHold(false);
      }}
      onPointerCancel={() => onHold(false)}
      onLostPointerCapture={() => onHold(false)}
      className={`relative flex h-16 select-none flex-col items-center justify-between overflow-hidden border-2 border-[#2b2b2b] bg-[#fbf8f1] p-1.5 transition-colors ${
        disabled ? 'opacity-45' : 'cursor-pointer hover:bg-[#fffcf4]'
      }`}
    >
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 transition-[height] duration-75 ${accentClass}`}
        style={{ height: `${Math.round(value * 100)}%` }}
      />
      <span className="relative z-10 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#2b2b2b]">
        {label}
      </span>
      <span className="relative z-10 font-mono text-xs font-bold tabular-nums text-[#2b2b2b]">
        {Math.round(value * 100)}%
      </span>
      <span className="relative z-10 font-mono text-[8.5px] text-[#6b6353]">{hint}</span>
    </button>
  );
}

export const GarageView: React.FC<GarageViewProps> = ({
  cfg,
  gearbox,
  redline,
  compression,
  snap,
  snapRef,
  liveRef,
  env,
  onEnvChange,
  bodyColorId,
  onBodyColorChange,
  facelift,
  lights,
  onLightsChange,
  partStyles,
  road,
  onRoadChange,
  slopeDeg,
  onSlopeChange,
  accelBest,
  accelArmed,
  keyScheme,
  onSetKey,
  onSetCrank,
  onFastWarmUp,
  onColdStart,
  onSetChoke,
  onArmAccel,
  onRepair,
  onSetGear,
  onPedalTarget,
  onOpenJournal,
}) => {
  const [stageMode, setStageMode] = useState<GarageStageMode>('3d');
  const [explode3d, setExplode3d] = useState(0);
  const [envMenuOpen, setEnvMenuOpen] = useState(false);

  const isAt = gearbox.type === 'at';
  const gearButtons: { g: number; label: string }[] = isAt
    ? [
        { g: -1, label: 'R' },
        { g: 0, label: 'P/N' },
        { g: 1, label: 'D' },
      ]
    : [
        { g: -1, label: 'R' },
        { g: 0, label: 'N' },
        ...gearbox.gears.map((_, idx) => ({ g: idx + 1, label: String(idx + 1) })),
      ];

  const healthBars = [
    { label: 'Стабильность', val: Math.round(snap.stability * 100), color: snap.stability < 0.4 ? '#c1272d' : '#266b38' },
    { label: 'Вибрация', val: Math.round(Math.min(100, snap.vibration * 100)), color: snap.vibration > 0.65 ? '#c1272d' : '#b45309' },
    { label: 'Детонация', val: Math.round(Math.min(100, snap.knockLevel * 100)), color: snap.knockLevel > 0.3 ? '#c1272d' : '#1d5c8f' },
    { label: 'Износ ДВС', val: Math.round(snap.wearPct), color: snap.wearPct > 60 ? '#c1272d' : '#6b6353' },
  ];

  const activeEnvLabel = ENV_OPTIONS.find((opt) => opt.id === env)?.label ?? 'Трасса';

  return (
    <div className="izh-spine-gutter grid grid-cols-1 lg:h-full lg:min-h-0 lg:grid-cols-2">
      {/* LEFT PAGE: 3D Showcase + 3D Engine + 1973 Dashboard Cluster */}
      <section className="flex flex-col border-b-2 border-[#2b2b2b] lg:h-full lg:min-h-0 lg:border-b-0 lg:border-r lg:border-[#2b2b2b]/30">
        <div className="izh-page-folio shrink-0">
          <span>Стр. 14 · Живой 3D гараж ИЖ-2125</span>
          <span>УЗАМ-412 · 1973</span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-between gap-2 p-2.5 sm:p-3">
          {/* Stage Mode & Compact Environment Selector */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              {(
                [
                  ['3d', '3D ИЖ'],
                  ['cutaway', '3D ДВС'],
                  ['split', 'Сплит 3D'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-active={stageMode === id}
                  onClick={() => setStageMode(id)}
                  className="izh-btn h-6 px-2 py-0 text-[9.5px] leading-none"
                >
                  {label}
                </button>
              ))}
            </div>

            {stageMode !== 'cutaway' ? (
              <div className="relative flex items-center">
                <button
                  type="button"
                  data-active={envMenuOpen}
                  data-testid="btn-env-picker"
                  onClick={() => setEnvMenuOpen((v) => !v)}
                  className="izh-btn h-6 px-2 py-0 text-[9.5px] leading-none"
                  title="Выбрать локацию и погоду"
                >
                  <span>Сцена: {activeEnvLabel}</span>
                  <span className="text-[7px] leading-none">▼</span>
                </button>
                {envMenuOpen && (
                  <div className="absolute right-0 top-full z-30 mt-1 grid w-[224px] grid-cols-2 gap-1 border-2 border-[#2b2b2b] bg-[#fbf8f1] p-1.5 shadow-[2px_2px_0_#2b2b2b]">
                    {ENV_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-active={env === opt.id}
                        data-testid={`env-opt-${opt.id}`}
                        onClick={() => {
                          onEnvChange(opt.id);
                          setEnvMenuOpen(false);
                        }}
                        className="izh-btn w-full justify-center px-1.5 py-1 text-[9.5px]"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-6 items-center gap-2 font-mono text-[9.5px]">
                <span className="font-bold text-[#6b6353]">Разборка:</span>
                <div className="w-24">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(explode3d * 100)}
                    onChange={(e) => setExplode3d(Number(e.target.value) / 100)}
                    aria-label="Разборка 3D двигателя"
                    className="izh-range"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Flexible 3D Stage */}
          <div className="min-h-[195px] flex-1">
            {stageMode === '3d' && (
              <IzhGarageScene
                env={env}
                bodyColorId={bodyColorId}
                facelift={facelift}
                suspDrop={cfg.suspDrop}
                lights={lights}
                partStyles={partStyles}
                engine={cfg.engine}
                liveRef={liveRef}
                onBodyColorChange={onBodyColorChange}
                heightClass="h-full min-h-[190px]"
              />
            )}
            {stageMode === 'cutaway' && (
              <Engine3DScene
                engine={cfg.engine}
                compression={compression}
                gearboxId={cfg.gearboxId}
                snapRef={snapRef}
                liveRef={liveRef}
                explodeFrac={explode3d}
                heightClass="h-full min-h-[210px]"
              />
            )}
            {stageMode === 'split' && (
              <div className="grid h-full min-h-[200px] grid-cols-1 gap-2 sm:grid-cols-2">
                <IzhGarageScene
                  compact
                  hideColorBar
                  env={env}
                  bodyColorId={bodyColorId}
                  facelift={facelift}
                  suspDrop={cfg.suspDrop}
                  lights={lights}
                  partStyles={partStyles}
                  engine={cfg.engine}
                  liveRef={liveRef}
                  heightClass="h-full min-h-[195px]"
                />
                <Engine3DScene
                  compact
                  engine={cfg.engine}
                  compression={compression}
                  gearboxId={cfg.gearboxId}
                  snapRef={snapRef}
                  liveRef={liveRef}
                  explodeFrac={explode3d}
                  heightClass="h-full min-h-[195px]"
                />
              </div>
            )}
          </div>

          {/* 1973 Dashboard Cluster + P44 Switchboard */}
          <div className="shrink-0">
            <DashboardCluster
              snap={snap}
              redline={redline}
              lights={lights}
              onLightsChange={onLightsChange}
            />
          </div>
        </div>
      </section>

      {/* RIGHT PAGE: Controls, Shifter, Pedals, Live Telemetry, Journal */}
      <section className="flex flex-col lg:h-full lg:min-h-0">
        <div className="izh-page-folio shrink-0">
          <span>Стр. 15 · Пост управления и приборы</span>
          <span className="tabular-nums">АКБ {snap.batteryV.toFixed(1)} В · УОЗ {snap.adv.toFixed(0)}°</span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-between gap-2 p-2.5 sm:p-3">
          {/* Ignition Key + Quick Actions + Thermal Start */}
          <div className="izh-card shrink-0 p-2">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <span className="izh-kicker">Замок ВК350 и запуск</span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={onFastWarmUp}
                  data-testid="btn-fast-warmup"
                  className="izh-btn border-[#266b38] bg-[#266b38] px-2 py-0.5 text-[9.5px] text-white"
                >
                  Быстрый прогрев
                </button>
                <button
                  type="button"
                  onClick={onArmAccel}
                  data-active={accelArmed}
                  data-testid="btn-arm-accel"
                  className="izh-btn px-2 py-0.5 text-[9.5px]"
                >
                  {accelArmed ? '0–100 готов' : 'Вар. 0–100'}
                </button>
                {snap.seized || snap.wearPct > 25 ? (
                  <button
                    type="button"
                    onClick={onRepair}
                    className="izh-btn border-[#c1272d] bg-[#c1272d] px-2 py-0.5 text-[9.5px] text-white"
                  >
                    Капремонт
                  </button>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['off', 'ВЫКЛ'],
                  ['acc', 'АСС'],
                  ['on', 'ЗАЖИГ.'],
                ] as const
              ).map(([pos, label]) => (
                <button
                  key={pos}
                  type="button"
                  data-active={snap.key === pos}
                  onClick={() => onSetKey(pos)}
                  className="izh-btn py-1 text-[10px]"
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                data-testid="btn-starter"
                data-active={snap.cranking}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onSetCrank(true);
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  onSetCrank(false);
                }}
                onPointerCancel={() => onSetCrank(false)}
                onLostPointerCapture={() => onSetCrank(false)}
                className="izh-btn py-1 text-[10px]"
              >
                СТАРТЕР
              </button>
            </div>

            {snap.crankGearWarning && (
              <div className="mt-1.5 border border-[#c1272d] bg-[#fee2e2] px-2 py-0.5 font-mono text-[9.5px] font-bold text-[#9e1b20]">
                Включена передача! Выжми сцепление или переключи КПП в нейтраль (N).
              </div>
            )}

            {/* Choke + Engine Pre-chill presets */}
            <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-[1.15fr_0.85fr]">
              <div className="flex flex-col gap-0.5 border border-[#2b2b2b]/25 bg-[#f4efe6] px-2 py-1">
                <div className="flex items-center justify-between font-mono text-[9.5px]">
                  <span className="font-bold">Подсос (заслонка)</span>
                  <span className="tabular-nums font-bold text-[#c1272d]">
                    {Math.round(snap.choke * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(snap.choke * 100)}
                  onChange={(e) => onSetChoke(Number(e.target.value) / 100)}
                  aria-label="Подсос карбюратора"
                  className="izh-range"
                />
              </div>

              <div className="flex items-center justify-between gap-1 border border-[#2b2b2b]/25 bg-[#f4efe6] px-2 py-1">
                <span className="font-mono text-[9px] font-bold text-[#6b6353]">Холод. пуск:</span>
                <div className="flex gap-1">
                  {[
                    [-18, '−18°'],
                    [18, '+18°'],
                    [85, '+85°'],
                  ].map(([t, label]) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => onColdStart(Number(t))}
                      className="izh-btn px-1.5 py-0.5 text-[9px]"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Gearbox + Surface + Slope */}
          <div className="izh-card shrink-0 p-2">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <span className="izh-kicker">Трансмиссия · {gearbox.short}</span>
              <span className="font-mono text-[9.5px] font-bold text-[#6b6353]" data-testid="gear-readout">
                Передача: <b className="text-[#c1272d]">{snap.gearLabel}</b> · ГП {cfg.fd.toFixed(2)}
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              {gearButtons.map(({ g, label }) => {
                const active = isAt && g === 1 ? snap.gear >= 1 : snap.gear === g;
                return (
                  <button
                    key={label}
                    type="button"
                    data-testid={`gear-btn-${label}`}
                    data-active={active}
                    onClick={() => onSetGear(g)}
                    className="izh-btn min-w-[36px] flex-1 py-1 text-[11px]"
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-[1.2fr_0.8fr]">
              <div className="flex flex-wrap items-center gap-1">
                {ROAD_OPTIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    data-active={road === r.id}
                    onClick={() => onRoadChange(r.id)}
                    className="izh-btn flex-1 py-0.5 text-[9px]"
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 border border-[#2b2b2b]/25 bg-[#f4efe6] px-2 py-0.5 font-mono text-[9.5px]">
                <span className="shrink-0 font-bold">Уклон:</span>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={1}
                  value={slopeDeg}
                  onChange={(e) => onSlopeChange(Number(e.target.value))}
                  aria-label="Уклон дороги в градусах"
                  className="izh-range"
                />
                <span className="w-7 text-right tabular-nums font-bold">
                  {slopeDeg > 0 ? `+${slopeDeg}°` : `${slopeDeg}°`}
                </span>
              </div>
            </div>
          </div>

          {/* Pedals (Holdable Mouse / Touch + Keyboard) */}
          <div className="grid shrink-0 grid-cols-3 gap-1.5">
            <HoldPedal
              label="Сцепление"
              hint={cfg.autoClutch ? 'Авто (Пробел)' : 'Пробел'}
              value={snap.pedalClutch}
              accentClass="bg-[#1d5c8f]/25"
              testId="pedal-clutch"
              onHold={(down) => onPedalTarget('clutch', down ? 1 : 0)}
            />
            <HoldPedal
              label="Тормоз"
              hint={keyScheme === 'wasd' ? 'Клавиша S' : 'Клавиша ↓'}
              value={snap.pedalBrake}
              accentClass="bg-[#c1272d]/25"
              testId="pedal-brake"
              onHold={(down) => onPedalTarget('brake', down ? 1 : 0)}
            />
            <HoldPedal
              label="Газ"
              hint={keyScheme === 'wasd' ? 'Клавиша W' : 'Клавиша ↑'}
              value={snap.pedalGas}
              accentClass="bg-[#266b38]/25"
              testId="pedal-gas"
              onHold={(down) => onPedalTarget('gas', down ? 1 : 0)}
            />
          </div>

          {/* Numerical Telemetry Grid */}
          <div className="grid shrink-0 grid-cols-3 gap-1.5 sm:grid-cols-6">
            {[
              ['МОМЕНТ', `${snap.torqueNm.toFixed(0)} Н·м`],
              ['МОЩН.', `${(snap.powerKw * 1.36).toFixed(0)} л.с.`],
              ['РАСХОД', `${snap.fuelLph.toFixed(1)} л/ч`],
              ['НА 100 КМ', snap.fuelL100 > 0.1 ? `${snap.fuelL100.toFixed(1)} л` : '—'],
              ['СМЕСЬ AFR', snap.afr.toFixed(1)],
              [
                '0–100',
                snap.accelTimer !== null
                  ? `${snap.accelTimer.toFixed(1)} с`
                  : accelBest !== null
                    ? `${accelBest.toFixed(1)} с*`
                    : '—',
              ],
            ].map(([k, v]) => (
              <div key={k} className="border border-[#2b2b2b] bg-[#fbf8f1] px-2 py-1">
                <div className="font-mono text-[8px] font-bold text-[#6b6353]">{k}</div>
                <div className="font-mono text-[11px] font-bold tabular-nums text-[#2b2b2b]">{v}</div>
              </div>
            ))}
          </div>

          {/* Condition & Diagnostics Bars */}
          <div className="izh-card shrink-0 p-2">
            <div className="mb-1 flex items-center justify-between font-mono text-[9.5px]">
              <span className="font-bold uppercase text-[#6b6353]">Состояние узлов</span>
              <span className="tabular-nums text-[#6b6353]">
                Масло {Math.round(snap.oilTempC)}°C · Сцепл. {Math.round(snap.clutchTempC)}°C · Буксы{' '}
                {Math.round(snap.tireSpin * 100)}%
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {healthBars.map((b) => (
                <div key={b.label} className="flex flex-col gap-0.5">
                  <div className="flex justify-between font-mono text-[9px]">
                    <span>{b.label}</span>
                    <b className="tabular-nums">{b.val}%</b>
                  </div>
                  <div className="h-1.5 w-full border border-[#2b2b2b] bg-[#ede5d4]">
                    <div
                      className="h-full transition-[width] duration-150"
                      style={{ width: `${b.val}%`, backgroundColor: b.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Compact Recent Journal Feed */}
          <div className="izh-card flex min-h-0 flex-1 flex-col p-2">
            <div className="mb-1 flex shrink-0 items-center justify-between">
              <span className="font-mono text-[9.5px] font-bold uppercase text-[#6b6353]">
                Последние записи бортжурнала
              </span>
              <button
                type="button"
                onClick={onOpenJournal}
                className="font-mono text-[9.5px] font-bold text-[#c1272d] underline"
              >
                Весь журнал ({snap.messages.length})
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto font-mono text-[10px]">
              {snap.messages.slice(0, 4).map((m) => (
                <div
                  key={m.id}
                  className={
                    m.kind === 'error'
                      ? 'font-bold text-[#c1272d]'
                      : m.kind === 'warn'
                        ? 'text-[#b45309]'
                        : m.kind === 'ok'
                          ? 'text-[#266b38]'
                          : 'text-[#2b2b2b]'
                  }
                >
                  [{new Date(m.t * 1000).toISOString().substring(14, 19)}] {m.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
