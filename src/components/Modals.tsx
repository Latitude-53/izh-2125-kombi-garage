import React, { useState } from 'react';
import { TOUR_CHAPTERS } from '../sim/catalog';
import type { KeyScheme, PedalFeel } from '../sim/types';

interface TourModalProps {
  open: boolean;
  onClose: () => void;
  onNavigateTab: (tab: string) => void;
}

export const TourModal: React.FC<TourModalProps> = ({ open, onClose, onNavigateTab }) => {
  const [idx, setIdx] = useState(0);
  if (!open) return null;

  const ch = TOUR_CHAPTERS[idx];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-modal-title"
    >
      <div className="w-full max-w-xl border-2 border-[#2b2b2b] bg-[#f4efe6] shadow-2xl">
        <div className="flex items-center justify-between border-b-2 border-[#2b2b2b] bg-[#ede5d4] px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="izh-kicker izh-kicker-red">ГИД ПО ГАРАЖУ</span>
            <span className="font-mono text-[10px] font-bold text-[#6b6353]">
              ГЛАВА {idx + 1} ИЗ {TOUR_CHAPTERS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="izh-btn px-2 py-0.5 text-[11px]"
            aria-label="Закрыть экскурсию"
          >
            ✕
          </button>
        </div>

        <div className="p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="text-xl" aria-hidden="true">
              {ch.icon}
            </span>
            <h2 id="tour-modal-title" className="font-serif text-lg font-bold text-[#2b2b2b]">
              {ch.title}
            </h2>
          </div>

          <div className="space-y-2 text-[13px] leading-relaxed text-[#2b2b2b]">
            {ch.story.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>

          <div className="mt-3 border border-[#b45309]/40 bg-[#fbf4dd] p-2.5 font-mono text-[11px] text-[#7a5522]">
            <b>Совет механика:</b> {ch.tip}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#2b2b2b]/20 pt-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => setIdx((v) => Math.max(0, v - 1))}
                className="izh-btn px-2.5 py-1 text-[11px]"
              >
                ← Назад
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigateTab(ch.action.tab);
                  onClose();
                }}
                className="izh-btn border-[#c1272d] bg-[#c1272d] px-3 py-1 text-[11px] text-white"
              >
                {ch.action.label}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {idx < TOUR_CHAPTERS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setIdx((v) => Math.min(TOUR_CHAPTERS.length - 1, v + 1))}
                  className="izh-btn px-3 py-1 text-[11px]"
                >
                  Далее →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="izh-btn border-[#266b38] bg-[#266b38] px-3 py-1 text-[11px] text-white"
                >
                  В гараж!
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface ControlsModalProps {
  open: boolean;
  onClose: () => void;
  keyScheme: KeyScheme;
  onKeySchemeChange: (s: KeyScheme) => void;
  autoClutch: boolean;
  onAutoClutchChange: (v: boolean) => void;
  pedalFeel: PedalFeel;
  onPedalFeelChange: (f: PedalFeel) => void;
}

export const ControlsModal: React.FC<ControlsModalProps> = ({
  open,
  onClose,
  keyScheme,
  onKeySchemeChange,
  autoClutch,
  onAutoClutchChange,
  pedalFeel,
  onPedalFeelChange,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="controls-modal-title"
    >
      <div className="w-full max-w-lg border-2 border-[#2b2b2b] bg-[#f4efe6] shadow-2xl">
        <div className="flex items-center justify-between border-b-2 border-[#2b2b2b] bg-[#ede5d4] px-3 py-2">
          <span id="controls-modal-title" className="font-mono text-[11px] font-bold uppercase tracking-wider">
            Управление и раскладка клавиш
          </span>
          <button
            type="button"
            onClick={onClose}
            className="izh-btn px-2 py-0.5 text-[11px]"
            aria-label="Закрыть настройки управления"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3 p-4 text-[12px]">
          <div>
            <div className="mb-1.5 font-mono text-[10px] font-bold uppercase text-[#6b6353]">
              Раскладка педалей и КПП
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-active={keyScheme === 'wasd'}
                onClick={() => onKeySchemeChange('wasd')}
                className="izh-btn px-2.5 py-2 text-[11px]"
              >
                WASD + E/Q (геймерская)
              </button>
              <button
                type="button"
                data-active={keyScheme === 'arrows'}
                onClick={() => onKeySchemeChange('arrows')}
                className="izh-btn px-2.5 py-2 text-[11px]"
              >
                Стрелки ↑/↓ + E/Q
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">Сцепление</div>
              <button
                type="button"
                data-active={autoClutch}
                onClick={() => onAutoClutchChange(!autoClutch)}
                className="izh-btn w-full px-2.5 py-1.5 text-[11px]"
              >
                Автосцепа: {autoClutch ? 'ВКЛ' : 'ВЫКЛ (Пробел)'}
              </button>
            </div>
            <div>
              <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[#6b6353]">Отклик педалей</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['gentle', 'Плавный'],
                    ['balanced', 'Штат'],
                    ['sport', 'Острый'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-active={pedalFeel === id}
                    onClick={() => onPedalFeelChange(id)}
                    className="izh-btn py-1.5 text-[10px]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="border border-[#2b2b2b] bg-[#fbf8f1] p-2.5 font-mono text-[11px]">
            <div className="mb-1.5 font-bold text-[#c1272d]">ГОРЯЧИЕ КЛАВИШИ ГАРАЖА</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10.5px]">
              <span><b>{keyScheme === 'wasd' ? 'W / S' : '↑ / ↓'}</b> — Газ / Тормоз</span>
              <span><b>Пробел</b> — Сцепление</span>
              <span><b>E / Q</b> — Вверх / Вниз КПП</span>
              <span><b>1–5, R, N</b> — Передачи</span>
              <span><b>K / Enter</b> — Ключ / Стартер</span>
              <span><b>C</b> — Замер 0–100 км/ч</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
