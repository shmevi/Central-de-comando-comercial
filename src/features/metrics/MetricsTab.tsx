import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { actions, useCollection } from '@/data/store';
import { useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { Button } from '@/components/ui/button';
import { Card, EmptyState, ErrorState, Loading, Segmented } from '@/components/ui/misc';
import { SelectField } from '@/components/ui/form';
import { useConfirm } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import type { PersonMetric } from '@/domain/types';
import { addMonths, fmtMonth, monthKey } from '@/lib/metrics';
import { todayISO } from '@/lib/time';
import { monthLong } from './bits';
import { MetricDialog } from './MetricDialog';
import { PersonNumbers, type Win } from './PersonNumbers';
import { TeamNumbers, type Span } from './TeamNumbers';

type View = 'pessoa' | 'time';

/**
 * Aba "Números" de Equipes. Duas visões sobre os mesmos lançamentos (pessoa × instituição × mês):
 * - "Por pessoa" (padrão): o resultado individual, com médias de 3, 6 e 12 meses e comparação com o time;
 * - "Time": resumo, pendências, gráficos e a tabela para lançar todo mundo.
 * A visão e a pessoa escolhida ficam na URL (?visao=time&pessoa=id).
 */
export function MetricsTab({ q }: { q: string }) {
  const people = useCollection('people');
  const metrics = useCollection('person_metrics');
  const { active, byId } = useInstitutions();
  const { scope, matches } = useScope();
  const { confirm, confirmNode } = useConfirm();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const cur = monthKey(todayISO());
  const [month, setMonth] = React.useState(cur);
  const [win, setWin] = React.useState<Win>(6);
  const instOptions = active.filter((i) => matches(i.id));
  const [inst, setInst] = React.useState('');
  const institution = instOptions.some((i) => i.id === inst) ? inst : (instOptions.find((i) => i.id === scope)?.id ?? instOptions[0]?.id ?? '');
  const [editing, setEditing] = React.useState<PersonMetric | null>(null);
  const [creating, setCreating] = React.useState<Partial<PersonMetric> | null>(null);
  const view: View = params.get('visao') === 'time' ? 'time' : 'pessoa';
  const who = params.get('pessoa');
  const rawSpan = Number(params.get('periodo'));
  const span: Span = rawSpan === 3 || rawSpan === 6 || rawSpan === 12 ? rawSpan : 1;
  const setParam = (k: string, v: string | null) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };
  const acronyms = React.useMemo(() => active.flatMap((i) => [i.code, i.name]).filter(Boolean) as string[], [active]);

  const entries = React.useMemo(() => metrics.items.filter((e) => e.institution_id === institution), [metrics.items, institution]);
  const list = people.items
    .filter((p) => p.institution_ids.includes(institution) || entries.some((x) => x.person_id === p.id && x.month === month))
    .filter((p) => !q || `${p.name} ${p.role}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(!a.active) - Number(!b.active) || a.name.localeCompare(b.name, 'pt-BR'));

  async function del(m: PersonMetric, name: string) {
    if (!(await confirm({ title: 'Excluir lançamento', message: `Excluir o lançamento de ${name} em ${fmtMonth(m.month)}? Os números desse mês voltam a ficar vazios.`, danger: true, confirmLabel: 'Excluir' }))) return;
    try { await actions.remove('person_metrics', m.id); toast('Lançamento excluído.'); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  const openPerson = (id: string) => { const n = new URLSearchParams(params); n.set('pessoa', id); n.delete('visao'); setParams(n, { replace: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  if (metrics.error) return <ErrorState message={metrics.error} onRetry={metrics.reload} />;
  if (metrics.loading || people.loading) return <Loading />;
  const color = byId[institution]?.color ?? null;
  return (
    <div className="space-y-4">
      <Segmented label="Visão" value={view} onChange={(v) => setParam('visao', v === 'time' ? 'time' : null)} options={[{ value: 'pessoa', label: 'Por pessoa' }, { value: 'time', label: 'Time' }]} />
      <Card className="grid gap-3 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-end">
        <div>
          <p className="label">Mês</p>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={18} /></Button>
            <span className="min-w-[160px] text-center text-sm font-semibold" aria-live="polite">{monthLong(month)}</span>
            <Button variant="ghost" size="icon" aria-label="Próximo mês" disabled={month >= cur} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={18} /></Button>
          </div>
        </div>
        <SelectField label="Instituição" value={institution} onChange={(e) => setInst(e.target.value)} options={instOptions.map((i) => ({ value: i.id, label: i.name }))} placeholder={instOptions.length ? undefined : 'Nenhuma instituição ativa'} />
        {view === 'time' && <Button variant="secondary" onClick={() => setCreating({ institution_id: institution, month })} disabled={!institution}><Plus size={16} />Lançar</Button>}
        {view === 'time' && (
          <div className="min-w-0 sm:col-span-3">
            <p className="label">Período</p>
            <Segmented label="Período dos números" value={String(span) as `${Span}`} onChange={(v) => setParam('periodo', v === '1' ? null : v)}
              options={[{ value: '1', label: 'Mês' }, { value: '3', label: '3 meses' }, { value: '6', label: '6 meses' }, { value: '12', label: '12 meses' }]} />
          </div>
        )}
      </Card>
      {!institution ? <EmptyState title="Sem instituição" description="Ative uma instituição em Configurações para lançar números." />
        : list.length === 0 ? <EmptyState title="Nenhuma pessoa nesta instituição" description="Vincule pessoas à instituição na aba Pessoas." />
        : <div key={view} className="fx-pane">{view === 'pessoa'
          ? <PersonNumbers people={list} entries={entries} institutionId={institution} color={color} month={month} who={who} onWho={(id) => setParam('pessoa', id)}
              win={win} onWin={setWin} onEdit={setEditing} onDelete={del} acronyms={acronyms} />
          : <TeamNumbers people={list} entries={entries} institutionId={institution} color={color} month={month} span={span} onWho={openPerson} onDelete={del} acronyms={acronyms} />}</div>}
      <MetricDialog open={!!creating || !!editing} entry={editing} defaults={creating ?? undefined} onOpenChange={(o) => { if (!o) { setCreating(null); setEditing(null); } }} />
      {confirmNode}
    </div>
  );
}
