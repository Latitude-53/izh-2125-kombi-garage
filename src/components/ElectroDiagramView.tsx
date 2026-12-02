import React, { useState } from 'react';

interface CircuitDef {
  key: 'horn' | 'tail' | 'lights' | 'gauges' | 'coil' | 'start';
  fuse: string;
  bus: 'AM' | 'K3';
  y: number;
  label: string;
  sub: string;
}

const IZH_CIRCUITS: CircuitDef[] = [
  { key: 'horn', fuse: 'ПР-1', bus: 'AM', y: 84, label: 'Звуковой сигнал', sub: 'С-304 · без зажигания' },
  { key: 'tail', fuse: 'ПР-2', bus: 'AM', y: 166, label: 'Фонари ФП-13', sub: 'габариты · без зажигания' },
  { key: 'lights', fuse: 'ПР-3', bus: 'K3', y: 248, label: 'Фары ФГ-140', sub: 'ближний / дальний' },
  { key: 'gauges', fuse: 'ПР-4', bus: 'K3', y: 330, label: 'Приборы щитка', sub: 'и лампа разряда' },
  { key: 'coil', fuse: 'ПР-5', bus: 'K3', y: 412, label: 'Зажигание', sub: 'катушка Б-115В с вариатором' },
  { key: 'start', fuse: 'ПР-6', bus: 'K3', y: 494, label: 'Стартер СТ-117', sub: 'тяговое реле' },
];

export const ElectroDiagramView: React.FC = () => {
  const [ign, setIgn] = useState(true);
  const [consumers, setConsumers] = useState<Record<CircuitDef['key'], boolean>>({
    horn: false,
    tail: true,
    lights: true,
    gauges: true,
    coil: true,
    start: false,
  });

  const isLive = (c: CircuitDef) => consumers[c.key] && (c.bus === 'AM' || ign);
  const toggleConsumer = (c: CircuitDef) => {
    setConsumers((prev) => ({ ...prev, [c.key]: !prev[c.key] }));
  };

  return (
    <div className="flex h-full min-h-0 flex-col p-2.5 sm:p-3">
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#2b2b2b] pb-2">
        <div>
          <span className="izh-kicker">Рис. 3 · Электросхема ИЖ-2125 (12 В, минус на корпус)</span>
          <h2 className="mt-0.5 font-serif text-base font-bold sm:text-lg">
            Замок ВК350, блок предохранителей ПР-1…ПР-6 и потребители
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-active={ign}
            onClick={() => setIgn((v) => !v)}
            className="izh-btn px-2.5 py-1 text-[10px]"
          >
            Замок ВК350: {ign ? 'ЗАМКНУТ (КЗ)' : 'РАЗОМКНУТ'}
          </button>
          {IZH_CIRCUITS.map((c) => (
            <button
              key={c.key}
              type="button"
              data-active={consumers[c.key]}
              onClick={() => toggleConsumer(c)}
              className="izh-btn px-2 py-1 text-[9.5px]"
            >
              {c.fuse}: {c.label.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      <div className="tech-paper flex min-h-0 flex-1 items-center justify-center overflow-x-auto p-2">
        <svg viewBox="0 0 1120 570" className="h-full max-h-full min-w-[700px] w-full">
          {/* Charge wire: Gen -> Ammeter -> Battery */}
          <polyline
            points="224,70 438,70 438,495 224,495"
            fill="none"
            stroke={ign ? '#c1272d' : '#2b2b2b'}
            strokeWidth={ign ? 2.6 : 1.8}
            strokeDasharray={ign ? '8 5' : undefined}
          />
          <circle cx="438" cy="495" r="14" fill="#fbf8f1" stroke="#2b2b2b" strokeWidth="2" />
          <text x="438" y="499" fontSize="12" fontFamily="monospace" fontWeight="bold" textAnchor="middle">
            А
          </text>

          {/* Battery -> Ignition Switch */}
          <polyline points="224,495 264,495 264,305 224,305" fill="none" stroke="#c1272d" strokeWidth="2.4" />

          {/* AM Bus (constant +12V) */}
          <polyline
            points="224,495 300,495 300,84"
            fill="none"
            stroke={consumers.horn || consumers.tail || ign ? '#c1272d' : '#2b2b2b'}
            strokeWidth="2.4"
          />
          <circle cx="300" cy="495" r="3.5" fill="#2b2b2b" />
          <circle cx="300" cy="166" r="3.5" fill="#2b2b2b" />
          <circle cx="300" cy="84" r="3.5" fill="#2b2b2b" />

          {/* K3 Bus (switched ignition +12V, branches up to PR-3 @ y=248 and down to PR-6 @ y=494) */}
          <polyline
            points="224,305 344,305"
            fill="none"
            stroke={ign ? '#c1272d' : '#6b6353'}
            strokeWidth={ign ? 2.6 : 1.8}
            strokeDasharray={ign ? '8 4' : undefined}
          />
          <polyline
            points="344,248 344,494"
            fill="none"
            stroke={ign ? '#c1272d' : '#6b6353'}
            strokeWidth={ign ? 2.6 : 1.8}
            strokeDasharray={ign ? '8 4' : undefined}
          />
          <circle cx="344" cy="305" r="3.5" fill="#2b2b2b" />
          <circle cx="344" cy="248" r="3.5" fill="#2b2b2b" />
          <circle cx="344" cy="330" r="3.5" fill="#2b2b2b" />
          <circle cx="344" cy="412" r="3.5" fill="#2b2b2b" />
          <circle cx="344" cy="494" r="3.5" fill="#2b2b2b" />

          {/* Generator G-250 */}
          <g>
            <rect
              x="48"
              y="40"
              width="176"
              height="62"
              fill={ign ? '#fee2e2' : '#fbf8f1'}
              stroke={ign ? '#c1272d' : '#2b2b2b'}
              strokeWidth="2"
            />
            <text x="58" y="68" fontSize="13" fontWeight="bold" fontFamily="monospace">
              ГЕНЕРАТОР Г-250
            </text>
            <text x="58" y="84" fontSize="9.5" fill="#6b6353" fontFamily="monospace">
              с реле РР-362
            </text>
          </g>

          {/* Ignition Switch VK350 (clickable) */}
          <g onClick={() => setIgn((v) => !v)} className="cursor-pointer">
            <rect
              x="48"
              y="274"
              width="176"
              height="62"
              fill={ign ? '#fee2e2' : '#fbf8f1'}
              stroke={ign ? '#c1272d' : '#2b2b2b'}
              strokeWidth="2"
            />
            <text x="58" y="298" fontSize="13" fontWeight="bold" fontFamily="monospace">
              ЗАМОК ВК350
            </text>
            <text x="58" y="315" fontSize="9.5" fill="#6b6353" fontFamily="monospace">
              {ign ? 'АМ → К3 · замкнуто' : 'АМ · К3 · разомкнуто'}
            </text>
            <circle cx="206" cy="316" r="6.5" fill={ign ? '#c1272d' : '#d8ceb7'} stroke="#2b2b2b" />
          </g>

          {/* Battery 6ST-55 */}
          <g>
            <rect x="48" y="462" width="176" height="64" fill="#fbf8f1" stroke="#2b2b2b" strokeWidth="2" />
            <text x="58" y="490" fontSize="13" fontWeight="bold" fontFamily="monospace">
              АКБ 6СТ-55
            </text>
            <text x="58" y="506" fontSize="9.5" fill="#6b6353" fontFamily="monospace">
              12 В · 55 А·ч
            </text>
          </g>

          <text x="260" y="64" fontSize="9.5" fontFamily="monospace" fill="#2b2b2b">
            шина АМ (+12В пост.)
          </text>
          <text x="348" y="236" fontSize="9.5" fontFamily="monospace" fill="#2b2b2b">
            шина К3 (зажигание)
          </text>

          {/* Fuses PR-1..PR-6 + Consumer loads */}
          {IZH_CIRCUITS.map((c) => {
            const active = isLive(c);
            const fx = c.bus === 'AM' ? 300 : 344;
            return (
              <g key={c.key} onClick={() => toggleConsumer(c)} className="cursor-pointer">
                <polyline
                  points={`${fx},${c.y} 540,${c.y}`}
                  fill="none"
                  stroke={active ? '#c1272d' : '#2b2b2b'}
                  strokeWidth={active ? 2.5 : 1.5}
                  strokeDasharray={active ? '6 4' : undefined}
                />
                <rect x="540" y={c.y - 13} width="54" height="26" fill="#fbf8f1" stroke="#2b2b2b" strokeWidth="1.6" />
                <text x="567" y={c.y + 4} fontSize="10" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                  {c.fuse}
                </text>
                <polyline
                  points={`594,${c.y} 720,${c.y}`}
                  fill="none"
                  stroke={active ? '#c1272d' : '#2b2b2b'}
                  strokeWidth={active ? 2.5 : 1.5}
                  strokeDasharray={active ? '6 4' : undefined}
                />
                <rect
                  x="720"
                  y={c.y - 31}
                  width="240"
                  height="62"
                  fill={active ? '#fee2e2' : '#fbf8f1'}
                  stroke={active ? '#c1272d' : '#2b2b2b'}
                  strokeWidth="2"
                />
                <text x="732" y={c.y - 2} fontSize="13" fontWeight="bold" fontFamily="monospace">
                  {c.label}
                </text>
                <text x="732" y={c.y + 15} fontSize="9.5" fill="#6b6353" fontFamily="monospace">
                  {c.sub}
                </text>
                <circle
                  cx="940"
                  cy={c.y}
                  r="7"
                  fill={active ? '#c1272d' : '#d8ceb7'}
                  stroke="#2b2b2b"
                  strokeWidth="1.5"
                />
              </g>
            );
          })}

          <text x="48" y="555" fontSize="10" fontFamily="monospace" fill="#6b6353">
            ⊕ Масса кузова — общий возврат всех цепей схемы ИЖ-2125. Нажимай на блоки для проверки цепей.
          </text>
        </svg>
      </div>
    </div>
  );
};
