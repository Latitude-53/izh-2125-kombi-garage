import {
  COOLING_OPTIONS,
  EXHAUST_OPTIONS,
  FUEL_LABELS,
  HEAD_OPTIONS,
  fuelFromRon,
} from './catalog';
import {
  buildComparisonAnalysis,
  formatInductionLabel,
  pickSmartComparisonTarget,
  type DerivedCompareAnalysis,
} from './compareAnalysis';
import { speedFromRpm } from './drivetrainMath';
import { checkCompatibility, createEngineModel } from './engineModel';

export type CompareExportDetail = 'short' | 'full';

export interface CompareExportContext {
  builds: DerivedCompareAnalysis[];
  baseline: DerivedCompareAnalysis;
  target: DerivedCompareAnalysis;
  detail: CompareExportDetail;
  ambientC: number;
  altitudeM: number;
  timestampIso?: string;
}

function padRight(str: string, width: number): string {
  if (str.length >= width) return str.slice(0, width);
  return str + ' '.repeat(width - str.length);
}

function padLeft(str: string, width: number): string {
  if (str.length >= width) return str.slice(0, width);
  return ' '.repeat(width - str.length) + str;
}

function fmtDeltaText(diff: number | null, decimals = 0, unit = ''): string {
  if (diff === null || !Number.isFinite(diff)) return '';
  const threshold = decimals === 0 ? 0.5 : 0.05;
  if (Math.abs(diff) < threshold) return '';
  const sign = diff > 0 ? '+' : '';
  const val = decimals === 0 ? String(Math.round(diff)) : diff.toFixed(decimals);
  return ` (${sign}${val}${unit ? ` ${unit}` : ''})`;
}

function interpWotValue(
  vsh: { rpm: number; torque: number; powerHp: number }[],
  whpCurve: { rpm: number; whp: number }[],
  rpm: number
): { torque: number; bhp: number; whp: number } | null {
  if (vsh.length === 0) return null;
  if (rpm < vsh[0].rpm - 50 || rpm > vsh[vsh.length - 1].rpm + 50) return null;
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < vsh.length; i += 1) {
    const d = Math.abs(vsh[i].rpm - rpm);
    if (d < bestDiff) {
      bestDiff = d;
      bestIdx = i;
    }
  }
  return {
    torque: vsh[bestIdx].torque,
    bhp: vsh[bestIdx].powerHp,
    whp: whpCurve[bestIdx]?.whp ?? vsh[bestIdx].powerHp * 0.86,
  };
}

export function buildCompareTextReport(ctx: CompareExportContext): string {
  const { builds, baseline, target, detail, ambientC, altitudeM } = ctx;
  const dateStr = (ctx.timestampIso ?? new Date().toISOString()).slice(0, 16).replace('T', ' ');
  const lines: string[] = [];

  lines.push('================================================================================');
  lines.push(
    `ЗА РУЛЁМ · ИЖ-2125 «КОМБИ» · ${detail === 'full' ? 'ПОЛНЫЙ ТЕХНИЧЕСКИЙ ОТЧЁТ СРАВНЕНИЯ' : 'СВОДКА СРАВНЕНИЯ СБОРОК'}`
  );
  lines.push(`Дата: ${dateStr} · Условия: ${ambientC > 0 ? `+${ambientC}` : ambientC}°C, ${altitudeM} м н.у.м. · Сборок: ${builds.length}`);
  lines.push(`Эталон для расчёта Δ: ${baseline.label}`);
  lines.push('================================================================================');
  lines.push('');

  // 1. Summary Table
  lines.push('1. СВОДНАЯ МАТРИЦА ПОКАЗАТЕЛЕЙ');
  lines.push('--------------------------------------------------------------------------------');
  const header =
    padRight('Сборка', 22) +
    padLeft('Объём', 7) +
    padLeft('СЖ', 6) +
    padLeft('BHP/WHP', 10) +
    padLeft('Момент', 8) +
    padLeft('0-60', 7) +
    padLeft('0-100', 7) +
    padLeft('@100', 7) +
    padLeft('Vmax', 6) +
    padLeft('90/гор', 11) +
    '  КПП / ГП';
  lines.push(header);
  lines.push('-'.repeat(110));

  for (const b of builds) {
    const isBase = b.id === baseline.id;
    const tag = isBase ? '* ' : '  ';
    const name = tag + b.label;
    const row =
      padRight(name, 22) +
      padLeft(`${b.dispCc}`, 7) +
      padLeft(b.compression.toFixed(2), 6) +
      padLeft(`${b.powerHp}/${b.peakWhp}`, 10) +
      padLeft(`${b.torqueNm}`, 8) +
      padLeft(b.t060 !== null ? `${b.t060.toFixed(1)}` : '—', 7) +
      padLeft(b.t0100 !== null ? `${b.t0100.toFixed(1)}` : '—', 7) +
      padLeft(`${b.cruiseRpm100}`, 7) +
      padLeft(`${b.maxSpeedKmh}`, 6) +
      padLeft(`${b.fuel.highway90L100.toFixed(1)}/${b.fuel.cityL100.toFixed(1)}`, 11) +
      `  ${b.gearbox.short} · ${b.fd.toFixed(2)} (${b.dropDiag.clearanceMm}мм)`;
    lines.push(row);

    if (!isBase) {
      const dStr =
        `    Δ к эталону: ` +
        `WHP${fmtDeltaText(b.peakWhp - baseline.peakWhp, 0, 'л.с.') || ' 0'} · ` +
        `Момент${fmtDeltaText(b.torqueNm - baseline.torqueNm, 0, 'Н·м') || ' 0'} · ` +
        `0-100${fmtDeltaText(b.t0100 !== null && baseline.t0100 !== null ? b.t0100 - baseline.t0100 : null, 1, 'с') || ' 0'} · ` +
        `@100${fmtDeltaText(b.cruiseRpm100 - baseline.cruiseRpm100, 0, 'об/м') || ' 0'} · ` +
        `Vmax${fmtDeltaText(b.maxSpeedKmh - baseline.maxSpeedKmh, 0, 'км/ч') || ' 0'}`;
      lines.push(dStr);
    }
  }
  lines.push('');

  // 2. Causal Factor Analysis
  const effectiveTarget =
    target.id !== baseline.id && !buildComparisonAnalysis(baseline, target).sameConfig
      ? target
      : pickSmartComparisonTarget(builds, baseline);
  const comparisons =
    detail === 'full' && builds.length >= 2
      ? builds.filter((b) => b.id !== baseline.id)
      : builds.length >= 2 && effectiveTarget.id !== baseline.id
        ? [effectiveTarget]
        : [];

  if (comparisons.length > 0) {
    lines.push('2. АНАЛИЗ ВЛИЯНИЯ ДОРАБОТОК (ЭТАЛОН → СБОРКА)');
    lines.push('--------------------------------------------------------------------------------');
    for (const cmpBuild of comparisons) {
      const rep = buildComparisonAnalysis(baseline, cmpBuild);
      lines.push(`[ ${rep.baselineLabel}  →  ${rep.targetLabel} ]`);
      for (const f of rep.factors) {
        lines.push(`  • ${f.category}: ${f.headline}`);
        lines.push(`    ${f.detail}`);
      }
      lines.push('');
    }
  }

  if (detail === 'short') {
    lines.push('Примечание: * — эталонная сборка. Полная выгрузка содержит спецификации узлов,');
    lines.push('передаточные раскладки и таблицу ВСХ по оборотам.');
    return lines.join('\n');
  }

  // 3. Detailed Technical Passports (FULL mode only)
  lines.push('3. ПОДРОБНЫЕ ТЕХНИЧЕСКИЕ ПАСПОРТА СБОРОК');
  lines.push('--------------------------------------------------------------------------------');
  for (const b of builds) {
    const model = createEngineModel(b.config.engine, { ambientC, altitudeM });
    const spec = model.spec();
    const headName = HEAD_OPTIONS.find((h) => h.id === b.config.engine.headId)?.name ?? b.config.engine.headId;
    const indLabel = formatInductionLabel(b.config.engine);
    const exhName = EXHAUST_OPTIONS.find((e) => e.id === b.config.engine.exhaust)?.short ?? b.config.engine.exhaust;
    const coolName = COOLING_OPTIONS.find((c) => c.id === (b.config.engine.coolingLevel ?? 0))?.short ?? 'Сток';
    const hwExtras: string[] = [];
    if (b.config.engine.tuning.lightPistons) hwExtras.push('кованые поршни');
    if (b.config.engine.tuning.lightFlywheel) hwExtras.push('лёгкий маховик');
    if ((b.config.engine.coolingLevel ?? 0) > 0) hwExtras.push(`охл. ${coolName}`);
    const hwSuffix = hwExtras.length > 0 ? `, [${hwExtras.join(', ')}]` : '';
    const issues = checkCompatibility(b.config.engine, spec, b.config.fuel, {
      exhaustLimitRpm: model.exhaustLimitRpm,
      gearboxId: b.gearbox.id,
      gearboxType: b.gearbox.type,
    });

    lines.push(`### ${b.label}${b.id === baseline.id ? ' [ЭТАЛОН]' : ''}`);
    lines.push(
      `  ДВС: Ø${b.config.engine.bore.toFixed(1)} × ${b.config.engine.stroke.toFixed(1)} мм (${b.dispCc} см³), ` +
        `R/S ${spec.rodRatio.toFixed(2)}, СЖ ${b.compression.toFixed(2)}:1 (недоход ${spec.deckClearMm.toFixed(1)} мм, фрезер. ${b.config.engine.headMillMm.toFixed(1)} мм)${hwSuffix}`
    );
    lines.push(
      `  ГБЦ и ГРМ: ${headName}; вал ${b.config.engine.camDuration}° / подъём ${b.config.engine.camLift.toFixed(1)} мм / фаза ${b.config.engine.camPhaseShift >= 0 ? '+' : ''}${b.config.engine.camPhaseShift}°`
    );
    lines.push(
      `  Питание и выпуск: ${indLabel}, выпуск ${exhName} Ø${b.config.engine.exhaustMm} мм, отсечка ${b.redline} об/мин`
    );
    const reqFuelLabel = FUEL_LABELS[fuelFromRon(spec.requiredRon)];
    lines.push(
      `  Отдача и нагрузка: ${b.powerHp} л.с. DIN @ ${b.powerRpm} / ${b.peakWhp} WHP на колёсах · ${b.torqueNm} Н·м @ ${b.torqueRpm} · ` +
        `Vp ${spec.pistonSpeedAtRedline.toFixed(1)} м/с · треб. ${reqFuelLabel} (залит ${b.fuelLabel})`
    );
    lines.push(
      `  Трансмиссия: ${b.gearbox.name} [${b.gears.map((g, i) => `${i + 1}-я ${g.toFixed(3)}`).join(', ')}], ГП ${b.fd.toFixed(2)}, шина R=${b.wheelRadius.toFixed(3)} м`
    );
    lines.push(
      `  Динамика и расход: 0–60: ${b.t060 ?? '—'} с · 0–100: ${b.t0100 ?? '—'} с · 0–140: ${b.accel.t0140 ?? '—'} с · ` +
        `Vmax: ${b.maxSpeedKmh} км/ч · @100: ${b.cruiseRpm100} об/м · трасса 90: ${b.fuel.highway90L100.toFixed(1)} л / город: ${b.fuel.cityL100.toFixed(1)} л`
    );
    lines.push(
      `  Шасси и тормоза: масса ${b.massKg} кг, Cx ${b.cd.toFixed(2)}, клиренс ${b.dropDiag.clearanceMm} мм (крестовина ${b.dropDiag.ujointDeg}°), ` +
        `ГТЦ ${b.brakeDiag.mc.diameterMm} мм (ход педали ${Math.round(b.brakeDiag.pedalTravelMm)} мм, ${b.brakeDiag.failed ? 'ПРОВАЛ ПЕДАЛИ' : 'норма'})`
    );
    if (issues.length > 0) {
      lines.push(`  Замечания совместимости:`);
      for (const iss of issues) {
        lines.push(`    [${iss.level.toUpperCase()}] ${iss.text}`);
      }
    } else {
      lines.push(`  Замечания совместимости: критических отклонений нет.`);
    }
    lines.push('');
  }

  // 4. Gear Speed Breakdown Table
  lines.push('4. РАСКЛАДКА СКОРОСТЕЙ ПО ПЕРЕДАЧАМ НА ОТСЕЧКЕ (КМ/Ч)');
  lines.push('--------------------------------------------------------------------------------');
  lines.push(
    padRight('Сборка', 22) +
      padLeft('1-я', 8) +
      padLeft('2-я', 8) +
      padLeft('3-я', 8) +
      padLeft('4-я', 8) +
      padLeft('5-я', 8) +
      padLeft('Высш.@100', 11)
  );
  for (const b of builds) {
    const speeds = [0, 1, 2, 3, 4].map((idx) =>
      b.gears[idx] != null
        ? `${Math.round(speedFromRpm(b.redline, b.gears[idx], b.fd, b.wheelRadius))}`
        : '—'
    );
    lines.push(
      padRight(b.label, 22) +
        speeds.map((s) => padLeft(s, 8)).join('') +
        padLeft(`${b.cruiseRpm100} об/м`, 11)
    );
  }
  lines.push('');

  // 5. RPM-by-RPM WOT Table
  lines.push('5. ТАБЛИЦА ВСХ ПО ОБОРОТАМ (МОМЕНТ Н·М / МАХОВИК Л.С. / КОЛЁСА WHP)');
  lines.push('--------------------------------------------------------------------------------');
  const maxRedline = Math.max(6000, ...builds.map((b) => b.redline));
  const rpms: number[] = [];
  for (let r = 1500; r <= maxRedline; r += 500) rpms.push(r);

  lines.push(
    padRight('об/мин', 8) +
      builds.map((b) => padLeft(b.label.split(' (')[0].slice(0, 16), 22)).join('')
  );
  for (const rpm of rpms) {
    const cols = builds.map((b) => {
      const pt = interpWotValue(b.vsh, b.whpCurve, rpm);
      if (!pt) return padLeft('—', 22);
      return padLeft(
        `${Math.round(pt.torque)} Н·м / ${Math.round(pt.bhp)} / ${Math.round(pt.whp)}`,
        22
      );
    });
    lines.push(padRight(`${rpm}`, 8) + cols.join(''));
  }

  return lines.join('\n');
}
