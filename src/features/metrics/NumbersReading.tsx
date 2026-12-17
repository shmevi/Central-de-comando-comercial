import type { PersonMetric } from '@/domain/types';
import { addMonths, totals } from '@/lib/metrics';
import { insights, insights3m, lastLaunched, lastMonths, periodAverage, teamMonth } from '@/lib/numbers';
import { MONTHS } from '@/lib/time';
import { ToneIcon } from './PersonNumbers';

const mShort = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3).toLowerCase();

/**
 * Leitura compacta (mês + últimos 3 meses) para a ficha lateral da pessoa.
 * `mine` = lançamentos da pessoa; `all` = lançamentos de todos (o time é a mesma instituição do último lançamento dela).
 */
export function NumbersReading({ mine, all, month, win = 6 }: { mine: PersonMetric[]; all: PersonMetric[]; month: string; win?: number }) {
  const shown = lastLaunched(mine, month);
  if (!shown) return null;
  const inst = mine.find((e) => e.month === shown)?.institution_id ?? null;
  const own = mine.filter((e) => e.institution_id === inst);
  const team = all.filter((e) => e.institution_id === inst);
  const cur = totals(own, shown);
  if (!cur) return null;
  const months = lastMonths(shown, win);
  const avg = periodAverage(own, months);
  const tm = teamMonth(team, shown);
  const best = cur.revenue != null && months.every((m) => (totals(own, m)?.revenue ?? -1) <= cur.revenue!);
  const month1 = insights({ cur, avg, team: tm && tm.people > 1 ? tm : null, n: win, best });
  const month3 = insights3m({ mine: own, entries: team, end: shown });
  if (!month1.length && !month3.length) return null;
  const q0 = addMonths(shown, -2);
  const List = ({ items }: { items: typeof month1 }) => (
    <ul className="space-y-2">{items.map((r) => <li key={r.text} className="flex items-start gap-2.5 text-sm"><ToneIcon tone={r.tone} /><span>{r.text}</span></li>)}</ul>
  );
  return (
    <section aria-label="Leitura dos números" className="mt-6 space-y-4">
      <h3 className="eyebrow">Leitura dos números</h3>
      {month1.length > 0 && (
        <div>
          <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Mês · {MONTHS[Number(shown.slice(5, 7)) - 1].toLowerCase()}</h4>
          <List items={month1} />
        </div>
      )}
      {month3.length > 0 && (
        <div>
          <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Últimos 3 meses · {mShort(q0)} a {mShort(shown)}</h4>
          <List items={month3} />
        </div>
      )}
    </section>
  );
}
