import * as React from 'react';
import { CalendarDays, Check, Pencil, Phone, X } from 'lucide-react';
import { actions, useCollection } from '@/data/store';
import { useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { Button } from '@/components/ui/button';
import { Card, DemoBadge, EmptyState, ErrorState, Loading, Progress } from '@/components/ui/misc';
import { SelectField, TextField } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import type { PersonCall } from '@/domain/types';
import { callSummary, goalFor, parseCalls, STATUS_LABEL, workdays, type CallStatus } from '@/lib/calls';
import { fmtInt, monthKey } from '@/lib/metrics';
import { fmtDate, MONTHS, todayISO, WEEKDAYS_SHORT, weekdayOf } from '@/lib/time';
import { cn } from '@/lib/utils';

const STATUS_CLS: Record<CallStatus, string> = {
  batida: 'border-success/50 bg-success/10 text-success', no_ritmo: 'border-gold-300/50 bg-gold-300/10 text-gold',
  abaixo: 'border-orange/50 bg-orange/10 text-orange', nao_batida: 'border-danger/50 bg-danger/10 text-danger', sem_meta: 'border-border text-muted',
};
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
const isMissingTable = (e: string | null) => !!e && /person_calls|call_goals|não encontrada|does not exist|schema cache|not found|404/i.test(e);

/**
 * Aba "Ligações" de Equipes: registro DIÁRIO de quantas ligações cada vendedor fez, soma do mês e meta.
 * Só o número do dia é digitado; soma, média, ritmo e "bateu a meta" são calculados (lib/calls.ts).
 */
export function CallsTab({ q }: { q: string }) {
  const people = useCollection('people');
  const calls = useCollection('person_calls');
  const goals = useCollection('call_goals');
  const { active } = useInstitutions();
  const { scope, matches } = useScope();
  const toast = useToast();
  const today = todayISO();
  const curMonth = monthKey(today).slice(0, 7);
  const [month, setMonth] = React.useState(curMonth);
  const m01 = `${month}-01`;
  const instOptions = active.filter((i) => matches(i.id));
  const [inst, setInst] = React.useState('');
  const institution = instOptions.some((i) => i.id === inst) ? inst : (instOptions.find((i) => i.id === scope)?.id ?? instOptions[0]?.id ?? '');
  const [day, setDay] = React.useState(today);
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [errs, setErrs] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [goalEdit, setGoalEdit] = React.useState<{ person: string; value: string } | null>(null);
  const [openDays, setOpenDays] = React.useState<string | null>(null);
  const entryRef = React.useRef<HTMLDivElement>(null);

  const list = people.items
    .filter((p) => (p.active && p.institution_ids.includes(institution)) || calls.items.some((c) => c.person_id === p.id && c.institution_id === institution && c.date.startsWith(month)))
    .filter((p) => !q || `${p.name} ${p.role}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(!a.active) - Number(!b.active) || a.name.localeCompare(b.name, 'pt-BR'));
  const entryPeople = list.filter((p) => p.active && p.institution_ids.includes(institution));
  const recordOf = (personId: string, date: string) => calls.items.find((c) => c.person_id === personId && c.institution_id === institution && c.date === date);

  // O formulário do dia mostra o que já está registrado (trocar de dia ou instituição recarrega os valores).
  const loadDraft = React.useCallback(() => {
    setDraft(Object.fromEntries(entryPeople.map((p) => [p.id, recordOf(p.id, day) ? String(recordOf(p.id, day)!.calls) : ''])));
    setErrs({});
  }, [day, institution, calls.loaded, people.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { loadDraft(); }, [loadDraft]);

  const dirty = entryPeople.some((p) => (draft[p.id] ?? '').trim() !== (recordOf(p.id, day) ? String(recordOf(p.id, day)!.calls) : ''));
  const dayTotal = entryPeople.reduce((s, p) => { const v = parseCalls(draft[p.id] ?? ''); return s + (v != null && Number.isFinite(v) ? v : 0); }, 0);

  async function saveDay() {
    const e: Record<string, string> = {};
    const ops: (() => Promise<unknown>)[] = [];
    const creates: Omit<PersonCall, 'id' | 'created_at' | 'updated_at'>[] = [];
    for (const p of entryPeople) {
      const v = parseCalls(draft[p.id] ?? '');
      if (v != null && !Number.isFinite(v)) { e[p.id] = 'Use um número inteiro (ex.: 45).'; continue; }
      const ex = recordOf(p.id, day);
      if (v == null && ex) ops.push(() => actions.remove('person_calls', ex.id));
      else if (v != null && ex && ex.calls !== v) ops.push(() => actions.update('person_calls', ex.id, { calls: v }));
      else if (v != null && !ex) creates.push({ person_id: p.id, institution_id: institution, date: day, calls: v, notes: '' });
    }
    setErrs(e); if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await Promise.all([...ops.map((f) => f()), creates.length ? actions.createMany('person_calls', creates) : Promise.resolve()]);
      toast(`Ligações de ${fmtDate(day)} salvas.`);
    } catch (er) { toast((er as Error).message, 'erro'); } finally { setSaving(false); }
  }

  async function saveGoal(personId: string, value: string) {
    const v = parseCalls(value);
    if (v == null || !Number.isFinite(v) || v <= 0) { toast('Meta inválida: use um número inteiro maior que zero.', 'erro'); return; }
    const exact = goals.items.find((g) => g.person_id === personId && g.institution_id === institution && g.month === m01);
    try {
      if (exact) await actions.update('call_goals', exact.id, { goal: v });
      else await actions.create('call_goals', { person_id: personId, institution_id: institution, month: m01, goal: v });
      setGoalEdit(null); toast(`Meta de ${monthLabel(m01)} salva.`);
    } catch (er) { toast((er as Error).message, 'erro'); }
  }

  function pickDay(d: string) {
    setDay(d);
    entryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const err = calls.error || goals.error;
  if (isMissingTable(err)) return <EmptyState icon={<Phone />} title="Registro de ligações ainda não ativado" description="O banco de dados precisa da atualização das ligações (migration 0009). Ela é aplicada junto com a publicação desta versão." />;
  if (err) return <ErrorState message={err} onRetry={() => { calls.reload(); goals.reload(); }} />;
  if (calls.loading || goals.loading || people.loading) return <Loading />;

  const rows = list.map((p) => {
    const mine = calls.items.filter((c) => c.person_id === p.id && c.institution_id === institution);
    const g = goalFor(goals.items, p.id, institution, m01);
    return { p, mine, g, s: callSummary(mine, g?.goal ?? null, m01, today) };
  });
  const teamGoal = rows.reduce((n, r) => n + (r.g?.goal ?? 0), 0);
  const team = callSummary(rows.flatMap((r) => r.mine), teamGoal || null, m01, today);
  const wd = workdays(m01);

  return (
    <div className="space-y-4">
      <Card className="grid gap-3 p-3 sm:grid-cols-2">
        <SelectField label="Instituição" value={institution} onChange={(e) => setInst(e.target.value)} options={instOptions.map((i) => ({ value: i.id, label: i.name }))} placeholder={instOptions.length ? undefined : 'Nenhuma instituição ativa'} />
        <TextField label="Mês do resumo" type="month" max={curMonth} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </Card>

      {!institution ? <EmptyState title="Sem instituição" description="Ative uma instituição em Configurações para registrar ligações." /> : <>
        {/* Registro do dia */}
        <div ref={entryRef} className="scroll-mt-20">
          <Card className="p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold tracking-wide">Registrar ligações do dia</h2>
                <p className="text-xs text-muted">Digite quantas ligações cada vendedor fez. Deixe vazio quem não tem registro.</p>
              </div>
              <TextField className="w-44" label="Dia" type="date" max={today} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
            </div>
            {entryPeople.length === 0 ? <p className="mt-3 text-sm text-muted">Nenhum vendedor ativo nesta instituição. Vincule pessoas na aba Pessoas.</p> : (
              <form className="mt-3" onSubmit={(e) => { e.preventDefault(); void saveDay(); }}>
                <ul className="divide-y divide-border/60">
                  {entryPeople.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 py-2">
                      <label htmlFor={`lig-${p.id}`} className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{p.name} {p.is_demo && <DemoBadge />}</label>
                      <div className="w-24 shrink-0">
                        <input id={`lig-${p.id}`} className={cn('field text-right tabular-nums', errs[p.id] && 'border-danger')} inputMode="numeric" placeholder="—" aria-label={`Ligações de ${p.name} em ${fmtDate(day)}`}
                          value={draft[p.id] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value }))} aria-invalid={!!errs[p.id]} />
                      </div>
                    </li>
                  ))}
                </ul>
                {Object.values(errs)[0] && <p role="alert" className="mt-1 text-xs text-danger">{Object.values(errs)[0]}</p>}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-muted">Total do dia: <strong className="tabular-nums text-fg">{fmtInt(dayTotal)}</strong></span>
                  <div className="flex gap-2">
                    {dirty && <Button type="button" variant="ghost" onClick={loadDraft}>Desfazer</Button>}
                    <Button type="submit" disabled={!dirty || saving}>{saving ? 'Salvando…' : 'Salvar ligações'}</Button>
                  </div>
                </div>
              </form>
            )}
          </Card>
        </div>

        {/* Resumo do mês */}
        <Card className="p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-semibold tracking-wide">{monthLabel(m01)}</h2>
            <span className="text-xs text-muted">{team.closed ? `${team.workdays} dias úteis · mês fechado` : `dia útil ${team.elapsed} de ${team.workdays}`}</span>
          </div>
          {rows.length > 0 && (
            <div className="mt-3 rounded-xl border border-border/70 bg-surface-2/40 p-3" aria-label="Total da equipe">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="text-muted">Equipe</span>
                <span className="tabular-nums"><strong className="text-lg">{fmtInt(team.total)}</strong>{teamGoal ? <span className="text-muted"> de {fmtInt(teamGoal)}</span> : null}</span>
              </div>
              {team.pct != null && <Progress className="mt-2 h-1.5" value={Math.min(100, team.pct * 100)} label="Progresso da equipe" />}
            </div>
          )}
          {rows.length === 0 ? <p className="mt-3 text-sm text-muted">Nenhum vendedor nesta instituição.</p> : (
            <ul className="mt-3 space-y-2">
              {rows.map(({ p, mine, g, s }) => (
                <li key={p.id} className="rounded-xl border border-border/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-medium">{p.name}{!p.active && <span className="text-muted"> · inativa</span>}</span>
                    <span className={cn('chip', STATUS_CLS[s.status])}>{s.status === 'batida' && <Check size={12} aria-hidden />}{STATUS_LABEL[s.status]}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="tabular-nums"><strong className="text-xl">{fmtInt(s.total)}</strong>{s.goal != null && <span className="text-sm text-muted"> de {fmtInt(s.goal)} · {Math.round((s.pct ?? 0) * 100)}%</span>}</span>
                    {goalEdit?.person === p.id ? (
                      <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); void saveGoal(p.id, goalEdit.value); }}>
                        <label htmlFor={`meta-${p.id}`} className="sr-only">Meta de {p.name} em {monthLabel(m01)}</label>
                        <input id={`meta-${p.id}`} autoFocus className="field h-8 w-24 text-right tabular-nums" inputMode="numeric" value={goalEdit.value} onChange={(e) => setGoalEdit({ person: p.id, value: e.target.value })} />
                        <Button type="submit" size="icon" variant="secondary" className="h-8 w-8" aria-label="Salvar meta"><Check size={14} /></Button>
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Cancelar" onClick={() => setGoalEdit(null)}><X size={14} /></Button>
                      </form>
                    ) : (
                      <button type="button" className="inline-flex items-center gap-1 text-xs text-muted hover:text-gold" onClick={() => setGoalEdit({ person: p.id, value: g ? String(g.goal) : '' })} aria-label={`${g ? 'Alterar' : 'Definir'} meta de ${p.name}`}>
                        <Pencil size={12} aria-hidden />{g ? <>Meta {fmtInt(g.goal)}{g.inherited && ` (de ${g.from.slice(5, 7)}/${g.from.slice(0, 4)})`}</> : 'Definir meta'}
                      </button>
                    )}
                  </div>
                  {s.goal != null && <Progress className="mt-2 h-1.5" value={Math.min(100, (s.pct ?? 0) * 100)} label={`Progresso de ${p.name}`} />}
                  <p className="mt-2 text-xs text-muted">
                    {s.avgPerWorkday != null ? `Média ${fmtInt(Math.round(s.avgPerWorkday))} por dia útil` : 'Sem dias úteis passados'}
                    {s.status === 'batida' ? '' : s.closed ? (s.remaining ? ` · faltaram ${fmtInt(s.remaining)}` : '') : s.perDayNeeded != null ? ` · faltam ${fmtInt(s.remaining!)} (≈ ${fmtInt(s.perDayNeeded)} por dia útil)` : ''}
                    {` · ${s.daysWithRecord} ${s.daysWithRecord === 1 ? 'dia registrado' : 'dias registrados'}`}
                  </p>
                  <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs text-muted hover:text-fg" aria-expanded={openDays === p.id} onClick={() => setOpenDays(openDays === p.id ? null : p.id)}>
                    <CalendarDays size={12} aria-hidden />{openDays === p.id ? 'Esconder dias' : 'Ver dias'}
                  </button>
                  {openDays === p.id && (
                    <ul className="mt-2 grid grid-cols-5 gap-1 sm:grid-cols-8 lg:grid-cols-12" aria-label={`Ligações de ${p.name} por dia`}>
                      {wd.filter((d) => d <= today).map((d) => {
                        const r = mine.find((c) => c.date === d);
                        return (
                          <li key={d}>
                            <button type="button" onClick={() => pickDay(d)} title={`Editar ${fmtDate(d)}`}
                              className={cn('w-full rounded-lg border px-1 py-1 text-center text-[11px] leading-tight transition hover:border-gold-300/60', r ? 'border-border/70 bg-surface-2/60' : 'border-dashed border-border/60 text-muted', d === day && 'border-gold-300/70')}>
                              <span className="block text-muted">{WEEKDAYS_SHORT[weekdayOf(d)]} {d.slice(8)}</span>
                              <span className="block font-medium tabular-nums">{r ? fmtInt(r.calls) : '—'}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </>}
    </div>
  );
}

