import React from 'react';
import type { DashboardLightsState, SimSnapshot } from '../sim/types';

interface DashboardClusterProps {
  snap: SimSnapshot;
  redline: number;
  lights: DashboardLightsState;
  onLightsChange: (next: DashboardLightsState) => void;
  wipePhase?: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function RoundGauge({
  title,
  unit,
  frac,
  minLabel,
  midLabel,
  maxLabel,
  warn,
  readout,
}: {
  title: string;
  unit: string;
  frac: number;
  minLabel: string;
  midLabel: string;
  maxLabel: string;
  warn?: boolean;
  readout: string;
}) {
  const angle = -62 + clamp(frac, 0, 1) * 124;
  return (
    <div
      className={`relative flex flex-col items-center justify-between border px-1.5 py-1.5 ${
        warn
          ? 'border-[#c1272d] bg-[#241313] text-[#f4efe6]'
          : 'border-[#2b2b2b] bg-[#1b1c1a] text-[#e8e0cc]'
      }`}
    >
      <div className="flex w-full items-center justify-between font-mono text-[8.5px] uppercase tracking-wider text-[#b6ad98]">
        <span>{title}</span>
        <span className="tabular-nums text-[#f4efe6]">{readout}</span>
      </div>

      <svg viewBox="0 0 80 48" className="h-8 w-full overflow-visible">
        <path
          d="M 11 40 A 30 30 0 0 1 69 40"
          fill="none"
          stroke="#4c483d"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M 55 15 A 30 30 0 0 1 69 40"
          fill="none"
          stroke={warn ? '#ef4444' : '#c1272d'}
          strokeWidth="3"
          strokeOpacity="0.65"
        />
        <g transform={`translate(40,40) rotate(${angle.toFixed(1)})`}>
          <line
            x1="0"
            y1="2"
            x2="0"
            y2="-28"
            stroke="#e04f3e"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="0" cy="0" r="3.2" fill="#d9d1bc" />
        </g>
        <text x="8" y="46" fontSize="7" fill="#9b917c" fontFamily="monospace">
          {minLabel}
        </text>
        <text x="40" y="10" fontSize="7" fill="#9b917c" fontFamily="monospace" textAnchor="middle">
          {midLabel}
        </text>
        <text x="72" y="46" fontSize="7" fill="#9b917c" fontFamily="monospace" textAnchor="end">
          {maxLabel}
        </text>
      </svg>

      <div className="font-mono text-[7.5px] leading-none tracking-wider text-[#9b917c]">{unit}</div>
    </div>
  );
}

export const DashboardCluster: React.FC<DashboardClusterProps> = ({
  snap,
  redline,
  lights,
  onLightsChange,
}) => {
  const powered = snap.key !== 'off';
  const speed = clamp(snap.speedKmh, 0, 165);
  const rpm = clamp(snap.rpm, 0, 8200);

  // Tape speedometer horizontal translation (px along 640px ruler)
  const tapeOffsetPx = clamp(speed / 160, 0, 1) * 640;

  // Tachometer needle (-120° to +120°)
  const tachAngle = -120 + (rpm / 8000) * 240;
  const redlineFrac = clamp(redline / 8000, 0.5, 0.98);

  // 4 round gauges fractions
  const ampFrac = clamp((snap.ampA + 30) / 60, 0, 1);
  const fuelRemL = Math.max(0, 46 - snap.fuelUsedL);
  const fuelFrac = clamp(fuelRemL / 46, 0, 1);
  const oilFrac = clamp(snap.oilKgf / 5, 0, 1);
  const waterFrac = clamp((snap.tempC - 40) / 80, 0, 1);

  const odoDigits = Math.floor(clamp(snap.distanceKm, 0, 999999))
    .toString()
    .padStart(6, '0')
    .split('');

  const knobDeg = lights.mode === 0 ? -42 : lights.mode === 1 ? 0 : 42;
  const modeLabel = lights.mode === 0 ? '0' : lights.mode === 1 ? 'ГАБ' : 'ФАР';

  return (
    <div className="flex flex-col gap-1.5">
      {/* Main 1973 ИЖ-2125 Instrument Binnacle */}
      <div className="border-2 border-[#2b2b2b] bg-[#161714] p-2 text-[#f4efe6] shadow-inner">
        <div className="mb-1.5 flex items-center justify-between border-b border-[#3a3830] pb-1 font-mono text-[9px] tracking-wider text-[#b9b09a]">
          <span>ЩИТОК ПРИБОРОВ ИЖ-2125 · 1973</span>
          <div className="flex items-center gap-1">
            {([1, 3, 4, 2] as const).map((cylNum, idx) => {
              const cylIdx = idx === 0 ? 0 : idx === 1 ? 2 : idx === 2 ? 3 : 1;
              const fired = snap.cylFire[cylIdx];
              const missed = snap.cylMisfire[cylIdx];
              return (
                <span
                  key={cylNum}
                  title={`Цилиндр ${cylNum}`}
                  className={`inline-flex h-3.5 w-3.5 items-center justify-center border font-mono text-[8px] font-bold ${
                    missed
                      ? 'border-[#c1272d] bg-[#c1272d] text-white'
                      : fired
                        ? 'border-[#f59e0b] bg-[#f59e0b] text-[#1b1c1a]'
                        : 'border-[#4a463a] bg-[#22231e] text-[#7c7461]'
                  }`}
                >
                  {cylNum}
                </span>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1.25fr_0.95fr]">
          {/* Left: Linear Tape Speedometer + 6-digit Odometer + Warning Lamps */}
          <div className="flex flex-col justify-between border border-[#3a3830] bg-[#10110f] p-1.5">
            <div className="flex items-center justify-between font-mono text-[9px] text-[#a89f8b]">
              <span>СП-118 · КМ/Ч</span>
              <span className="tabular-nums text-[11px] font-bold text-[#f4efe6]" data-testid="dash-speed">
                {Math.round(speed)} км/ч
              </span>
            </div>

            {/* Linear tape track: centerline indicator stays fixed at 50%; ruler slides smoothly underneath */}
            <div className="relative my-1 h-9 overflow-hidden border border-[#4a463a] bg-[#1c1d19]">
              <div
                className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-[#c1272d]/20"
              />
              <div
                className="absolute inset-y-0 left-1/2 w-[640px] transition-transform duration-75"
                style={{
                  transform: `translateX(-${tapeOffsetPx}px)`,
                }}
              >
                {Array.from({ length: 17 }, (_, idx) => idx * 10).map((mark) => {
                  const isMajor = mark % 20 === 0;
                  return (
                    <div
                      key={mark}
                      className="absolute bottom-1 flex -translate-x-1/2 flex-col items-center"
                      style={{ left: `${(mark / 160) * 100}%` }}
                    >
                      {isMajor && (
                        <span
                          className={`font-mono text-[10px] font-bold leading-none ${
                            mark >= 120 ? 'text-[#e05248]' : 'text-[#efe7d2]'
                          }`}
                        >
                          {mark}
                        </span>
                      )}
                      <div
                        className={`mt-1 w-[2px] ${
                          isMajor ? 'h-2.5 bg-[#efe7d2]' : 'h-1.5 bg-[#9b917c]'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              {/* Fixed centerline indicator */}
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-[#f59e0b]" />
            </div>

            {/* 6-digit Mechanical Odometer + Tell-tale lamps */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-0.5 border border-[#4a463a] bg-[#0b0c0a] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums">
                {odoDigits.map((d, i) => (
                  <span
                    key={i}
                    className={`inline-block w-3 text-center ${
                      i === 5 ? 'bg-[#2a2720] text-[#f59e0b]' : 'text-[#f4efe6]'
                    }`}
                  >
                    {d}
                  </span>
                ))}
                <span className="ml-1 text-[9px] text-[#9b917c]">КМ</span>
              </div>

              <div className="flex items-center gap-1 font-mono text-[8.5px] font-bold">
                <span
                  className={`border px-1 py-0.5 ${
                    powered && snap.oilLow
                      ? 'border-[#ef4444] bg-[#c1272d] text-white'
                      : 'border-[#3a3830] text-[#6b6353]'
                  }`}
                >
                  МАСЛО
                </span>
                <span
                  className={`border px-1 py-0.5 ${
                    powered && snap.ampA < -1
                      ? 'border-[#ef4444] bg-[#c1272d] text-white'
                      : 'border-[#3a3830] text-[#6b6353]'
                  }`}
                >
                  АКБ
                </span>
                <span
                  className={`border px-1 py-0.5 ${
                    lights.mode >= 2 && lights.beam === 'high'
                      ? 'border-[#3b82f6] bg-[#1d4ed8] text-white'
                      : 'border-[#3a3830] text-[#6b6353]'
                  }`}
                >
                  ДАЛЬН
                </span>
                <span
                  className={`border px-1 py-0.5 ${
                    snap.choke > 0.1
                      ? 'border-[#f59e0b] bg-[#b45309] text-white'
                      : 'border-[#3a3830] text-[#6b6353]'
                  }`}
                >
                  ПОДСОС
                </span>
              </div>
            </div>
          </div>

          {/* Right: Dial Tachometer (0-80 x 100 rpm) */}
          <div className="flex flex-col items-center justify-between border border-[#3a3830] bg-[#10110f] p-1.5">
            <div className="flex w-full items-center justify-between font-mono text-[9px] text-[#a89f8b]">
              <span>ТХ-193 · ×100</span>
              <span
                className={`tabular-nums text-[11px] font-bold ${
                  snap.limiter ? 'text-[#ef4444]' : 'text-[#f4efe6]'
                }`}
                data-testid="dash-rpm"
              >
                {Math.round(rpm)} об/м
              </span>
            </div>

            <svg viewBox="0 0 110 86" className="h-[60px] w-full max-w-[125px] overflow-visible">
              <circle cx="55" cy="50" r="36" fill="#181916" stroke="#4a463a" strokeWidth="2" />
              {/* Redline zone arc */}
              {(() => {
                const startA = (-120 + redlineFrac * 240 - 90) * (Math.PI / 180);
                const endA = (120 - 90) * (Math.PI / 180);
                const x1 = 55 + 31 * Math.cos(startA);
                const y1 = 50 + 31 * Math.sin(startA);
                const x2 = 55 + 31 * Math.cos(endA);
                const y2 = 50 + 31 * Math.sin(endA);
                return (
                  <path
                    d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} A 31 31 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                    fill="none"
                    stroke="#c1272d"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                );
              })()}
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => {
                const a = (-120 + (k / 8) * 240 - 90) * (Math.PI / 180);
                const tx = 55 + 24 * Math.cos(a);
                const ty = 50 + 24 * Math.sin(a) + 2.5;
                const ox = 55 + 34 * Math.cos(a);
                const oy = 50 + 34 * Math.sin(a);
                const ix = 55 + 29 * Math.cos(a);
                const iy = 50 + 29 * Math.sin(a);
                return (
                  <g key={k}>
                    <line x1={ix} y1={iy} x2={ox} y2={oy} stroke="#d7cfba" strokeWidth="1.3" />
                    <text
                      x={tx}
                      y={ty}
                      fontSize="7"
                      fontFamily="monospace"
                      fontWeight="bold"
                      fill={k * 1000 >= redline ? '#ef4444' : '#e8e0cc'}
                      textAnchor="middle"
                    >
                      {k}
                    </text>
                  </g>
                );
              })}
              <g transform={`translate(55,50) rotate(${tachAngle.toFixed(1)})`}>
                <line x1="0" y1="6" x2="0" y2="-31" stroke="#e04f3e" strokeWidth="2.4" strokeLinecap="round" />
                <circle cx="0" cy="0" r="4" fill="#d9d1bc" />
              </g>
            </svg>

            <div className="flex w-full items-center justify-between font-mono text-[8.5px] text-[#9b917c]">
              <span>Отсечка: {redline}</span>
              <span className={snap.knockActive ? 'font-bold text-[#ef4444]' : ''}>
                {snap.knockActive ? 'ДЕТОНАЦИЯ!' : snap.limiter ? 'ОТСЕЧКА' : snap.gearLabel}
              </span>
            </div>
          </div>
        </div>

        {/* 4 Secondary Round Gauges */}
        <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <RoundGauge
            title="АМПЕР"
            unit="А"
            frac={ampFrac}
            minLabel="-30"
            midLabel="0"
            maxLabel="+30"
            warn={powered && snap.ampA < -4}
            readout={`${snap.ampA >= 0 ? '+' : ''}${snap.ampA.toFixed(0)}А`}
          />
          <RoundGauge
            title="БЕНЗИН"
            unit="Бак 46л"
            frac={fuelFrac}
            minLabel="0"
            midLabel="1/2"
            maxLabel="П"
            warn={fuelFrac < 0.14}
            readout={`${fuelRemL.toFixed(0)}л`}
          />
          <RoundGauge
            title="МАСЛО"
            unit="кгс/см²"
            frac={oilFrac}
            minLabel="0"
            midLabel="3"
            maxLabel="6"
            warn={powered && snap.oilLow}
            readout={snap.oilKgf.toFixed(1)}
          />
          <RoundGauge
            title="ВОДА"
            unit="°C"
            frac={waterFrac}
            minLabel="40"
            midLabel="80"
            maxLabel="120"
            warn={snap.tempC > 103}
            readout={`${Math.round(snap.tempC)}°`}
          />
        </div>
      </div>

      {/* 1973 Driver P44 Switchboard */}
      <div className="dash-shield">
        <div className="dash-shield-plate">
          <span>ЩИТОК ВОДИТЕЛЯ · П44</span>
          <span>1973 ГОСТ</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 p-1.5 sm:grid-cols-4">
          <button
            type="button"
            data-testid="btn-p44-mode"
            onClick={() =>
              onLightsChange({ ...lights, mode: ((lights.mode + 1) % 3) as 0 | 1 | 2 })
            }
            className={`flex items-center gap-1.5 border px-2 py-1 text-left transition-colors ${
              lights.mode > 0
                ? 'border-[#b45309] bg-[#fff7df]'
                : 'border-[#2b2b2b] bg-[#fbf8f1] hover:bg-[#fffcf4]'
            }`}
            aria-label={`Переключатель света П44: ${modeLabel}`}
          >
            <div className="sw-knob" style={{ transform: `rotate(${knobDeg}deg)` }}>
              <div className="sw-knob-pointer" />
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[9.5px] font-bold text-[#2b2b2b]">Свет П44</div>
              <div
                className={`font-mono text-[9px] font-bold ${
                  lights.mode === 2
                    ? 'text-[#266b38]'
                    : lights.mode === 1
                      ? 'text-[#b45309]'
                      : 'text-[#6b6353]'
                }`}
              >
                {lights.mode === 0 ? 'ВЫКЛ (0)' : lights.mode === 1 ? 'ГАБ (1)' : 'ФАР (2)'}
              </div>
            </div>
          </button>

          <button
            type="button"
            role="switch"
            data-testid="btn-p44-beam"
            aria-checked={lights.beam === 'high'}
            onClick={() =>
              onLightsChange({
                ...lights,
                beam: lights.beam === 'high' ? 'low' : 'high',
              })
            }
            className={`flex items-center justify-between gap-2 border px-2 py-1.5 text-left transition-colors ${
              lights.mode >= 2 && lights.beam === 'high'
                ? 'border-[#1d4ed8] bg-[#eff6ff]'
                : 'border-[#2b2b2b] bg-[#fbf8f1] hover:bg-[#fffcf4]'
            }`}
          >
            <div>
              <div className="font-mono text-[9.5px] font-bold text-[#2b2b2b]">Дальний</div>
              <div className="font-mono text-[9px] text-[#6b6353]">
                {lights.beam === 'high' ? 'ДАЛЬН' : 'БЛИЖН'}
              </div>
            </div>
            <span className={`sw-toggle ${lights.beam === 'high' ? 'is-on' : ''}`}>
              <span className="sw-toggle-lever" />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            data-testid="btn-p44-wiper"
            aria-checked={lights.wiper}
            onClick={() => onLightsChange({ ...lights, wiper: !lights.wiper })}
            className={`flex items-center justify-between gap-2 border px-2 py-1.5 text-left transition-colors ${
              lights.wiper
                ? 'border-[#266b38] bg-[#eefaf1]'
                : 'border-[#2b2b2b] bg-[#fbf8f1] hover:bg-[#fffcf4]'
            }`}
          >
            <div>
              <div className="font-mono text-[9.5px] font-bold text-[#2b2b2b]">СМ-881</div>
              <div className="font-mono text-[9px] text-[#6b6353]">
                {lights.wiper ? 'ДВОРН ВКЛ' : 'ДВОРН ВЫКЛ'}
              </div>
            </div>
            <span className={`sw-toggle ${lights.wiper ? 'is-on' : ''}`}>
              <span className="sw-toggle-lever" />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={lights.fan}
            onClick={() => onLightsChange({ ...lights, fan: !lights.fan })}
            className="flex items-center justify-between gap-2 border border-[#2b2b2b] bg-[#fbf8f1] px-2 py-1.5 text-left hover:bg-[#fffcf4]"
          >
            <div>
              <div className="font-mono text-[9.5px] font-bold text-[#2b2b2b]">Печка</div>
              <div className="font-mono text-[9px] text-[#6b6353]">
                {lights.fan ? 'ОБДУВ ВКЛ' : 'ВЫКЛ'}
              </div>
            </div>
            <span className={`sw-toggle ${lights.fan ? 'is-on' : ''}`}>
              <span className="sw-toggle-lever" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
