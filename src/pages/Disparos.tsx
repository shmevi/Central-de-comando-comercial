import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Coins, FileSpreadsheet, Pencil, Plus, Send, Trash2, Wallet } from 'lucide-react';
import { actions, useCollection } from '@/data/store';
import { useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { Card, CardHeader, EmptyState, ErrorState, Loading, PageHeader, Progress, Segmented, Stat } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { Checkbox, SelectField, TextArea, TextField } from '@/components/ui/form';
import { DateNav } from '@/components/ui/date-nav';
import { InstitutionBadge } from '@/components/domain/Institution';
import { useToast } from '@/components/ui/toast';
import type { Dispatch, DispatchChannel, DispatchPlan } from '@/domain/types';
import {
  CHANNEL_LABEL, CHANNEL_SHORT, WORKDAYS, budgetFor, costOf, costPerLeadFor, dailySeries, fmtUnit, monthOf, monthSummary, parseLeads, parseMoney, plansFor, type MonthSummary,
} from '@/lib/dispatch';
import { fmtBRL, fmtInt, fmtPct } from '@/lib/metrics';
import { addDays, fmtDate, fmtLongDate, isWeekend, MONTHS, recifeParts, shiftMonth, todayISO, weekdayOf, WEEKDAYS } from '@/lib/time';
import { download, toCSV } from '@/features/reports/build';
import { cn } from '@/lib/utils';
import { ChartsTab } from '@/features/dispatch/ChartsTab';
import { DayCalendar } from '@/features/dispatch/DayCalendar';
import { Confetti, CountUp, Ring, Sparkline } from '@/components/ui/fx';

/**
 * Disparos por BU (instituição):
 * - Dia: a rotina de disparos prevista para a data (seg–sex) + registro de quantos leads foram disparados.
 * - Rotina: o plano fixo de segunda a sexta, por BU.
 * - Orçamento: orçamento do mês e custo por lead da API por BU; gasto calculado (leads × custo), saldo e histórico.
 * - Gráficos: gasto acumulado × orçamento (com projeção), leads por dia, gasto por BU e últimos 6 meses.
 * Canal API = com custo por lead. Canal Evolution = sem custo. O gasto nunca é gravado: sai sempre dos registros.
 */

const TABS = [{ value: 'dia', label: 'Dia' }, { value: 'rotina', label: 'Rotina' }, { value: 'orcamento', label: 'Orçamento' }, { value: 'graficos', label: 'Gráficos' }] as const;
type Tab = (typeof TABS)[number]['value'];
const isTab = (v: string | null): v is Tab => TABS.some((t) => t.value === v);
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
const isMissingTable = (e: string | null) => !!e && /dispatch|não encontrada|does not exist|schema cache|not found|404/i.test(e);
const CHANNEL_OPTIONS = (['api', 'evolution'] as const).map((c) => ({ value: c, label: CHANNEL_LABEL[c] }));
const STATUS_CLS: Record<MonthSummary['status'], string> = {
  ok: 'border-success/50 bg-success/10 text-success', atencao: 'border-orange/50 bg-orange/10 text-orange',
  estourado: 'border-danger/50 bg-danger/10 text-danger', sem_orcamento: 'border-border text-muted',
};
const STATUS_LABEL: Record<MonthSummary['status'], string> = { ok: 'Dentro do orçamento', atencao: 'Acima de 80%', estourado: 'Orçamento estourado', sem_orcamento: 'Sem orçamento' };

function ChannelChip({ channel }: { channel: DispatchChannel }) {
  return <span className={cn('chip', channel === 'api' ? 'border-gold-300/50 text-gold' : 'border-success/50 text-success')}>{CHANNEL_SHORT[channel]}</span>;
}

function MissingTable() {
  return <ErrorState message="As tabelas de disparos ainda não existem no banco. Rode o arquivo supabase/migrations/0010_disparos_e_arquivos.sql inteiro no SQL Editor do Supabase (deve terminar com “Success”) e recarregue a página." />;
}

export default function Disparos() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('aba');
  const tab: Tab = isTab(raw) ? raw : 'dia';
  const setTab = (t: Tab) => { const n = new URLSearchParams(params); if (t === 'dia') n.delete('aba'); else n.set('aba', t); setParams(n, { replace: true }); };
  const plans = useCollection('dispatch_plans');
  const dispatches = useCollection('dispatches');
  const budgets = useCollection('dispatch_budgets');
  const { active } = useInstitutions();
  const { matches } = useScope();
  const today = todayISO();
  const scoped = active.filter((i) => matches(i.id)).map((i) => i.id);
  const month = monthSummary(dispatches.items, budgets.items, scoped, monthOf(today));
  const err = plans.error ?? dispatches.error ?? budgets.error;
  const loading = !plans.loaded || !dispatches.loaded || !budgets.loaded;

  return (
    <div>
      <PageHeader title="Disparos" eyebrow="Dia a dia"
        subtitle={`${monthLabel(monthOf(today))} · gasto ${fmtBRL(month.spent)}${month.budget != null ? ` de ${fmtBRL(month.budget)}` : ' (sem orçamento definido)'}`}
        actions={<Segmented label="Seção" value={tab} onChange={setTab} options={TABS.map((t) => ({ value: t.value, label: t.label }))} />} />
      {err ? (isMissingTable(err) ? <MissingTable /> : <ErrorState message={err} onRetry={() => { plans.reload(); dispatches.reload(); budgets.reload(); }} />)
        : loading ? <Loading />
        : scoped.length === 0 ? <EmptyState title="Nenhuma BU no filtro" description="Escolha uma instituição no topo (ou “Todas”) para ver os disparos." />
        : <div key={tab} className="fx-pane">{tab === 'dia' ? <DayTab scoped={scoped} />
          : tab === 'rotina' ? <RoutineTab scoped={scoped} />
          : tab === 'graficos' ? <ChartsTab scoped={scoped} />
          : <BudgetTab scoped={scoped} />}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Dia */

function DayTab({ scoped }: { scoped: string[] }) {
  const plans = useCollection('dispatch_plans');
  const dispatches = useCollection('dispatches');
  const budgets = useCollection('dispatch_budgets');
  const toast = useToast();
  const now = recifeParts();
  const today = now.date;
  const [date, setDate] = React.useState(today);
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [editing, setEditing] = React.useState<Dispatch | 'new' | null>(null);
  const [flash, setFlash] = React.useState<string | null>(null);
  const [burst, setBurst] = React.useState(0);
  const scopedPlans = React.useMemo(() => plans.items.filter((p) => scoped.includes(p.institution_id)), [plans.items, scoped]);
  const scopedDispatches = React.useMemo(() => dispatches.items.filter((d) => scoped.includes(d.institution_id)), [dispatches.items, scoped]);
  const dayPlans = plansFor(scopedPlans, date);
  const dayDispatches = scopedDispatches.filter((d) => d.date === date);
  const extra = dayDispatches.filter((d) => !d.plan_id || !dayPlans.some((p) => p.id === d.plan_id));
  const doneOf = (p: DispatchPlan) => dayDispatches.find((d) => d.plan_id === p.id);
  const leadsApi = dayDispatches.filter((d) => d.channel === 'api').reduce((s, d) => s + d.leads, 0);
  const leadsEvo = dayDispatches.filter((d) => d.channel === 'evolution').reduce((s, d) => s + d.leads, 0);
  const spentDay = dayDispatches.reduce((s, d) => s + costOf(d), 0);
  const month = monthSummary(dispatches.items, budgets.items, scoped, monthOf(date));
  const curve = dailySeries(dispatches.items, scoped, monthOf(date), today).map((p) => p.cumulative);
  const pending = dayPlans.filter((p) => !doneOf(p)).length;
  // "Agora": hoje, o primeiro disparo pendente cujo horário já chegou.
  const nowId = date === today ? dayPlans.find((p) => !doneOf(p) && p.time && p.time <= now.time)?.id : undefined;
  const weekdayName = WEEKDAYS[weekdayOf(date)];

  async function register(p: DispatchPlan) {
    const leads = parseLeads(draft[p.id] ?? '');
    if (leads == null || Number.isNaN(leads)) return toast('Informe quantos leads foram disparados (número inteiro).', 'erro');
    let unit = 0;
    if (p.channel === 'api') {
      const c = costPerLeadFor(budgets.items, p.institution_id, monthOf(date));
      if (c == null) return toast('Defina o custo por lead da API desta BU na aba Orçamento antes de registrar.', 'erro');
      unit = c;
    }
    try {
      const last = pending === 1;
      await actions.create('dispatches', { institution_id: p.institution_id, plan_id: p.id, date, channel: p.channel, title: p.title, leads, unit_cost: unit, notes: '' });
      setDraft((d) => ({ ...d, [p.id]: '' }));
      setFlash(p.id); window.setTimeout(() => setFlash((f) => (f === p.id ? null : f)), 1200);
      if (last) setBurst((b) => b + 1);
      toast(p.channel === 'api' ? `Registrado: ${fmtInt(leads)} leads · ${fmtBRL(leads * unit)}.` : `Registrado: ${fmtInt(leads)} leads pela Evolution (sem custo).`);
    } catch (e) { toast((e as Error).message, 'erro'); }
  }

  return (
    <div className="space-y-5">
      <DateNav date={date} today={today} onChange={setDate} onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))}>
        <span className="text-xs text-muted">{fmtLongDate(date)}</span>
        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setEditing('new')}><Plus size={14} />Disparo avulso</Button>
      </DateNav>

      <section aria-label="Resumo do dia" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat className="fx-rise" style={{ ['--i' as string]: 0 }} label="Leads pela API" value={<CountUp value={leadsApi} format={fmtInt} />} icon={<Send size={16} />} tone={leadsApi ? 'gold' : 'neutral'} hint={date === today ? 'Hoje' : fmtDate(date)} />
        <Stat className="fx-rise" style={{ ['--i' as string]: 1 }} label="Leads pela Evolution" value={<CountUp value={leadsEvo} format={fmtInt} />} icon={<Send size={16} />} tone={leadsEvo ? 'success' : 'neutral'} hint="Sem custo" />
        <Stat className="fx-rise" style={{ ['--i' as string]: 2 }} label="Gasto do dia" value={<CountUp value={spentDay} format={fmtBRL} />} icon={<Coins size={16} />} hint="Só a API tem custo" />
        <Stat className="fx-rise" style={{ ['--i' as string]: 3 }} label="Gasto do mês" value={<CountUp value={month.spent} format={fmtBRL} />} icon={<Wallet size={16} />} tone={month.status === 'estourado' ? 'danger' : month.status === 'atencao' ? 'orange' : 'neutral'}
          hint={month.budget != null ? `de ${fmtBRL(month.budget)} · ${fmtPct(month.used)}` : 'Orçamento não definido'}>
          {month.used != null && <Progress budget over={month.status === 'estourado'} className="mt-2 h-1.5" value={Number.isFinite(month.used) ? month.used * 100 : 100} label="Orçamento do mês usado" />}
          <Sparkline values={curve} className="mt-2 h-6 w-full" label="Gasto acumulado no mês" />
        </Stat>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <div className="fx-rise" style={{ ['--i' as string]: 4 }}>
          <DayCalendar plans={scopedPlans} dispatches={scopedDispatches} selected={date} today={today} onSelect={setDate} />
        </div>

        <div className="space-y-5">
          <Card className="fx-rise relative overflow-hidden" style={{ ['--i' as string]: 5 }}>
            <Confetti burst={burst} />
            <CardHeader title="Rotina do dia" icon={<Send size={16} />}
              subtitle={isWeekend(date) ? 'Fim de semana: a rotina vai de segunda a sexta' : `${fmtLongDate(date)}${dayPlans.length ? ` · ${dayPlans.length - pending} de ${dayPlans.length} registrados` : ''}`}
              action={dayPlans.length > 0 && !isWeekend(date) ? <Ring value={(dayPlans.length - pending) / dayPlans.length} label={`${dayPlans.length - pending} de ${dayPlans.length} registrados`}>{pending === 0 ? <Check size={14} className="text-success" /> : `${dayPlans.length - pending}/${dayPlans.length}`}</Ring> : undefined} />
            <div className="p-5 pt-3">
              {isWeekend(date) ? <p className="text-sm text-muted">Sem rotina no fim de semana. Use “Disparo avulso” se precisar registrar algo.</p>
                : dayPlans.length === 0 ? <p className="text-sm text-muted">Nenhum disparo na rotina de {weekdayName.toLowerCase()}. Monte a rotina na aba “Rotina”.</p> : (
                  <ul className="-mx-2 divide-y divide-border/50">
                    {dayPlans.map((p, i) => {
                      const done = doneOf(p);
                      const isNow = p.id === nowId;
                      return (
                        <li key={p.id} style={{ ['--i' as string]: i }}
                          className={cn('fx-rise grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2 gap-y-2 rounded-xl px-2 py-3 transition-colors', flash === p.id && 'fx-flash', isNow && 'bg-gold-300/[.06]')}>
                          <span className="pt-0.5 text-xs tabular-nums text-muted">{p.time ?? '—'}</span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-medium">{p.title}</span>
                              {isNow && <span className="chip border-gold-300/50 text-gold"><i className="fx-ping h-1.5 w-1.5 rounded-full bg-gold-300" aria-hidden />Agora</span>}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5"><ChannelChip channel={p.channel} /><InstitutionBadge id={p.institution_id} />{p.audience && <span className="min-w-0 truncate text-xs text-muted">{p.audience}</span>}</div>
                          </div>
                          <div className="col-start-2">
                            {done ? (
                              <div className="flex items-center gap-2 text-sm">
                                <span className={cn('grid h-5 w-5 place-items-center rounded-full bg-success/15 text-success', flash === p.id && 'fx-pop')} aria-hidden><Check size={12} strokeWidth={3} /></span>
                                <span className="tabular-nums"><strong>{fmtInt(done.leads)}</strong> leads{done.channel === 'api' && <> · {fmtBRL(costOf(done))}</>}</span>
                                <Button variant="ghost" size="icon" className="ml-auto h-8 w-8" aria-label={`Editar registro de ${p.title}`} onClick={() => setEditing(done)}><Pencil size={15} /></Button>
                              </div>
                            ) : (
                              <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); register(p); }}>
                                <label className="sr-only" htmlFor={`leads-${p.id}`}>Leads disparados em {p.title}</label>
                                <input id={`leads-${p.id}`} inputMode="numeric" className="field h-9 min-w-0 flex-1 sm:max-w-[160px]" placeholder="Quantos leads?" value={draft[p.id] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value }))} />
                                <Button type="submit" size="sm" className="h-9">Registrar</Button>
                              </form>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
            </div>
          </Card>

          {extra.length > 0 && (
            <Card className="fx-rise" style={{ ['--i' as string]: 6 }}>
              <CardHeader title="Disparos avulsos" subtitle="Fora da rotina deste dia" />
              <ul className="divide-y divide-border/60 px-5 pb-3">
                {extra.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"><span className="font-medium">{d.title || 'Disparo avulso'}</span><ChannelChip channel={d.channel} /><InstitutionBadge id={d.institution_id} /></div>
                    <span className="tabular-nums"><strong>{fmtInt(d.leads)}</strong> leads{d.channel === 'api' && <> · {fmtBRL(costOf(d))}</>}</span>
                    <Button variant="ghost" size="icon" aria-label={`Editar ${d.title || 'disparo avulso'}`} onClick={() => setEditing(d)}><Pencil size={15} /></Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <DispatchDialog open={!!editing} dispatch={editing === 'new' ? null : editing} date={date} scoped={scoped} onClose={() => setEditing(null)} />
    </div>
  );
}

function DispatchDialog({ open, dispatch, date, scoped, onClose }: { open: boolean; dispatch: Dispatch | null; date: string; scoped: string[]; onClose: () => void }) {
  const budgets = useCollection('dispatch_budgets');
  const { active } = useInstitutions();
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const options = active.filter((i) => scoped.includes(i.id) || i.id === dispatch?.institution_id).map((i) => ({ value: i.id, label: i.name }));
  const blank = () => ({ date, institution_id: options.length === 1 ? options[0].value : '', channel: 'api' as DispatchChannel, title: '', leads: '', unit: '', notes: '' });
  const [d, setD] = React.useState(blank);
  const [errs, setErrs] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    if (!open) return;
    setErrs({});
    setD(dispatch ? { date: dispatch.date, institution_id: dispatch.institution_id, channel: dispatch.channel, title: dispatch.title, leads: String(dispatch.leads), unit: dispatch.channel === 'api' ? String(dispatch.unit_cost).replace('.', ',') : '', notes: dispatch.notes } : blank());
  }, [open, dispatch?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  // custo por lead sugerido: o definido no orçamento da BU para o mês (só ao criar ou ao trocar BU/data/canal)
  const suggested = d.institution_id ? costPerLeadFor(budgets.items, d.institution_id, monthOf(d.date)) : null;
  React.useEffect(() => {
    if (!open || dispatch) return;
    setD((x) => ({ ...x, unit: x.channel === 'api' && suggested != null ? String(suggested).replace('.', ',') : x.channel === 'api' ? x.unit : '' }));
  }, [open, d.institution_id, d.date, d.channel, suggested]); // eslint-disable-line react-hooks/exhaustive-deps
  const leads = parseLeads(d.leads);
  const unit = d.channel === 'api' ? parseMoney(d.unit) : 0;
  const preview = leads != null && !Number.isNaN(leads) && unit != null && !Number.isNaN(unit) ? leads * unit : null;

  async function save() {
    const e: Record<string, string> = {};
    if (!d.institution_id) e.institution_id = 'Escolha a BU.';
    if (!d.date) e.date = 'Informe a data.';
    if (leads == null || Number.isNaN(leads)) e.leads = 'Número inteiro de leads.';
    if (d.channel === 'api' && (unit == null || Number.isNaN(unit))) e.unit = 'Informe o custo por lead (ex.: 0,35).';
    setErrs(e); if (Object.keys(e).length) return;
    const input = { institution_id: d.institution_id, date: d.date, channel: d.channel, title: d.title.trim(), leads: leads!, unit_cost: d.channel === 'api' ? unit! : 0, notes: d.notes.trim() };
    try {
      if (dispatch) await actions.update('dispatches', dispatch.id, input);
      else await actions.create('dispatches', { ...input, plan_id: null });
      toast(dispatch ? 'Disparo atualizado.' : 'Disparo registrado.'); onClose();
    } catch (er) { toast((er as Error).message, 'erro'); }
  }
  async function remove() {
    if (!dispatch || !(await confirm({ title: 'Excluir registro', message: 'O gasto deste disparo sai do total do mês. Excluir?', confirmLabel: 'Excluir', danger: true }))) return;
    try { await actions.remove('dispatches', dispatch.id); toast('Registro excluído.'); onClose(); } catch (er) { toast((er as Error).message, 'erro'); }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={dispatch ? 'Editar disparo' : 'Disparo avulso'}
        footer={<>
          {dispatch && <Button variant="danger" className="mr-auto" onClick={remove}><Trash2 size={15} />Excluir</Button>}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save}>Salvar</Button>
        </>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="BU" required value={d.institution_id} onChange={(e) => set('institution_id', e.target.value)} options={options} placeholder="Escolha" error={errs.institution_id} />
          <TextField label="Data" type="date" required value={d.date} onChange={(e) => set('date', e.target.value)} error={errs.date} />
          <SelectField label="Canal" value={d.channel} onChange={(e) => set('channel', e.target.value as DispatchChannel)} options={CHANNEL_OPTIONS} />
          <TextField label="Campanha / público" value={d.title} onChange={(e) => set('title', e.target.value)} maxLength={200} />
          <TextField label="Leads disparados" required inputMode="numeric" value={d.leads} onChange={(e) => set('leads', e.target.value)} error={errs.leads} />
          {d.channel === 'api'
            ? <TextField label="Custo por lead (R$)" required inputMode="decimal" value={d.unit} onChange={(e) => set('unit', e.target.value)} error={errs.unit}
                hint={suggested != null ? `Do orçamento: ${fmtUnit(suggested)}` : 'Sem custo definido no orçamento desta BU'} />
            : <p className="self-end pb-2 text-sm text-muted">Evolution: sem custo.</p>}
          <TextArea label="Observações" className="sm:col-span-2" rows={2} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
        </div>
        <p className="mt-4 text-sm">Gasto: <strong className="tabular-nums">{d.channel === 'evolution' ? fmtBRL(0) : preview == null ? '—' : fmtBRL(preview)}</strong></p>
      </Dialog>
      {confirmNode}
    </>
  );
}

/* ------------------------------------------------------------------ Rotina (seg–sex) */

function RoutineTab({ scoped }: { scoped: string[] }) {
  const plans = useCollection('dispatch_plans');
  const [editing, setEditing] = React.useState<{ plan: DispatchPlan | null; weekday: number } | null>(null);
  const list = plans.items.filter((p) => scoped.includes(p.institution_id));
  return (
    <div>
      <p className="mb-4 text-sm text-muted">O que cada BU dispara em cada dia útil. No dia, os itens aparecem na aba “Dia” para registrar os leads.</p>
      <div className="grid gap-4 md:grid-cols-5 [&>*]:min-w-0">
        {WORKDAYS.map((wd) => {
          const items = list.filter((p) => p.weekday === wd).sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
          return (
            <section key={wd} aria-label={WEEKDAYS[wd]} className="card flex flex-col p-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold tracking-wide">{WEEKDAYS[wd]}</h2>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Adicionar disparo na ${WEEKDAYS[wd].toLowerCase()}`} onClick={() => setEditing({ plan: null, weekday: wd })}><Plus size={15} /></Button>
              </div>
              {items.length === 0 ? <p className="text-xs text-muted">Nada planejado.</p> : (
                <ul className="space-y-2">
                  {items.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setEditing({ plan: p, weekday: wd })} className={cn('panel w-full px-3 py-2 text-left text-sm transition hover:border-gold-300/40', !p.active && 'opacity-50')}>
                        <div className="flex items-center justify-between gap-2"><span className="text-xs tabular-nums text-muted">{p.time ?? '—'}</span><ChannelChip channel={p.channel} /></div>
                        <div className="mt-1 break-words font-medium">{p.title}</div>
                        <div className="mt-1"><InstitutionBadge id={p.institution_id} /></div>
                        {!p.active && <div className="mt-1 text-xs text-muted">Pausado</div>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <PlanDialog open={!!editing} plan={editing?.plan ?? null} weekday={editing?.weekday ?? 1} scoped={scoped} onClose={() => setEditing(null)} />
    </div>
  );
}

function PlanDialog({ open, plan, weekday, scoped, onClose }: { open: boolean; plan: DispatchPlan | null; weekday: number; scoped: string[]; onClose: () => void }) {
  const { active } = useInstitutions();
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const options = active.filter((i) => scoped.includes(i.id) || i.id === plan?.institution_id).map((i) => ({ value: i.id, label: i.name }));
  const blank = () => ({ institution_id: options.length === 1 ? options[0].value : '', days: [weekday], time: '', channel: 'api' as DispatchChannel, title: '', audience: '', active: true, notes: '' });
  const [d, setD] = React.useState(blank);
  const [errs, setErrs] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    if (!open) return;
    setErrs({});
    setD(plan ? { institution_id: plan.institution_id, days: [plan.weekday], time: plan.time ?? '', channel: plan.channel, title: plan.title, audience: plan.audience, active: plan.active, notes: plan.notes } : blank());
  }, [open, plan?.id, weekday]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));

  async function save() {
    const e: Record<string, string> = {};
    if (!d.institution_id) e.institution_id = 'Escolha a BU.';
    if (!d.title.trim()) e.title = 'Dê um nome ao disparo (campanha ou público).';
    if (!d.days.length) e.days = 'Escolha ao menos um dia.';
    setErrs(e); if (Object.keys(e).length) return;
    const base = { institution_id: d.institution_id, time: d.time || null, channel: d.channel, title: d.title.trim(), audience: d.audience.trim(), active: d.active, notes: d.notes.trim() };
    try {
      if (plan) await actions.update('dispatch_plans', plan.id, { ...base, weekday: d.days[0] });
      else await actions.createMany('dispatch_plans', d.days.map((wd) => ({ ...base, weekday: wd })));
      toast(plan ? 'Rotina atualizada.' : d.days.length > 1 ? `Disparo adicionado em ${d.days.length} dias.` : 'Disparo adicionado à rotina.'); onClose();
    } catch (er) { toast((er as Error).message, 'erro'); }
  }
  async function remove() {
    if (!plan || !(await confirm({ title: 'Tirar da rotina', message: `“${plan.title}” sai da rotina de ${WEEKDAYS[plan.weekday].toLowerCase()}. Os disparos já registrados continuam no histórico.`, confirmLabel: 'Tirar da rotina', danger: true }))) return;
    try { await actions.remove('dispatch_plans', plan.id); toast('Removido da rotina.'); onClose(); } catch (er) { toast((er as Error).message, 'erro'); }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={plan ? 'Editar disparo da rotina' : 'Novo disparo na rotina'}
        footer={<>
          {plan && <Button variant="danger" className="mr-auto" onClick={remove}><Trash2 size={15} />Tirar da rotina</Button>}
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save}>Salvar</Button>
        </>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="BU" required value={d.institution_id} onChange={(e) => set('institution_id', e.target.value)} options={options} placeholder="Escolha" error={errs.institution_id} />
          <SelectField label="Canal" value={d.channel} onChange={(e) => set('channel', e.target.value as DispatchChannel)} options={CHANNEL_OPTIONS} />
          <TextField label="Campanha / disparo" required value={d.title} onChange={(e) => set('title', e.target.value)} maxLength={200} error={errs.title} placeholder="Ex.: Reengajamento de leads frios" />
          <TextField label="Horário" type="time" value={d.time} onChange={(e) => set('time', e.target.value)} />
          <TextField label="Público / lista" className="sm:col-span-2" value={d.audience} onChange={(e) => set('audience', e.target.value)} placeholder="Ex.: inscritos sem matrícula — últimos 30 dias" />
          <fieldset className="sm:col-span-2">
            <legend className="label">{plan ? 'Dia' : 'Dias da semana'}</legend>
            {plan ? (
              <select aria-label="Dia" className="field" value={d.days[0]} onChange={(e) => set('days', [Number(e.target.value)])}>
                {WORKDAYS.map((wd) => <option key={wd} value={wd}>{WEEKDAYS[wd]}</option>)}
              </select>
            ) : (
              <div className="flex flex-wrap gap-4">
                {WORKDAYS.map((wd) => <Checkbox key={wd} label={WEEKDAYS[wd]} checked={d.days.includes(wd)} onChange={(c) => set('days', c ? [...d.days, wd].sort() : d.days.filter((x) => x !== wd))} />)}
              </div>
            )}
            {errs.days && <p role="alert" className="mt-1 text-xs text-danger">{errs.days}</p>}
          </fieldset>
          <TextArea label="Observações" className="sm:col-span-2" rows={2} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
          {plan && <Checkbox label="Ativo (aparece na aba Dia)" checked={d.active} onChange={(v) => set('active', v)} />}
        </div>
      </Dialog>
      {confirmNode}
    </>
  );
}

/* ------------------------------------------------------------------ Orçamento */

function BudgetTab({ scoped }: { scoped: string[] }) {
  const dispatches = useCollection('dispatches');
  const budgets = useCollection('dispatch_budgets');
  const { byId } = useInstitutions();
  const toast = useToast();
  const today = todayISO();
  const [month, setMonth] = React.useState(monthOf(today));
  const [editing, setEditing] = React.useState<Dispatch | null>(null);
  const total = monthSummary(dispatches.items, budgets.items, scoped, month);
  const rows = dispatches.items.filter((d) => scoped.includes(d.institution_id) && monthOf(d.date) === month)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));

  function exportCSV() {
    const lines = rows.map((d) => ({ section: fmtDate(d.date), item: `${byId[d.institution_id]?.name ?? '—'} · ${d.title || 'Disparo'} · ${CHANNEL_SHORT[d.channel]}`, value: fmtBRL(costOf(d)), detail: `${fmtInt(d.leads)} leads × ${fmtUnit(d.channel === 'api' ? d.unit_cost : 0)}` }));
    download(`disparos-${month.slice(0, 7)}.csv`, toCSV(lines, `Disparos — ${monthLabel(month)}`), 'text/csv;charset=utf-8');
    toast('CSV exportado.');
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Mês anterior" onClick={() => setMonth(monthOf(shiftMonth(month, -1)))}><ChevronLeft size={18} /></Button>
        <span className="min-w-[150px] text-center text-sm font-medium">{monthLabel(month).replace(/^./, (c) => c.toUpperCase())}</span>
        <Button variant="ghost" size="icon" aria-label="Próximo mês" onClick={() => setMonth(monthOf(shiftMonth(month, 1)))}><ChevronRight size={18} /></Button>
        <Button variant="secondary" size="sm" className="ml-auto" disabled={!rows.length} onClick={exportCSV}><FileSpreadsheet size={14} />CSV do mês</Button>
      </div>

      {scoped.length > 1 && (
        <section aria-label="Total do mês" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat className="fx-rise" label="Gasto (todas as BUs do filtro)" value={<CountUp value={total.spent} format={fmtBRL} />} icon={<Coins size={16} />} />
          <Stat className="fx-rise" style={{ ['--i' as string]: 1 }} label="Orçamento" value={total.budget == null ? <span className="text-base font-medium italic text-orange">Não definido</span> : <CountUp value={total.budget} format={fmtBRL} />} icon={<Wallet size={16} />} />
          <Stat className="fx-rise" style={{ ['--i' as string]: 2 }} label="Saldo" value={total.remaining == null ? '—' : <CountUp value={total.remaining} format={fmtBRL} />} tone={total.remaining != null && total.remaining < 0 ? 'danger' : 'neutral'} icon={<Wallet size={16} />} />
          <Stat className="fx-rise" style={{ ['--i' as string]: 3 }} label="Leads API · Evolution" value={<span className="text-2xl">{fmtInt(total.leadsApi)} · {fmtInt(total.leadsEvolution)}</span>} icon={<Send size={16} />} />
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        {scoped.map((id, i) => <div key={id} className="fx-rise" style={{ ['--i' as string]: i + 2 }}><BudgetCard institutionId={id} month={month} /></div>)}
      </div>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader title="Disparos do mês" subtitle={rows.length ? `${rows.length} registro(s)` : undefined} />
        {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">Nenhum disparo registrado neste mês.</p> : (
          <div className="scrollbar-thin relative overflow-x-auto px-5 pb-4">
            <table className="w-full min-w-[640px] text-sm">
              <caption className="sr-only">Disparos de {monthLabel(month)}</caption>
              <thead><tr className="text-left text-xs text-muted"><th className="py-2 font-normal">Data</th><th className="font-normal">BU</th><th className="font-normal">Disparo</th><th className="font-normal">Canal</th><th className="text-right font-normal">Leads</th><th className="text-right font-normal">Custo/lead</th><th className="text-right font-normal">Gasto</th><th><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-t border-border/60">
                    <td className="py-2 tabular-nums">{fmtDate(d.date)}</td>
                    <td><InstitutionBadge id={d.institution_id} /></td>
                    <td className="max-w-[220px] truncate">{d.title || '—'}</td>
                    <td><ChannelChip channel={d.channel} /></td>
                    <td className="text-right tabular-nums">{fmtInt(d.leads)}</td>
                    <td className="text-right tabular-nums">{d.channel === 'api' ? fmtUnit(d.unit_cost) : '—'}</td>
                    <td className="text-right font-medium tabular-nums">{fmtBRL(costOf(d))}</td>
                    <td className="text-right"><Button variant="ghost" size="icon" aria-label={`Editar disparo de ${fmtDate(d.date)}`} onClick={() => setEditing(d)}><Pencil size={14} /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <DispatchDialog open={!!editing} dispatch={editing} date={editing?.date ?? today} scoped={scoped} onClose={() => setEditing(null)} />
    </div>
  );
}

function BudgetCard({ institutionId, month }: { institutionId: string; month: string }) {
  const dispatches = useCollection('dispatches');
  const budgets = useCollection('dispatch_budgets');
  const { byId } = useInstitutions();
  const toast = useToast();
  const row = budgetFor(budgets.items, institutionId, month);
  const s = monthSummary(dispatches.items, budgets.items, [institutionId], month);
  const inheritedCost = row?.api_cost_per_lead == null && s.costPerLead != null;
  const [budget, setBudget] = React.useState('');
  const [cost, setCost] = React.useState('');
  const [errs, setErrs] = React.useState<{ budget?: string; cost?: string }>({});
  React.useEffect(() => {
    setBudget(row?.budget != null ? String(row.budget).replace('.', ',') : '');
    setCost(row?.api_cost_per_lead != null ? String(row.api_cost_per_lead).replace('.', ',') : '');
    setErrs({});
  }, [row?.id, row?.budget, row?.api_cost_per_lead, month]);
  const name = byId[institutionId]?.name ?? 'BU';

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const b = parseMoney(budget, 2), c = parseMoney(cost);
    const er: typeof errs = {};
    if (b != null && Number.isNaN(b)) er.budget = 'Valor inválido (ex.: 1.500,00).';
    if (c != null && Number.isNaN(c)) er.cost = 'Valor inválido (ex.: 0,35).';
    setErrs(er); if (Object.keys(er).length) return;
    try {
      if (row) {
        if (b == null && c == null) await actions.remove('dispatch_budgets', row.id);
        else await actions.update('dispatch_budgets', row.id, { budget: b, api_cost_per_lead: c });
      } else if (b != null || c != null) await actions.create('dispatch_budgets', { institution_id: institutionId, month, budget: b, api_cost_per_lead: c });
      toast(`Orçamento de ${name} salvo.`);
    } catch (er2) { toast((er2 as Error).message, 'erro'); }
  }

  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold tracking-wide">{name}</h2>
        <span className={cn('chip', STATUS_CLS[s.status])}>{s.status === 'estourado' && <AlertTriangle size={11} aria-hidden />}{STATUS_LABEL[s.status]}</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted">Gasto</dt><dd className="text-right font-semibold tabular-nums">{fmtBRL(s.spent)}</dd>
        <dt className="text-muted">Saldo</dt><dd className={cn('text-right tabular-nums', s.remaining != null && s.remaining < 0 && 'text-danger')}>{s.remaining == null ? '—' : fmtBRL(s.remaining)}</dd>
        <dt className="text-muted">Leads API</dt><dd className="text-right tabular-nums">{fmtInt(s.leadsApi)}</dd>
        <dt className="text-muted">Leads Evolution</dt><dd className="text-right tabular-nums">{fmtInt(s.leadsEvolution)}</dd>
        <dt className="text-muted">Ainda cabem (API)</dt><dd className="text-right tabular-nums">{s.leadsLeft == null ? '—' : `${fmtInt(s.leadsLeft)} leads`}</dd>
      </dl>
      {s.used != null && <Progress budget over={s.status === 'estourado'} className="mt-3" value={Math.min(100, Number.isFinite(s.used) ? Math.round(s.used * 100) : 100)} label={`Orçamento usado de ${name}`} />}
      {s.used != null && <p className="mt-1 text-right text-xs tabular-nums text-muted">{Number.isFinite(s.used) ? fmtPct(s.used) : '—'} usado</p>}
      <form onSubmit={save} className="mt-4 grid grid-cols-2 gap-3 border-t border-border/60 pt-4">
        <TextField label="Orçamento do mês (R$)" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} error={errs.budget} placeholder="Ex.: 2.000,00" aria-label={`Orçamento do mês de ${name}`} />
        <TextField label="Custo por lead API (R$)" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} error={errs.cost}
          placeholder={inheritedCost ? String(s.costPerLead).replace('.', ',') : 'Ex.: 0,35'} hint={inheritedCost ? `Usando ${fmtUnit(s.costPerLead)} do mês anterior` : undefined} aria-label={`Custo por lead API de ${name}`} />
        <Button type="submit" variant="secondary" size="sm" className="col-span-2">Salvar orçamento</Button>
      </form>
    </Card>
  );
}
