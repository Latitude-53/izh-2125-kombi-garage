import React, { useMemo, useState } from 'react';
import { Engine3DScene } from '../scene/Engine3DScene';
import { IzhGarageScene, type LiveCarTelemetry } from '../scene/IzhGarageScene';
import {
  AERO_PRESETS,
  CARB_OPTIONS,
  COOLING_OPTIONS,
  ENGINE_CONSTANTS,
  ENGINE_PRESETS,
  EXHAUST_OPTIONS,
  EXHAUST_PIPES,
  FINAL_DRIVE_OPTIONS,
  FUEL_LABELS,
  FUEL_RON,
  GEARBOX_OPTIONS,
  HEAD_OPTIONS,
  INDUCTION_OPTIONS,
  MASTER_CYLINDERS,
  PART_STYLE_OPTIONS,
  PISTON_SETS,
  SHOWROOM_PRESETS,
  SUSP_DROPS,
  TIRE_OPTIONS,
  closestPistonSetStroke,
  defaultPistonDomeCc,
  fuelFromRon,
  normalizeEngineConfig,
  type ShowroomPreset,
} from '../sim/catalog';
import {
  calcBrakeHydraulics,
  calcMaxSpeedKmh,
  getSuspDropInfo,
  tireRadiusFromSpec,
} from '../sim/drivetrainMath';
import { airDensityFromEnv, checkCompatibility, createEngineModel } from '../sim/engineModel';
import type {
  CompareSnapshot,
  DashboardLightsState,
  EngineConfig,
  FaceliftStyle,
  FuelId,
  PartStyleConfig,
  SceneEnvMode,
  SimSnapshot,
  VehicleConfig,
  WotPoint,
} from '../sim/types';
import { GearSpeedChartCanvas, VshChartCanvas } from './Charts';

type TuneSection = 'block' | 'cam' | 'intake' | 'fuel' | 'gearbox' | 'chassis' | 'style';

const SECTIONS: { id: TuneSection; label: string }[] = [
  { id: 'block', label: '1. Блок и КШМ' },
  { id: 'cam', label: '2. ГБЦ и ГРМ' },
  { id: 'intake', label: '3. Впуск / Выпуск' },
  { id: 'fuel', label: '4. Топливо / УОЗ' },
  { id: 'gearbox', label: '5. КПП и Колёса' },
  { id: 'chassis', label: '6. Тормоза / Подвеска' },
  { id: 'style', label: '7. Стиль 3D' },
];

interface TuningWorkshopViewProps {
  cfg: VehicleConfig;
  snap: SimSnapshot;
  snapRef: React.MutableRefObject<SimSnapshot>;
  liveRef: React.MutableRefObject<LiveCarTelemetry>;
  env: SceneEnvMode;
  bodyColorId: string;
  onBodyColorChange: (id: string) => void;
  facelift: FaceliftStyle;
  onFaceliftChange: (f: FaceliftStyle) => void;
  lights: DashboardLightsState;
  partStyles: PartStyleConfig;
  onPartStylesChange: React.Dispatch<React.SetStateAction<PartStyleConfig>>;
  ambientC: number;
  onAmbientChange: (c: number) => void;
  altitudeM: number;
  onAltitudeChange: (m: number) => void;
  onUpdateConfig: (updater: (prev: VehicleConfig) => VehicleConfig) => void;
  onApplyShowroom: (preset: ShowroomPreset) => void;
  onSaveToCompare: () => void;
  onResetDefault: () => void;
  compareList: CompareSnapshot[];
}

export const TuningWorkshopView: React.FC<TuningWorkshopViewProps> = ({
  cfg,
  snap,
  snapRef,
  liveRef,
  env,
  bodyColorId,
  onBodyColorChange,
  facelift,
  onFaceliftChange,
  lights,
  partStyles,
  onPartStylesChange,
  ambientC,
  onAmbientChange,
  altitudeM,
  onAltitudeChange,
  onUpdateConfig,
  onApplyShowroom,
  onSaveToCompare,
  onResetDefault,
  compareList,
}) => {
  const [section, setSection] = useState<TuneSection>('block');
  const [chartMode, setChartMode] = useState<'vsh' | 'gears'>('vsh');
  const [proMode, setProMode] = useState(false);
  const [stage3d, setStage3d] = useState<'split' | 'car' | 'engine'>('split');

  const model = useMemo(
    () => createEngineModel(cfg.engine, { altitudeM, ambientC }),
    [cfg.engine, altitudeM, ambientC]
  );
  const spec = useMemo(() => model.spec(), [model]);
  const wotPoints: WotPoint[] = useMemo(() => model.wotCurve(100), [model]);
  const gearbox = GEARBOX_OPTIONS.find((g) => g.id === cfg.gearboxId) ?? GEARBOX_OPTIONS[0];
  const issues = useMemo(
    () =>
      checkCompatibility(cfg.engine, spec, cfg.fuel, {
        exhaustLimitRpm: model.exhaustLimitRpm,
        gearboxId: gearbox.id,
        gearboxType: gearbox.type,
      }),
    [cfg.engine, spec, cfg.fuel, model.exhaustLimitRpm, gearbox.id, gearbox.type]
  );

  const activeGears = gearbox.id === 'custom' ? cfg.customGears : gearbox.gears;
  const wheelRadius = cfg.tireCustom
    ? tireRadiusFromSpec(cfg.tireCustom)
    : (TIRE_OPTIONS.find((t) => t.id === cfg.tireId)?.radius ?? 0.283);

  const brakeDiag = useMemo(() => calcBrakeHydraulics(cfg.masterCyl), [cfg.masterCyl]);
  const dropDiag = useMemo(() => getSuspDropInfo(cfg.suspDrop), [cfg.suspDrop]);
  const requiredFuelLabel = FUEL_LABELS[fuelFromRon(spec.requiredRon)];
  const maxSpeedKmh = useMemo(
    () =>
      calcMaxSpeedKmh(model, {
        mass: ENGINE_CONSTANTS.curbMassKg + cfg.payload,
        gearboxRatios: activeGears,
        fd: cfg.fd,
        wheelRadius,
        cd: cfg.cd,
        frontalArea: cfg.frontalArea,
        airDensity: airDensityFromEnv(altitudeM, ambientC),
      }),
    [model, cfg.payload, activeGears, cfg.fd, wheelRadius, cfg.cd, cfg.frontalArea, altitudeM, ambientC]
  );

  const patchEngine = (patch: Partial<EngineConfig>) => {
    onUpdateConfig((prev) => ({
      ...prev,
      presetId: 'custom',
      engine: normalizeEngineConfig({ ...prev.engine, ...patch }),
    }));
  };

  return (
    <div className="flex h-full min-h-0 flex-col p-2.5 sm:p-3">
      {/* Top Showroom + Save Bar */}
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b-2 border-[#2b2b2b] pb-2">
        <div className="flex flex-wrap items-center gap-1">
          <span className="izh-kicker izh-kicker-red">Шоу-рум и мастерская</span>
          {SHOWROOM_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              data-testid={`showroom-${p.id}`}
              data-active={cfg.showroomId === p.id}
              onClick={() => onApplyShowroom(p)}
              className="izh-btn px-2 py-0.5 text-[9.5px]"
              title={p.desc}
            >
              <span>{p.icon}</span>
              <span>{p.name}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="btn-save-compare"
            onClick={onSaveToCompare}
            className="izh-btn border-[#1d5c8f] bg-[#1d5c8f] px-2.5 py-0.5 text-[10px] text-white"
          >
            + В сравнение ({compareList.length})
          </button>
          <button
            type="button"
            data-active={proMode}
            onClick={() => setProMode((v) => !v)}
            className="izh-btn px-2.5 py-0.5 text-[10px]"
          >
            {proMode ? 'Режим: Профи' : 'Режим: Базовый'}
          </button>
          <button type="button" onClick={onResetDefault} className="izh-btn px-2 py-0.5 text-[10px]">
            Сброс
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[0.95fr_1.05fr]">
        {/* Left: Dual 3D Car + Live Cutaway Engine Viewport + KPIs + Switchable Chart + Diagnostics */}
        <div className="flex min-h-0 flex-col gap-2">
          <div className="flex shrink-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-2 font-mono text-[9.5px]">
              <span className="font-bold uppercase text-[#6b6353]">
                3D-стенд · Кузов ИЖ + Разрез УЗАМ
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    ['split', 'Сплит 3D'],
                    ['car', 'Кузов ИЖ'],
                    ['engine', '3D ДВС'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`tune-3d-mode-${mode}`}
                    data-active={stage3d === mode}
                    onClick={() => setStage3d(mode)}
                    className="izh-btn h-[22px] px-1.5 py-0 text-[9px] leading-none"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className={stage3d === 'split' ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1'}>
              {(stage3d === 'split' || stage3d === 'car') && (
                <IzhGarageScene
                  compact
                  env={env}
                  bodyColorId={bodyColorId}
                  facelift={facelift}
                  suspDrop={cfg.suspDrop}
                  lights={lights}
                  partStyles={partStyles}
                  engine={cfg.engine}
                  liveRef={liveRef}
                  onBodyColorChange={onBodyColorChange}
                  heightClass={stage3d === 'split' ? 'h-[168px] shrink-0' : 'h-[190px] shrink-0'}
                />
              )}
              {(stage3d === 'split' || stage3d === 'engine') && (
                <Engine3DScene
                  compact={stage3d === 'split'}
                  engine={cfg.engine}
                  compression={spec.compression}
                  gearboxId={cfg.gearboxId}
                  snapRef={snapRef}
                  liveRef={liveRef}
                  cutawayOpen
                  onSelectSection={setSection}
                  heightClass={stage3d === 'split' ? 'h-[168px] shrink-0' : 'h-[190px] shrink-0'}
                />
              )}
            </div>
          </div>

          {/* Compact Engine Spec KPI Strip */}
          <div className="grid shrink-0 grid-cols-3 gap-1.5 sm:grid-cols-6">
            {[
              ['ОБЪЁМ', `${(spec.displacementL * 1000).toFixed(0)} см³`],
              ['СЖАТИЕ', `${spec.compression.toFixed(2)}:1`],
              ['МОЩНОСТЬ', `${Math.round(spec.peakPowerHp)} л.с.`],
              ['МОМЕНТ', `${Math.round(spec.peakTorqueNm)} Н·м`],
              ['ОТСЕЧКА', `${spec.redline}`],
              ['ОКТАН', requiredFuelLabel],
            ].map(([k, v]) => (
              <div key={k} className="border border-[#2b2b2b] bg-[#fbf8f1] px-2 py-1">
                <div className="font-mono text-[8px] font-bold text-[#6b6353]">{k}</div>
                <div className="font-mono text-[11px] font-bold tabular-nums text-[#2b2b2b]">{v}</div>
              </div>
            ))}
          </div>

          {/* Unified Switchable Engineering Chart Stage (No Scroll) */}
          <div className="tech-paper flex min-h-[210px] flex-1 flex-col p-2">
            <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-active={chartMode === 'vsh'}
                  onClick={() => setChartMode('vsh')}
                  className="izh-btn px-2 py-0.5 text-[9.5px]"
                >
                  ВСХ (Момент / Мощность)
                </button>
                <button
                  type="button"
                  data-active={chartMode === 'gears'}
                  onClick={() => setChartMode('gears')}
                  className="izh-btn px-2 py-0.5 text-[9.5px]"
                >
                  Передачи КПП · Vmax {maxSpeedKmh} км/ч
                </button>
              </div>

              {chartMode === 'vsh' ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateConfig((p) => ({ ...p, vshT: p.vshT === false }))}
                    className={`border px-1.5 py-0.5 font-bold ${
                      cfg.vshT !== false
                        ? 'border-[#1d5c8f] bg-[#1d5c8f] text-white'
                        : 'border-[#2b2b2b]/40 bg-[#fbf8f1] text-[#6b6353]'
                    }`}
                  >
                    М, Н·м
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateConfig((p) => ({ ...p, vshP: p.vshP === false }))}
                    className={`border px-1.5 py-0.5 font-bold ${
                      cfg.vshP !== false
                        ? 'border-[#c1272d] bg-[#c1272d] text-white'
                        : 'border-[#2b2b2b]/40 bg-[#fbf8f1] text-[#6b6353]'
                    }`}
                  >
                    N, л.с.
                  </button>
                </div>
              ) : (
                <span className="text-[9.5px] text-[#6b6353]">
                  ГП {cfg.fd.toFixed(2)} · зона тяги {spec.peakTorqueRpm}–{spec.peakPowerRpm}
                </span>
              )}
            </div>

            <div className="min-h-0 flex-1 [&>div]:h-full [&>div]:border-0 [&>div]:p-0">
              {chartMode === 'vsh' ? (
                <VshChartCanvas
                  hideHeader
                  heightClass="h-full min-h-[175px]"
                  points={wotPoints}
                  redline={spec.redline}
                  liveRpm={snap.rpm}
                  liveTorque={snap.torqueNm}
                  showTorque={cfg.vshT !== false}
                  showPower={cfg.vshP !== false}
                  compareList={compareList}
                />
              ) : (
                <GearSpeedChartCanvas
                  hideHeader
                  heightClass="h-full min-h-[175px]"
                  gears={activeGears}
                  fd={cfg.fd}
                  wheelRadius={wheelRadius}
                  redline={spec.redline}
                  peakTorqueRpm={spec.peakTorqueRpm}
                  peakPowerRpm={spec.peakPowerRpm}
                  liveRpm={snap.rpm}
                  liveSpeedKmh={snap.speedKmh}
                  compareList={compareList}
                />
              )}
            </div>
          </div>

          {/* Engineering Compatibility Diagnostics */}
          <div className="izh-card shrink-0 px-2.5 py-1.5">
            <div className="mb-0.5 flex items-center justify-between font-mono text-[9px] font-bold uppercase text-[#6b6353]">
              <span>Инженерная проверка сборки</span>
              <span>{issues.length === 0 ? 'Ошибок нет' : `${issues.length} замеч.`}</span>
            </div>
            {issues.length === 0 ? (
              <div className="font-mono text-[10px] text-[#266b38]">
                ✓ Геометрия КШМ, газообмен и октановое число согласованы.
              </div>
            ) : (
              <div className="max-h-[52px] space-y-1 overflow-y-auto font-mono text-[9.5px]">
                {issues.map((iss, idx) => (
                  <div
                    key={idx}
                    className={`border px-1.5 py-0.5 ${
                      iss.level === 'err'
                        ? 'border-[#c1272d]/45 bg-[#fee2e2]/60 font-bold text-[#9e1b20]'
                        : iss.level === 'warn'
                          ? 'border-[#b45309]/40 bg-[#fef3c7]/50 text-[#92400e]'
                          : 'border-[#1d5c8f]/35 bg-[#e0f2fe]/50 text-[#1d5c8f]'
                    }`}
                  >
                    {iss.level === 'err' ? '✖ ' : iss.level === 'warn' ? '▲ ' : '· '}
                    {iss.text}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: 7-Step Modular Configuration Builder */}
        <div className="flex min-h-0 flex-col gap-2">
          {/* Section Switcher */}
          <div className="flex shrink-0 flex-wrap gap-1 border border-[#2b2b2b] bg-[#ede5d4] p-1">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                data-testid={`tune-section-${s.id}`}
                data-active={section === s.id}
                onClick={() => setSection(s.id)}
                className="izh-btn px-2 py-0.5 text-[9.5px]"
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="izh-card min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
            {section === 'block' && (
              <>
                <div>
                  <div className="mb-1.5 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Базовая конфигурация блока УЗАМ / ВАЗ
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {ENGINE_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        data-active={cfg.presetId === p.id}
                        onClick={() =>
                          onUpdateConfig((prev) => ({
                            ...prev,
                            presetId: p.id,
                            engine: normalizeEngineConfig(p.cfg),
                          }))
                        }
                        className="izh-btn px-2 py-1.5 text-[10px]"
                        title={p.desc}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Гильзы (диаметр цилиндра)</span>
                      <b className="tabular-nums">{cfg.engine.bore.toFixed(1)} мм</b>
                    </div>
                    <input
                      type="range"
                      min={76}
                      max={92}
                      step={0.5}
                      value={cfg.engine.bore}
                      onChange={(e) => {
                        const nextBore = Number(e.target.value);
                        const matchStroke = closestPistonSetStroke(nextBore, cfg.engine.stroke);
                        patchEngine({
                          bore: nextBore,
                          pistonNativeStroke: matchStroke,
                          pistonDomeCc: defaultPistonDomeCc(matchStroke, nextBore),
                        });
                      }}
                      className="izh-range"
                    />
                  </div>

                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Коленвал (ход поршня)</span>
                      <b className="tabular-nums">{cfg.engine.stroke.toFixed(1)} мм</b>
                    </div>
                    <input
                      type="range"
                      min={66}
                      max={86}
                      step={0.2}
                      value={cfg.engine.stroke}
                      onChange={(e) => patchEngine({ stroke: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>
                </div>

                {/* Piston sets */}
                <div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Комплект поршней (высота сжатия и дно)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PISTON_SETS.map((ps) => {
                      const active = cfg.engine.pistonNativeStroke === ps.stroke;
                      return (
                        <button
                          key={ps.label}
                          type="button"
                          data-active={active}
                          onClick={() =>
                            patchEngine({
                              pistonNativeStroke: ps.stroke,
                              pistonDomeCc: ps.domeCc,
                            })
                          }
                          title={ps.domeDesc}
                          className="izh-btn px-2 py-1 text-[10px]"
                        >
                          {ps.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Камера сгорания ГБЦ</span>
                      <b className="tabular-nums">{cfg.engine.chamber.toFixed(1)} см³</b>
                    </div>
                    <input
                      type="range"
                      min={28}
                      max={58}
                      step={0.5}
                      value={cfg.engine.chamber}
                      onChange={(e) => patchEngine({ chamber: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>

                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Фрезеровка ГБЦ</span>
                      <b className="tabular-nums">{cfg.engine.headMillMm.toFixed(1)} мм</b>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2.2}
                      step={0.1}
                      value={cfg.engine.headMillMm}
                      onChange={(e) => patchEngine({ headMillMm: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>
                </div>

                {proMode && (
                  <div className="grid grid-cols-2 gap-2 border border-dashed border-[#2b2b2b]/40 p-2">
                    <div>
                      <div className="mb-1 flex justify-between font-mono text-[10px]">
                        <span>Вытеснитель/лужа</span>
                        <b>{(cfg.engine.pistonDomeCc ?? 0).toFixed(1)} см³</b>
                      </div>
                      <input
                        type="range"
                        min={-14}
                        max={8}
                        step={0.25}
                        value={cfg.engine.pistonDomeCc ?? 0}
                        onChange={(e) => patchEngine({ pistonDomeCc: Number(e.target.value) })}
                        className="izh-range"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between font-mono text-[10px]">
                        <span>Недоход поршня</span>
                        <b>{(cfg.engine.deckClearMm ?? 0).toFixed(1)} мм</b>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={4}
                        step={0.1}
                        value={cfg.engine.deckClearMm ?? 0}
                        onChange={(e) => patchEngine({ deckClearMm: Number(e.target.value) })}
                        className="izh-range"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Система охлаждения и облегчение ШПГ
                  </div>
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {COOLING_OPTIONS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        data-active={cfg.engine.coolingLevel === c.id}
                        onClick={() => patchEngine({ coolingLevel: c.id })}
                        title={c.note}
                        className="izh-btn px-2 py-1 text-[10px]"
                      >
                        {c.short}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-[10.5px]">
                    {(
                      [
                        ['lightPistons', 'Кованые лёгкие поршни'],
                        ['lightFlywheel', 'Облегчённый маховик'],
                      ] as const
                    ).map(([flag, label]) => (
                      <label key={flag} className="flex cursor-pointer items-center gap-1.5 border border-[#2b2b2b]/40 bg-[#f4efe6] px-2 py-1">
                        <input
                          type="checkbox"
                          checked={cfg.engine.tuning[flag]}
                          onChange={(e) =>
                            patchEngine({
                              tuning: { ...cfg.engine.tuning, [flag]: e.target.checked },
                            })
                          }
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}

            {section === 'cam' && (
              <>
                <div>
                  <div className="mb-1.5 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Головка блока цилиндров (ГБЦ)
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {HEAD_OPTIONS.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        data-active={cfg.engine.headId === h.id}
                        onClick={() => patchEngine({ headId: h.id })}
                        className="izh-btn flex-col items-start p-2.5 text-left"
                      >
                        <span className="text-[11px] font-bold">{h.name}</span>
                        <span className="text-[9.5px] opacity-80">Клапаны {h.valves} · Каналы {h.ports} мм</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Фаза распредвала</span>
                      <b className="tabular-nums">{cfg.engine.camDuration}°</b>
                    </div>
                    <input
                      type="range"
                      min={252}
                      max={312}
                      step={2}
                      value={cfg.engine.camDuration}
                      onChange={(e) => patchEngine({ camDuration: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Подъём клапанов</span>
                      <b className="tabular-nums">{cfg.engine.camLift.toFixed(1)} мм</b>
                    </div>
                    <input
                      type="range"
                      min={9.0}
                      max={12.4}
                      step={0.1}
                      value={cfg.engine.camLift}
                      onChange={(e) => patchEngine({ camLift: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Разрезная шестерня ГРМ</span>
                      <b className="tabular-nums">
                        {cfg.engine.camPhaseShift > 0 ? `+${cfg.engine.camPhaseShift}°` : `${cfg.engine.camPhaseShift}°`}
                      </b>
                    </div>
                    <input
                      type="range"
                      min={-6}
                      max={6}
                      step={1}
                      value={cfg.engine.camPhaseShift}
                      onChange={(e) => patchEngine({ camPhaseShift: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Отсечка (RPM)</span>
                      <b className="tabular-nums">{spec.redline} об/м</b>
                    </div>
                    <input
                      type="range"
                      min={4800}
                      max={7500}
                      step={100}
                      value={cfg.engine.redlineOverride ?? spec.redline}
                      onChange={(e) => patchEngine({ redlineOverride: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>
                </div>
              </>
            )}

            {section === 'intake' && (
              <>
                <div>
                  <div className="mb-1.5 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Система питания
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {INDUCTION_OPTIONS.map((ind) => (
                      <button
                        key={ind.id}
                        type="button"
                        data-active={cfg.engine.induction === ind.id}
                        onClick={() => patchEngine({ induction: ind.id })}
                        title={ind.note}
                        className="izh-btn py-1.5 text-[10.5px]"
                      >
                        {ind.short}
                      </button>
                    ))}
                  </div>
                </div>

                {cfg.engine.induction === 'carb' ? (
                  <div>
                    <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                      Модель карбюратора
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {CARB_OPTIONS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          data-active={cfg.engine.carbId === c.id}
                          onClick={() => patchEngine({ carbId: c.id })}
                          title={c.note}
                          className="izh-btn flex-col items-start px-2.5 py-1.5 text-left"
                        >
                          <span className="text-[10.5px] font-bold">{c.short}</span>
                          <span className="text-[9px] opacity-80">Дифф. {c.diff}</span>
                        </button>
                      ))}
                    </div>
                    <label className="mt-2 flex cursor-pointer items-center gap-2 border border-[#2b2b2b]/30 bg-[#f4efe6] px-2.5 py-1.5 font-mono text-[10.5px]">
                      <input
                        type="checkbox"
                        checked={cfg.engine.tuning.twinCarb}
                        onChange={(e) =>
                          patchEngine({
                            tuning: { ...cfg.engine.tuning, twinCarb: e.target.checked },
                          })
                        }
                      />
                      <span>Сдвоенные горизонтальные карбюраторы (Weber/Dellorto)</span>
                    </label>
                  </div>
                ) : cfg.engine.induction === 'itb' ? (
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Диаметр заслонок ITB</span>
                      <b>{cfg.engine.throttleMm ?? 54} мм</b>
                    </div>
                    <input
                      type="range"
                      min={44}
                      max={64}
                      step={2}
                      value={cfg.engine.throttleMm ?? 54}
                      onChange={(e) => patchEngine({ throttleMm: Number(e.target.value) })}
                      className="izh-range"
                    />
                  </div>
                ) : null}

                <div>
                  <div className="mb-1.5 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Выпускной коллектор и диаметр тракта
                  </div>
                  <div className="mb-2 grid grid-cols-3 gap-1.5">
                    {EXHAUST_OPTIONS.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        data-active={cfg.engine.exhaust === ex.id}
                        onClick={() => patchEngine({ exhaust: ex.id })}
                        title={ex.note}
                        className="izh-btn py-1.5 text-[10.5px]"
                      >
                        {ex.short}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1.5">
                    {EXHAUST_PIPES.map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        data-active={cfg.engine.exhaustMm === mm}
                        onClick={() => patchEngine({ exhaustMm: mm })}
                        className="izh-btn flex-1 py-1 text-[10.5px]"
                      >
                        Труба Ø{mm} мм
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {section === 'fuel' && (
              <>
                <div>
                  <div className="mb-1.5 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Топливо в баке (требуется {requiredFuelLabel})
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(Object.keys(FUEL_RON) as FuelId[]).map((fid) => (
                      <button
                        key={fid}
                        type="button"
                        data-active={cfg.fuel === fid}
                        onClick={() => onUpdateConfig((p) => ({ ...p, fuel: fid }))}
                        className="izh-btn py-1.5 text-[10.5px]"
                      >
                        {FUEL_LABELS[fid]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Начальный УОЗ</span>
                      <b className="tabular-nums">{cfg.ignitionBase}°</b>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={18}
                      step={1}
                      value={cfg.ignitionBase}
                      onChange={(e) => onUpdateConfig((p) => ({ ...p, ignitionBase: Number(e.target.value) }))}
                      className="izh-range"
                    />
                  </div>

                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Воздух °C</span>
                      <b className="tabular-nums">{ambientC}°C</b>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={40}
                      step={1}
                      value={ambientC}
                      onChange={(e) => onAmbientChange(Number(e.target.value))}
                      className="izh-range"
                    />
                  </div>

                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Высота н.у.м.</span>
                      <b className="tabular-nums">{altitudeM} м</b>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3000}
                      step={100}
                      value={altitudeM}
                      onChange={(e) => onAltitudeChange(Number(e.target.value))}
                      className="izh-range"
                    />
                  </div>
                </div>
              </>
            )}

            {section === 'gearbox' && (
              <>
                <div>
                  <div className="mb-1.5 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Коробка передач ({gearbox.name})
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {GEARBOX_OPTIONS.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        data-active={cfg.gearboxId === g.id}
                        onClick={() =>
                          onUpdateConfig((p) => ({
                            ...p,
                            gearboxId: g.id,
                            fd: g.defaultFd,
                          }))
                        }
                        title={g.note}
                        className="izh-btn px-2 py-1.5 text-[10px]"
                      >
                        {g.short}
                      </button>
                    ))}
                  </div>
                </div>

                {cfg.gearboxId === 'custom' && (
                  <div className="grid grid-cols-5 gap-1.5 border border-[#2b2b2b]/30 bg-[#f4efe6] p-2">
                    {cfg.customGears.map((ratio, idx) => (
                      <label key={idx} className="font-mono text-[9.5px]">
                        <span className="block font-bold">{idx + 1}-я</span>
                        <input
                          type="number"
                          step="0.02"
                          min="0.5"
                          max="5.5"
                          value={ratio}
                          onChange={(e) => {
                            const val = Math.min(5.5, Math.max(0.5, Number(e.target.value) || 1));
                            onUpdateConfig((p) => {
                              const next = [...p.customGears];
                              next[idx] = val;
                              return { ...p, customGears: next };
                            });
                          }}
                          className="mt-0.5 w-full border border-[#2b2b2b] bg-white px-1 py-0.5 font-mono text-[10.5px]"
                        />
                      </label>
                    ))}
                  </div>
                )}

                <div>
                  <div className="mb-1 flex items-center justify-between font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    <span>Главная пара редуктора (ГП)</span>
                    <span className="font-normal normal-case text-[#6b6353]">родные ИЖ/АЗЛК и свапы мостов ВАЗ</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {FINAL_DRIVE_OPTIONS.map((fdOpt) => (
                      <button
                        key={fdOpt.ratio}
                        type="button"
                        data-testid={`fd-${fdOpt.ratio.toFixed(2)}`}
                        data-active={Math.abs(cfg.fd - fdOpt.ratio) < 0.005}
                        onClick={() => onUpdateConfig((p) => ({ ...p, fd: fdOpt.ratio }))}
                        title={fdOpt.note}
                        className="izh-btn flex items-baseline justify-between gap-1 px-2 py-1 text-[10px]"
                      >
                        <span className="font-bold tabular-nums">{fdOpt.ratio.toFixed(2)}</span>
                        <span className="text-[8.5px] opacity-75">{fdOpt.origin}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Шины (радиус качения {wheelRadius.toFixed(3)} м)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {TIRE_OPTIONS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        data-active={!cfg.tireCustom && cfg.tireId === t.id}
                        onClick={() => onUpdateConfig((p) => ({ ...p, tireId: t.id, tireCustom: null }))}
                        className="izh-btn py-1.5 text-[10px]"
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {section === 'chassis' && (
              <>
                <div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Главный тормозной цилиндр (ГТЦ)
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {MASTER_CYLINDERS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-active={cfg.masterCyl === m.id}
                        onClick={() => onUpdateConfig((p) => ({ ...p, masterCyl: m.id }))}
                        className="izh-btn py-1.5 text-[10px]"
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                  <div
                    className={`mt-1.5 border p-2 font-mono text-[10px] ${
                      brakeDiag.failed
                        ? 'border-[#c1272d] bg-[#fee2e2] font-bold text-[#9e1b20]'
                        : 'border-[#266b38]/40 bg-[#dcfce7] text-[#14532d]'
                    }`}
                  >
                    {brakeDiag.message}
                  </div>
                </div>

                <div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Подвеска и клиренс (клиренс {dropDiag.clearanceMm} мм · крестовина {dropDiag.ujointDeg}°)
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {SUSP_DROPS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        data-active={cfg.suspDrop === s.id}
                        onClick={() => onUpdateConfig((p) => ({ ...p, suspDrop: s.id }))}
                        className="izh-btn py-1.5 text-[10px]"
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                  <div className="mt-1.5 border border-[#2b2b2b]/25 bg-[#f4efe6] p-2 font-mono text-[10px]">
                    {'warn' in dropDiag ? (
                      <span className="font-bold text-[#c1272d]">{dropDiag.warn}</span>
                    ) : (
                      <span className="text-[#266b38]">{dropDiag.ok}</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Загрузка / груз</span>
                      <b>+{cfg.payload} кг (масса {ENGINE_CONSTANTS.curbMassKg + cfg.payload} кг)</b>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={500}
                      step={25}
                      value={cfg.payload}
                      onChange={(e) => onUpdateConfig((p) => ({ ...p, payload: Number(e.target.value) }))}
                      className="izh-range"
                    />
                  </div>
                  <div className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                    <div className="mb-1 flex justify-between font-mono text-[10px]">
                      <span>Аэродинамика Cx</span>
                      <b>{cfg.cd.toFixed(2)}</b>
                    </div>
                    <div className="flex gap-1">
                      {AERO_PRESETS.map((a) => (
                        <button
                          key={a.label}
                          type="button"
                          data-active={Math.abs(cfg.cd - a.cd) < 0.01}
                          onClick={() => onUpdateConfig((p) => ({ ...p, cd: a.cd }))}
                          title={a.note}
                          className="izh-btn flex-1 py-1 text-[9.5px]"
                        >
                          {a.label.split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {section === 'style' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-active={facelift === '1973'}
                    onClick={() => onFaceliftChange('1973')}
                    className="izh-btn py-1.5 text-[10.5px]"
                  >
                    1973 · Хром-серия
                  </button>
                  <button
                    type="button"
                    data-active={facelift === '1982'}
                    onClick={() => onFaceliftChange('1982')}
                    className="izh-btn py-1.5 text-[10.5px]"
                  >
                    1982 · ИЖ-21251
                  </button>
                </div>

                <div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Решётка радиатора и эмблема
                  </div>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {PART_STYLE_OPTIONS.grille.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        data-active={partStyles.grille === g.id}
                        onClick={() => onPartStylesChange((prev) => ({ ...prev, grille: g.id }))}
                        title={g.hint}
                        className="izh-btn px-2 py-1 text-[10px]"
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Передняя оптика (фары и очки)
                  </div>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {PART_STYLE_OPTIONS.head.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        data-active={partStyles.head === h.id}
                        onClick={() => onPartStylesChange((prev) => ({ ...prev, head: h.id }))}
                        title={h.hint}
                        className="izh-btn px-2 py-1 text-[10px]"
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Колёса и колпаки
                  </div>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {PART_STYLE_OPTIONS.wheel.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        data-active={partStyles.wheel === w.id}
                        onClick={() => onPartStylesChange((prev) => ({ ...prev, wheel: w.id }))}
                        title={w.hint}
                        className="izh-btn px-2 py-1 text-[10px]"
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>

                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Брызговики
                  </div>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {PART_STYLE_OPTIONS.mudflaps.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`style-mudflaps-${m.id}`}
                        data-active={(partStyles.mudflaps ?? 'stock') === m.id}
                        onClick={() => onPartStylesChange((prev) => ({ ...prev, mudflaps: m.id }))}
                        title={m.hint}
                        className="izh-btn px-2 py-1 text-[10px]"
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                    Доп. обвес 3D и подкапотка
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-[10.5px]">
                    {(
                      [
                        ['roofRack', 'Экспедиционный багажник на крышу'],
                        ['rallyFog', 'Ралли-ПТФ ФГ-119'],
                        ['strutBrace', 'Распорка стаканов под капотом'],
                      ] as const
                    ).map(([flag, label]) => (
                      <label
                        key={flag}
                        className="flex cursor-pointer items-center gap-1.5 border border-[#2b2b2b]/40 bg-[#f4efe6] px-2 py-1"
                      >
                        <input
                          type="checkbox"
                          data-testid={`style-extra-${flag}`}
                          checked={Boolean(partStyles[flag])}
                          onChange={(e) =>
                            onPartStylesChange((prev) => ({
                              ...prev,
                              [flag]: e.target.checked,
                            }))
                          }
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
