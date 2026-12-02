import React, { useState } from 'react';
import type { LogMessage, SimSnapshot } from '../sim/types';

interface JournalViewProps {
  snap: SimSnapshot;
  onClear: () => void;
  onRepair: () => void;
}

export const JournalView: React.FC<JournalViewProps> = ({ snap, onClear, onRepair }) => {
  const [filter, setFilter] = useState<'all' | LogMessage['kind']>('all');

  const filtered =
    filter === 'all' ? snap.messages : snap.messages.filter((m) => m.kind === filter);

  const healthBars = [
    ['Стабильность ХХ', Math.round(snap.stability * 100), '#266b38'],
    ['Вибрация КШМ', Math.round(Math.min(100, snap.vibration * 100)), '#b45309'],
    ['Детонация', Math.round(Math.min(100, snap.knockLevel * 100)), '#c1272d'],
    ['Износ ДВС', Math.round(snap.wearPct), '#6b6353'],
  ] as const;

  return (
    <div className="flex h-full min-h-0 flex-col p-2.5 sm:p-3">
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#2b2b2b] pb-2">
        <div>
          <span className="izh-kicker">Бортовой журнал · хроника испытаний</span>
          <h2 className="mt-0.5 font-serif text-base font-bold sm:text-lg">
            Записей в памяти: {snap.messages.length} (отфильтровано: {filtered.length})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['all', 'Все'],
              ['ok', 'Успех'],
              ['warn', 'Предупр.'],
              ['error', 'Аварии'],
              ['info', 'Инфо'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-active={filter === id}
              onClick={() => setFilter(id)}
              className="izh-btn px-2 py-0.5 text-[10px]"
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={onClear}
            className="izh-btn border-[#c1272d] px-2.5 py-0.5 text-[10px] text-[#c1272d]"
          >
            Очистить журнал
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[1.35fr_0.85fr]">
        {/* Left: Log paper */}
        <div className="izh-card flex min-h-0 flex-col overflow-hidden">
          <div className="shrink-0 bg-[#2b2b2b] px-3 py-1 font-mono text-[10px] font-bold text-[#f4efe6]">
            &gt; ХРОНИКА СОБЫТИЙ СИМУЛЯТОРА · АВТОСОХРАНЕНИЕ В LOCALSTORAGE
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3 font-mono text-[11px]">
            {filtered.length === 0 ? (
              <p className="text-[#6b6353]">Записей в выбранной категории нет.</p>
            ) : (
              filtered.map((m) => (
                <div
                  key={m.id}
                  className={`border-b border-[#2b2b2b]/10 pb-1 ${
                    m.kind === 'error'
                      ? 'font-bold text-[#c1272d]'
                      : m.kind === 'warn'
                        ? 'text-[#b45309]'
                        : m.kind === 'ok'
                          ? 'text-[#266b38]'
                          : 'text-[#2b2b2b]'
                  }`}
                >
                  <span className="mr-2 text-[#6b6353]">
                    [{new Date(m.t * 1000).toISOString().substring(14, 19)}]
                  </span>
                  {m.text}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Live telemetry snapshot & wear bars */}
        <div className="flex flex-col gap-3">
          <div className="izh-card p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase text-[#6b6353]">
                Текущие показания
              </span>
              {(snap.seized || snap.wearPct > 0) && (
                <button
                  type="button"
                  onClick={onRepair}
                  className="izh-btn border-[#266b38] bg-[#266b38] px-2 py-0.5 text-[10px] text-white"
                >
                  Капремонт ДВС
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              {[
                ['Обороты', `${Math.round(snap.rpm)} об/мин`],
                ['Скорость', `${Math.round(snap.speedKmh)} км/ч`],
                ['t ОЖ', `${Math.round(snap.tempC)} °C`],
                ['Давление масла', `${snap.oilKgf.toFixed(1)} кгс/см²`],
                ['Бортсеть', `${snap.batteryV.toFixed(1)} В (${snap.ampA.toFixed(0)} А)`],
                ['Пробег / Топливо', `${snap.distanceKm.toFixed(2)} км / ${snap.fuelUsedL.toFixed(2)} л`],
              ].map(([k, v]) => (
                <div key={k} className="border border-[#2b2b2b]/25 bg-[#f4efe6] p-2">
                  <div className="text-[9px] text-[#6b6353]">{k}</div>
                  <b className="tabular-nums">{v}</b>
                </div>
              ))}
            </div>
          </div>

          <div className="izh-card p-3">
            <div className="mb-2 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
              Техсостояние мотора
            </div>
            <div className="space-y-2.5">
              {healthBars.map(([label, val, col]) => (
                <div key={label} className="font-mono text-[10.5px]">
                  <div className="mb-0.5 flex justify-between">
                    <span>{label}</span>
                    <b className="tabular-nums">{val}%</b>
                  </div>
                  <div className="h-2.5 border border-[#2b2b2b] bg-[#ede5d4]">
                    <div className="h-full" style={{ width: `${val}%`, backgroundColor: col }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
