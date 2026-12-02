import React, { useEffect, useMemo, useState } from 'react';
import {
  buildComparisonAnalysis,
  buildDerivedAnalysisFromConfig,
  deriveSnapshotAnalysis,
  pickSmartComparisonTarget,
  type DerivedCompareAnalysis,
} from '../sim/compareAnalysis';
import {
  buildCompareTextReport,
  type CompareExportContext,
  type CompareExportDetail,
} from '../sim/compareExport';
import {
  exportComparePdf,
  exportCompareTextFile,
} from '../sim/comparePdfExport';
import { createEngineModel } from '../sim/engineModel';
import type { CompareSnapshot, VehicleConfig } from '../sim/types';
import {
  CompareDriveChartCanvas,
  ComparePowerChartCanvas,
  type CompareDriveMode,
  type ComparePowerMetric,
} from './Charts';

const PALETTE = ['#1d5c8f', '#266b38', '#b45309', '#7c3aed', '#0f766e', '#be185d'];

interface CompareViewProps {
  cfg: VehicleConfig;
  ambientC: number;
  altitudeM: number;
  compareList: CompareSnapshot[];
  onSaveCurrent: () => void;
  onToggleHidden: (id: number) => void;
  onRename: (id: number, label: string) => void;
  onSetColor: (id: number, color: string) => void;
  onDelete: (id: number) => void;
  onLoadSnapshot: (snap: CompareSnapshot) => void;
}

function fmtDeltaInline(
  diff: number | null,
  unit: string,
  opts?: { decimals?: number; invertGood?: boolean }
) {
  if (diff === null || !Number.isFinite(diff)) return null;
  const decimals = opts?.decimals ?? 0;
  const threshold = decimals === 0 ? 0.5 : 0.05;
  if (Math.abs(diff) < threshold) return null;

  const isGood = opts?.invertGood ? diff < 0 : diff > 0;
  const sign = diff > 0 ? '+' : '';
  const text = `${sign}${decimals === 0 ? Math.round(diff) : diff.toFixed(decimals)}${unit ? ` ${unit}` : ''}`;
  return (
    <span className={`ml-1 text-[9px] font-bold ${isGood ? 'text-[#266b38]' : 'text-[#c1272d]'}`}>
      ({text})
    </span>
  );
}

export const CompareView: React.FC<CompareViewProps> = ({
  cfg,
  ambientC,
  altitudeM,
  compareList,
  onSaveCurrent,
  onToggleHidden,
  onRename,
  onSetColor,
  onDelete,
  onLoadSnapshot,
}) => {
  const [powerMetric, setPowerMetric] = useState<ComparePowerMetric>('torque');
  const [driveMode, setDriveMode] = useState<CompareDriveMode>('accel');
  const [baselineId, setBaselineId] = useState<number | null>(null);
  const [targetId, setTargetId] = useState<number | null>(null);
  const [showLiveOverlay, setShowLiveOverlay] = useState(false);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportDetail, setExportDetail] = useState<CompareExportDetail>('short');
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [factorsOpen, setFactorsOpen] = useState(false);

  useEffect(() => {
    if (!exportOpen && !factorsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (exportOpen) setExportOpen(false);
        else setFactorsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exportOpen, factorsOpen]);

  const model = useMemo(
    () => createEngineModel(cfg.engine, { altitudeM, ambientC }),
    [cfg.engine, altitudeM, ambientC]
  );

  const liveDerived = useMemo(
    () =>
      buildDerivedAnalysisFromConfig(cfg, {
        id: -1,
        label: `Текущая (${cfg.showroomId || cfg.presetId})`,
        color: '#2b2b2b',
        ambientC,
        altitudeM,
        model,
      }),
    [cfg, ambientC, altitudeM, model]
  );

  const derivedList = useMemo(
    () => compareList.map((snap) => deriveSnapshotAnalysis(snap, ambientC, altitudeM)),
    [compareList, ambientC, altitudeM]
  );

  // Resolve effective Baseline & Target IDs cleanly even if rows are added/deleted
  const effectiveBaseline: DerivedCompareAnalysis = useMemo(() => {
    if (derivedList.length === 0) return liveDerived;
    if (baselineId !== null) {
      const chosen = derivedList.find((d) => d.id === baselineId);
      if (chosen) return chosen;
    }
    const stockDefault = derivedList.find((d) =>
      /stock|сток|early1973/i.test(d.label)
    );
    return stockDefault ?? derivedList[0];
  }, [derivedList, baselineId, liveDerived]);

  const effectiveTarget: DerivedCompareAnalysis = useMemo(() => {
    if (derivedList.length === 0) return liveDerived;
    if (derivedList.length === 1) return liveDerived;
    return pickSmartComparisonTarget(derivedList, effectiveBaseline, targetId);
  }, [derivedList, targetId, effectiveBaseline, liveDerived]);

  const chartSeries = useMemo(() => {
    const visible = derivedList.filter((d) => !d.hidden);
    if (visible.length === 0) return [liveDerived];
    return showLiveOverlay ? [...visible, liveDerived] : visible;
  }, [derivedList, showLiveOverlay, liveDerived]);

  const report = useMemo(
    () => buildComparisonAnalysis(effectiveBaseline, effectiveTarget),
    [effectiveBaseline, effectiveTarget]
  );

  const exportCtx: CompareExportContext = useMemo(() => {
    const builds = derivedList.length > 0 ? derivedList : [liveDerived];
    return {
      builds,
      baseline: effectiveBaseline,
      target: effectiveTarget,
      detail: exportDetail,
      ambientC,
      altitudeM,
    };
  }, [derivedList, liveDerived, effectiveBaseline, effectiveTarget, exportDetail, ambientC, altitudeM]);

  const textReport = useMemo(() => {
    if (!exportOpen) return '';
    return buildCompareTextReport(exportCtx);
  }, [exportOpen, exportCtx]);

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard?.writeText(textReport);
      setCopiedFeedback(true);
      setTimeout(() => setCopiedFeedback(false), 2000);
    } catch {
      // Fallback copy via temporary textarea if clipboard permission is blocked inside iframe
      const ta = document.createElement('textarea');
      ta.value = textReport;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedFeedback(true);
        setTimeout(() => setCopiedFeedback(false), 2000);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const handleDownloadPdf = () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    requestAnimationFrame(() => {
      try {
        exportComparePdf(exportCtx);
      } finally {
        setPdfBusy(false);
      }
    });
  };

  const bestPower = Math.max(0, ...derivedList.map((d) => d.powerHp));
  const bestWhp = Math.max(0, ...derivedList.map((d) => d.peakWhp));
  const bestTorque = Math.max(0, ...derivedList.map((d) => d.torqueNm));
  const bestMaxSpeed = Math.max(0, ...derivedList.map((d) => d.maxSpeedKmh));
  const bestCruise = derivedList.length ? Math.min(...derivedList.map((d) => d.cruiseRpm100)) : 0;
  const vals060 = derivedList.map((d) => d.t060).filter((v): v is number => v !== null);
  const best060 = vals060.length ? Math.min(...vals060) : null;
  const vals0100 = derivedList.map((d) => d.t0100).filter((v): v is number => v !== null);
  const best0100 = vals0100.length ? Math.min(...vals0100) : null;

  return (
    <div className="flex h-full min-h-0 flex-col p-2.5 sm:p-3">
      {/* Header */}
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#2b2b2b] pb-1.5">
        <div>
          <span className="izh-kicker">Лаборатория сравнения</span>
          <h2 className="mt-0.5 font-serif text-base font-bold sm:text-lg">
            Сравнительный анализ сборок: ВСХ, разгон, крейсер и влияние доработок ({compareList.length}/8)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {compareList.length > 0 && (
            <button
              type="button"
              data-active={showLiveOverlay}
              onClick={() => setShowLiveOverlay((v) => !v)}
              className="izh-btn px-2.5 py-1 text-[10px]"
              title="Наложить пунктиром текущую сборку из гаража поверх сохранённых"
            >
              {showLiveOverlay ? 'Текущая на графике: ВКЛ' : '+ Наложить текущую'}
            </button>
          )}
          <button
            type="button"
            data-testid="cmp-export-open"
            onClick={() => {
              setCopiedFeedback(false);
              setExportOpen(true);
            }}
            className="izh-btn px-2.5 py-1 text-[10px]"
            title="Выгрузить отчёт сравнения в PDF или TXT (короткая сводка или полный технический отчёт)"
          >
            ⤓ Экспорт отчёта
          </button>
          <button
            type="button"
            data-testid="cmp-save-current"
            onClick={onSaveCurrent}
            className="izh-btn border-[#1d5c8f] bg-[#1d5c8f] px-3 py-1 text-[10px] text-white"
          >
            + Зафиксировать текущую сборку
          </button>
        </div>
      </div>

      {/* Dual Color-Matched Charts */}
      <div className="mb-2 grid shrink-0 grid-cols-1 gap-2.5 lg:grid-cols-2">
        <ComparePowerChartCanvas
          series={chartSeries}
          targetId={effectiveTarget.id}
          metric={powerMetric}
          onMetricChange={setPowerMetric}
          heightClass="h-[204px]"
        />
        <CompareDriveChartCanvas
          series={chartSeries}
          targetId={effectiveTarget.id}
          mode={driveMode}
          onModeChange={setDriveMode}
          heightClass="h-[204px]"
        />
      </div>

      {compareList.length === 0 ? (
        <div className="izh-card flex min-h-0 flex-1 flex-col justify-center gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b2b2b]/20 pb-2">
            <div>
              <div className="font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                Активная конфигурация на графиках выше
              </div>
              <div className="font-serif text-sm font-bold">
                {cfg.showroomId || cfg.presetId} · {liveDerived.dispCc} см³ · {liveDerived.gearbox.short} · ГП{' '}
                {liveDerived.fd.toFixed(2)}
              </div>
            </div>
            <button
              type="button"
              onClick={onSaveCurrent}
              className="izh-btn border-[#1d5c8f] bg-[#1d5c8f] px-3 py-1 text-[10px] text-white"
            >
              + Сохранить для сравнения
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px] sm:grid-cols-6">
            {[
              ['Объём / СЖ', `${liveDerived.dispCc} см³ · ${liveDerived.compression.toFixed(2)}:1`],
              ['BHP / WHP', `${liveDerived.powerHp} / ${liveDerived.peakWhp} л.с.`],
              ['0–60 / 0–100', `${liveDerived.t060 ?? '—'} / ${liveDerived.t0100 ?? '—'} с`],
              ['Крейсер @100', `${liveDerived.cruiseRpm100} об/м`],
              ['Vmax (расч.)', `${liveDerived.maxSpeedKmh} км/ч`],
              ['Расход 90/гор.', `${liveDerived.fuel.highway90L100} / ${liveDerived.fuel.cityL100} л`],
            ].map(([k, v]) => (
              <div key={k} className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                <div className="text-[8.5px] text-[#6b6353]">{k}</div>
                <b className="tabular-nums">{v}</b>
              </div>
            ))}
          </div>

          <p className="font-mono text-[10px] text-[#6b6353]">
            Зафиксируйте текущую сборку, затем переключите пресет или КПП — внизу сразу появится сравнительная матрица с дельтами (Δ) и разбор влияния каждой доработки.
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {/* Matrix Table */}
          <div className="izh-card min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse font-mono text-[10px]">
              <thead className="sticky top-0 z-10">
                <tr className="border-b-2 border-[#2b2b2b] bg-[#ede5d4] text-left">
                  <th className="p-1.5">Сборка (эталон / цвет / имя)</th>
                  <th className="p-1.5">ДВС / СЖ</th>
                  <th className="p-1.5">BHP / WHP</th>
                  <th className="p-1.5">Момент</th>
                  <th className="p-1.5">0–60</th>
                  <th className="p-1.5">0–100</th>
                  <th className="p-1.5">Крейсер @100</th>
                  <th className="p-1.5">Vmax</th>
                  <th className="p-1.5">Расход 90/г</th>
                  <th className="p-1.5">КПП · ГП · Ходовая</th>
                  <th className="p-1.5 text-right">Действия</th>
                </tr>
              </thead>
              <tbody>
                {derivedList.map((d) => {
                  const snap = compareList.find((c) => c.id === d.id)!;
                  const isBase = d.id === effectiveBaseline.id;
                  const isTarget = d.id === effectiveTarget.id;
                  const hasWarn = d.brakeDiag.failed || 'warn' in d.dropDiag;

                  return (
                    <tr
                      key={d.id}
                      onClick={() => {
                        if (!isBase) setTargetId(d.id);
                      }}
                      className={`cursor-pointer border-b border-[#2b2b2b]/15 transition-colors ${
                        isTarget
                          ? 'bg-[#ede5d4]/75'
                          : isBase
                            ? 'bg-[#f4efe6]/85'
                            : 'odd:bg-[#fbf8f1] hover:bg-[#f4efe6]/60'
                      }`}
                    >
                      <td className="p-1.5 font-bold" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setBaselineId(d.id)}
                            title={isBase ? 'Текущий эталон' : 'Сделать эталоном для расчёта Δ'}
                            className={`border px-1 py-0.5 text-[8.5px] font-bold ${
                              isBase
                                ? 'border-[#2b2b2b] bg-[#2b2b2b] text-[#fbf8f1]'
                                : 'border-[#2b2b2b]/30 bg-white text-[#6b6353] hover:border-[#2b2b2b]'
                            }`}
                          >
                            {isBase ? 'ЭТЛ' : '★'}
                          </button>
                          <button
                            type="button"
                            aria-label="Сменить цвет графика"
                            title="Нажмите для смены цвета кривой"
                            onClick={() => {
                              const nextCol = PALETTE[(PALETTE.indexOf(d.color) + 1) % PALETTE.length];
                              onSetColor(d.id, nextCol);
                            }}
                            className="h-4 w-4 shrink-0 cursor-pointer border border-[#2b2b2b]"
                            style={{ backgroundColor: d.color }}
                          />
                          <input
                            type="text"
                            value={d.label}
                            onChange={(e) => onRename(d.id, e.target.value)}
                            aria-label="Название сборки"
                            className="w-[132px] border border-[#2b2b2b]/30 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold"
                          />
                        </div>
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        {d.dispCc} · {d.compression.toFixed(2)}
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        <span className={d.powerHp === bestPower ? 'font-bold text-[#c1272d]' : ''}>
                          {d.powerHp}
                        </span>
                        <span className="text-[#6b6353]"> / </span>
                        <span className={d.peakWhp === bestWhp ? 'font-bold text-[#1d5c8f]' : ''}>
                          {d.peakWhp}
                        </span>
                        {!isBase && fmtDeltaInline(d.peakWhp - effectiveBaseline.peakWhp, '')}
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        <span className={d.torqueNm === bestTorque ? 'font-bold text-[#1d5c8f]' : ''}>
                          {d.torqueNm}
                        </span>
                        {!isBase && fmtDeltaInline(d.torqueNm - effectiveBaseline.torqueNm, '')}
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        <span className={best060 !== null && d.t060 === best060 ? 'font-bold text-[#266b38]' : ''}>
                          {d.t060 !== null ? `${d.t060.toFixed(1)} с` : '—'}
                        </span>
                        {!isBase &&
                          d.t060 !== null &&
                          effectiveBaseline.t060 !== null &&
                          fmtDeltaInline(d.t060 - effectiveBaseline.t060, '', {
                            decimals: 1,
                            invertGood: true,
                          })}
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        <span className={best0100 !== null && d.t0100 === best0100 ? 'font-bold text-[#266b38]' : ''}>
                          {d.t0100 !== null ? `${d.t0100.toFixed(1)} с` : '—'}
                        </span>
                        {!isBase &&
                          d.t0100 !== null &&
                          effectiveBaseline.t0100 !== null &&
                          fmtDeltaInline(d.t0100 - effectiveBaseline.t0100, '', {
                            decimals: 1,
                            invertGood: true,
                          })}
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        <span className={d.cruiseRpm100 === bestCruise ? 'font-bold text-[#266b38]' : ''}>
                          {d.cruiseRpm100}
                        </span>
                        {!isBase &&
                          fmtDeltaInline(d.cruiseRpm100 - effectiveBaseline.cruiseRpm100, '', {
                            invertGood: true,
                          })}
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        <span className={d.maxSpeedKmh === bestMaxSpeed ? 'font-bold text-[#266b38]' : ''}>
                          {d.maxSpeedKmh}
                        </span>
                        {!isBase && fmtDeltaInline(d.maxSpeedKmh - effectiveBaseline.maxSpeedKmh, '')}
                      </td>

                      <td className="p-1.5 whitespace-nowrap tabular-nums">
                        {d.fuel.highway90L100.toFixed(1)} / {d.fuel.cityL100.toFixed(1)} л
                      </td>

                      <td className="p-1.5 whitespace-nowrap">
                        <span>
                          {d.gearbox.short} · {d.fd.toFixed(2)} · {d.dropDiag.clearanceMm}мм
                        </span>
                        {hasWarn && (
                          <span
                            className="ml-1 border border-[#c1272d] bg-[#fee2e2] px-1 text-[8.5px] font-bold text-[#9e1b20]"
                            title={d.brakeDiag.failed ? d.brakeDiag.message : (d.dropDiag as { warn?: string }).warn}
                          >
                            !
                          </span>
                        )}
                      </td>

                      <td className="p-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            data-active={!d.hidden}
                            onClick={() => onToggleHidden(d.id)}
                            className="izh-btn px-1.5 py-0.5 text-[8.5px]"
                          >
                            {d.hidden ? 'Скрыт' : 'Кривая'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadSnapshot(snap)}
                            className="izh-btn px-1.5 py-0.5 text-[8.5px]"
                          >
                            В гараж
                          </button>
                          <button
                            type="button"
                            aria-label={`Удалить ${d.label}`}
                            onClick={() => onDelete(d.id)}
                            className="izh-btn border-[#c1272d] px-1.5 py-0.5 text-[8.5px] text-[#c1272d]"
                          >
                            ✕
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Collapsible Causal Factor Analysis Bar + Expandable Drop-Up Drawer */}
          <div className="relative shrink-0" data-testid="cmp-factor-card">
            {factorsOpen && (
              <div
                data-testid="cmp-factor-drawer"
                className="izh-card absolute right-0 bottom-full left-0 z-20 mb-1.5 border-2 border-[#2b2b2b] bg-[#f4efe6] p-3 shadow-[0_-6px_18px_rgba(43,43,43,0.18)]"
              >
                <div className="mb-2 flex items-center justify-between border-b border-[#2b2b2b]/25 pb-1.5 font-mono text-[10px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold uppercase text-[#2b2b2b]">
                      Детальный разбор влияния:
                    </span>
                    <span className="inline-flex items-center gap-1 border border-[#2b2b2b]/30 bg-[#fbf8f1] px-1.5 py-0.5 font-bold">
                      <span
                        className="inline-block h-2.5 w-2.5 border border-[#2b2b2b]"
                        style={{ backgroundColor: effectiveBaseline.color }}
                      />
                      {effectiveBaseline.label}
                    </span>
                    <span className="text-[#6b6353]">→</span>
                    <span className="inline-flex items-center gap-1 border border-[#2b2b2b] bg-[#ede5d4] px-1.5 py-0.5 font-bold">
                      <span
                        className="inline-block h-2.5 w-2.5 border border-[#2b2b2b]"
                        style={{ backgroundColor: effectiveTarget.color }}
                      />
                      {effectiveTarget.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFactorsOpen(false)}
                    className="izh-btn px-2 py-0.5 text-[9.5px]"
                  >
                    ▴ Свернуть
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {report.factors.map((f) => {
                    const borderColor =
                      f.tone === 'pos'
                        ? 'border-l-[#266b38]'
                        : f.tone === 'warn'
                          ? 'border-l-[#b45309]'
                          : 'border-l-[#1d5c8f]';
                    const headColor =
                      f.tone === 'pos'
                        ? 'text-[#14532d]'
                        : f.tone === 'warn'
                          ? 'text-[#9a3412]'
                          : 'text-[#2b2b2b]';

                    return (
                      <div
                        key={f.category}
                        className={`flex flex-col justify-center border border-[#2b2b2b]/25 border-l-4 ${borderColor} bg-[#fbf8f1] px-2.5 py-2 font-mono`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[9px] font-bold uppercase text-[#6b6353]">
                            {f.category}
                          </span>
                          <span className={`text-[10.5px] font-bold tabular-nums ${headColor}`}>
                            {f.headline}
                          </span>
                        </div>
                        <div className="mt-1 text-[10px] leading-snug text-[#433d33]">
                          {f.detail}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="izh-card flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 font-mono text-[10px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold uppercase text-[#2b2b2b]">
                  Анализ влияния:
                </span>
                <span className="inline-flex items-center gap-1 border border-[#2b2b2b]/30 bg-[#f4efe6] px-1.5 py-0.5 font-bold">
                  <span
                    className="inline-block h-2.5 w-2.5 border border-[#2b2b2b]"
                    style={{ backgroundColor: effectiveBaseline.color }}
                  />
                  {effectiveBaseline.label}
                </span>
                <span className="text-[#6b6353]">→</span>
                <span className="inline-flex items-center gap-1 border border-[#2b2b2b] bg-[#ede5d4] px-1.5 py-0.5 font-bold">
                  <span
                    className="inline-block h-2.5 w-2.5 border border-[#2b2b2b]"
                    style={{ backgroundColor: effectiveTarget.color }}
                  />
                  {effectiveTarget.label}
                </span>
                {report.factors[0] && (
                  <span className="hidden text-[9.5px] text-[#5b4a30] xl:inline">
                    · {report.factors[0].headline}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {derivedList.length >= 2 && (
                  <div className="flex items-center gap-1.5 text-[9.5px] text-[#6b6353]">
                    <span>Сравнить с:</span>
                    <select
                      aria-label="Выбрать сборку для разбора"
                      value={effectiveTarget.id}
                      onChange={(e) => setTargetId(Number(e.target.value))}
                      className="border border-[#2b2b2b] bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#2b2b2b]"
                    >
                      {derivedList
                        .filter((d) => d.id !== effectiveBaseline.id)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                <button
                  type="button"
                  data-testid="cmp-factor-toggle"
                  aria-expanded={factorsOpen}
                  data-active={factorsOpen}
                  onClick={() => setFactorsOpen((v) => !v)}
                  className="izh-btn px-2.5 py-0.5 text-[9.5px]"
                >
                  {factorsOpen ? '▴ Скрыть разбор' : '▾ Разбор (4 фактора)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {exportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3"
          onClick={() => setExportOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cmp-export-title"
            data-testid="cmp-export-dialog"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-[880px] flex-col border-2 border-[#2b2b2b] bg-[#f4efe6] p-4 shadow-[6px_6px_0_#2b2b2b]"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-2 border-b-2 border-[#2b2b2b] pb-2">
              <div>
                <span className="izh-kicker">Выгрузка сравнения</span>
                <h3 id="cmp-export-title" className="mt-0.5 font-serif text-base font-bold text-[#2b2b2b]">
                  Экспорт технического отчёта ({exportCtx.builds.length}{' '}
                  {exportCtx.builds.length === 1 ? 'сборка' : exportCtx.builds.length < 5 ? 'сборки' : 'сборок'})
                </h3>
              </div>
              <button
                type="button"
                aria-label="Закрыть окно экспорта"
                onClick={() => setExportOpen(false)}
                className="izh-btn px-2 py-0.5 text-xs"
              >
                ✕
              </button>
            </div>

            {/* Detail Level Switcher */}
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={exportDetail === 'short'}
                data-testid="cmp-export-mode-short"
                onClick={() => setExportDetail('short')}
                className={`cursor-pointer border-2 p-2.5 text-left ${
                  exportDetail === 'short'
                    ? 'border-[#c1272d] bg-[#fbf8f1] shadow-[2px_2px_0_#c1272d]'
                    : 'border-[#2b2b2b]/35 bg-[#ede5d4]/60 hover:border-[#2b2b2b]'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#2b2b2b]">
                  <span>
                    {exportDetail === 'short' ? '● ' : '○ '}Короткий (сводка)
                  </span>
                  <span
                    className={`border px-1.5 py-0.5 text-[9px] ${
                      exportDetail === 'short'
                        ? 'border-[#c1272d] bg-[#c1272d] text-white'
                        : 'border-[#2b2b2b]/40 bg-[#f4efe6] text-[#2b2b2b]'
                    }`}
                  >
                    1 стр. PDF
                  </span>
                </div>
                <p className="mt-1 font-mono text-[9.5px] leading-snug text-[#5b4a30]">
                  Таблица показателей с дельтами Δ, графики мощности (BHP/WHP) и разгона 0–140, разбор 4 факторов.
                </p>
              </button>

              <button
                type="button"
                aria-pressed={exportDetail === 'full'}
                data-testid="cmp-export-mode-full"
                onClick={() => setExportDetail('full')}
                className={`cursor-pointer border-2 p-2.5 text-left ${
                  exportDetail === 'full'
                    ? 'border-[#c1272d] bg-[#fbf8f1] shadow-[2px_2px_0_#c1272d]'
                    : 'border-[#2b2b2b]/35 bg-[#ede5d4]/60 hover:border-[#2b2b2b]'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold text-[#2b2b2b]">
                  <span>
                    {exportDetail === 'full' ? '● ' : '○ '}Полный (максимум)
                  </span>
                  <span
                    className={`border px-1.5 py-0.5 text-[9px] ${
                      exportDetail === 'full'
                        ? 'border-[#c1272d] bg-[#c1272d] text-white'
                        : 'border-[#2b2b2b]/40 bg-[#f4efe6] text-[#2b2b2b]'
                    }`}
                  >
                    3 стр. PDF
                  </span>
                </div>
                <p className="mt-1 font-mono text-[9.5px] leading-snug text-[#5b4a30]">
                  Все паспорта узлов (КШМ, ГБЦ, КПП, ГТЦ, предупреждения), 4 графика 2×2, отсечки 1–5 передач и таблица ВСХ по об/мин.
                </p>
              </button>
            </div>

            {/* Live Text Preview */}
            <div className="mt-3 flex min-h-0 flex-1 flex-col">
              <div className="mb-1 flex items-center justify-between font-mono text-[9.5px] text-[#6b6353]">
                <span>Предпросмотр текстового протокола (UTF-8 TXT):</span>
                <span>
                  Эталон: <b className="text-[#2b2b2b]">{effectiveBaseline.label}</b> · {ambientC > 0 ? `+${ambientC}` : ambientC}°C, {altitudeM} м
                </span>
              </div>
              <pre
                data-testid="export-preview"
                className="max-h-[320px] min-h-[180px] flex-1 overflow-auto border border-[#2b2b2b]/50 bg-[#fbf8f1] p-2.5 font-mono text-[9.5px] leading-relaxed text-[#2b2b2b] whitespace-pre"
              >
                {textReport}
              </pre>
            </div>

            {/* Action Buttons */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#2b2b2b]/25 pt-2.5">
              <button
                type="button"
                data-testid="cmp-export-copy"
                onClick={handleCopyReport}
                className="izh-btn px-3 py-1.5 text-[10.5px]"
              >
                {copiedFeedback ? '✓ Скопировано!' : 'Копировать текст'}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="cmp-export-txt"
                  onClick={() => exportCompareTextFile(textReport, exportDetail)}
                  className="izh-btn px-3 py-1.5 text-[10.5px]"
                >
                  ⤓ Скачать TXT
                </button>
                <button
                  type="button"
                  data-testid="cmp-export-pdf"
                  data-active="true"
                  disabled={pdfBusy}
                  onClick={handleDownloadPdf}
                  className="izh-btn px-3.5 py-1.5 text-[10.5px]"
                >
                  {pdfBusy ? 'Генерация PDF…' : `⤓ Скачать PDF (${exportDetail === 'short' ? '1 стр.' : '3 стр.'})`}
                </button>
                <button
                  type="button"
                  onClick={() => setExportOpen(false)}
                  className="izh-btn px-2.5 py-1.5 text-[10.5px]"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
