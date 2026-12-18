import { feedbackItems } from '@/features/people/feedbackText';
import { byDay, byPerson, feedbackSummary, inPeriod, statusCounts, STATUS_LABEL, type PeriodFilter, type StatusFilter } from '@/features/people/feedbackGroups';
import * as React from 'react';
import { ChevronDown, Lock, MessageSquarePlus, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { actions, useCollection } from '@/data/store';
import { useScope } from '@/app/scope';
import { useSettings } from '@/app/hooks';
import { PageHeader, Segmented, Loading, ErrorState, EmptyState, Card, DemoBadge, Progress } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useDraft } from '@/components/ui/use-draft';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { Checkbox, SelectField, TextArea, TextField } from '@/components/ui/form';
import { InstitutionBadge, InstitutionMulti, InstitutionSelect } from '@/components/domain/Institution';
import { useToast } from '@/components/ui/toast';
import { SearchInput } from '@/components/ui/search';
import type { Feedback, Person } from '@/domain/types';
import { cn } from '@/lib/utils';
import { fmtDate, todayISO } from '@/lib/time';
import { nowIso } from '@/lib/utils';
import { checkPin } from '@/lib/pin';
import { MetricsTab } from '@/features/metrics/MetricsTab';
import { CallsTab } from '@/features/calls/CallsTab';
import { PeopleTab } from '@/features/people/PeopleTab';
import { FeedbackMetricsPanel, FeedbackMetricsSummary, hasSnapshot, snapshotFor } from '@/features/metrics/FeedbackMetrics';

type Tab = 'pessoas' | 'numeros' | 'ligacoes' | 'feedbacks';

function PersonDialog({ open, onOpenChange, person, onDelete }: { open: boolean; onOpenChange: (o: boolean) => void; person: Person | null; onDelete?: (p: Person) => Promise<boolean> }) {
  const toast = useToast();
  const empty = (): Omit<Person, 'id' | 'created_at' | 'updated_at'> => ({ name: '', role: '', email: '', phone: '', institution_ids: [], active: true, notes: '' });
  const { d, set, err, setErr } = useDraft(open, () => person ? { ...person } : empty(), [person]);
  async function save() {
    const e: Record<string, string> = {};
    if (!d.name.trim()) e.name = 'Informe o nome.';
    if (!d.institution_ids.length) e.inst = 'Vincule a pelo menos uma instituição.';
    if (d.email && !/^\S+@\S+\.\S+$/.test(d.email)) e.email = 'E-mail inválido.';
    setErr(e); if (Object.keys(e).length) return;
    try { person ? await actions.update('people', person.id, d) : await actions.create('people', d); toast('Pessoa salva.'); onOpenChange(false); }
    catch (er) { toast((er as Error).message, 'erro'); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={person ? 'Editar pessoa' : 'Nova pessoa'}
      footer={<>{person && onDelete && <Button variant="ghost" className="mr-auto text-danger hover:text-danger" onClick={async () => { if (await onDelete(person)) onOpenChange(false); }}><Trash2 size={15} />Excluir</Button>}
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Nome" required value={d.name} onChange={(e) => set('name', e.target.value)} error={err.name} />
        <TextField label="Função" value={d.role} onChange={(e) => set('role', e.target.value)} />
        <TextField label="E-mail" type="email" value={d.email} onChange={(e) => set('email', e.target.value)} error={err.email} />
        <TextField label="Telefone" value={d.phone} onChange={(e) => set('phone', e.target.value)} />
        <div className="sm:col-span-2"><InstitutionMulti value={d.institution_ids} onChange={(v) => set('institution_ids', v)} />{err.inst && <p role="alert" className="text-xs text-danger">{err.inst}</p>}</div>
        <Checkbox label="Ativo(a)" checked={d.active} onChange={(v) => set('active', v)} />
        <TextArea className="sm:col-span-2" label="Observações" value={d.notes} onChange={(e) => set('notes', e.target.value)} />
      </div>
    </Dialog>
  );
}

function FeedbackDialog({ open, onOpenChange, feedback, personId }: { open: boolean; onOpenChange: (o: boolean) => void; feedback: Feedback | null; personId?: string }) {
  const people = useCollection('people');
  const metrics = useCollection('person_metrics');
  const toast = useToast();
  const empty = (): Omit<Feedback, 'id' | 'created_at' | 'updated_at'> => ({ person_id: personId ?? '', institution_id: null, date: todayISO(), positives: '', to_develop: '', action_plan: '', deadline: null, status: 'aberto', reviews: [], confidential: true });
  const { d, set, err, setErr } = useDraft(open, () => (feedback ? { ...feedback } : empty()), [feedback, personId]);
  const [review, setReview] = React.useState({ text: '', progress: 0 });
  React.useEffect(() => { if (open) setReview({ text: '', progress: 0 }); }, [open]);
  const person = people.items.find((p) => p.id === d.person_id);
  async function save() {
    const e: Record<string, string> = {};
    if (!d.person_id) e.person = 'Escolha a pessoa.';
    if (!d.date) e.date = 'Informe a data do feedback.';
    if (!d.institution_id) e.inst = 'Escolha a instituição do feedback.';
    else if (person && !person.institution_ids.includes(d.institution_id)) e.inst = 'A pessoa não está vinculada a esta instituição.';
    if (!d.positives.trim() && !d.to_develop.trim()) e.positives = 'Preencha pontos positivos ou a desenvolver.';
    if (d.deadline && d.deadline < d.date) e.deadline = 'O prazo deve ser após a data do feedback.';
    setErr(e); if (Object.keys(e).length) return;
    // Números congelados: no feedback NOVO grava a foto dos lançamentos (só valores digitados). Feedback existente
    // mantém a foto original; feedback antigo (sem foto) não ganha números de hoje com data de antes.
    const payload = feedback ? d : { ...d, metrics_snapshot: snapshotFor(metrics.items, d.person_id, d.institution_id, d.date, nowIso()) };
    try { feedback ? await actions.update('feedbacks', feedback.id, payload) : await actions.create('feedbacks', payload); toast('Feedback salvo.'); onOpenChange(false); }
    catch (er) { toast((er as Error).message, 'erro'); }
  }
  const lastProgress = d.reviews.at(-1)?.progress ?? 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={feedback ? 'Editar feedback' : 'Novo feedback'} wide
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Pessoa" required value={d.person_id} onChange={(e) => set('person_id', e.target.value)} error={err.person} options={people.items.map((p) => ({ value: p.id, label: p.name }))} placeholder="Selecione…" />
        <InstitutionSelect required value={d.institution_id} onChange={(v) => set('institution_id', v)} error={err.inst} />
        <TextField label="Data" type="date" required value={d.date} onChange={(e) => set('date', e.target.value)} error={err.date} />
        <TextField label="Prazo do plano" type="date" value={d.deadline ?? ''} onChange={(e) => set('deadline', e.target.value || null)} error={err.deadline} />
        <TextArea label="Pontos positivos" value={d.positives} onChange={(e) => set('positives', e.target.value)} error={err.positives} />
        <TextArea label="A desenvolver" value={d.to_develop} onChange={(e) => set('to_develop', e.target.value)} />
        <TextArea className="sm:col-span-2" label="Plano de ação" value={d.action_plan} onChange={(e) => set('action_plan', e.target.value)} />
        <SelectField label="Status" value={d.status} onChange={(e) => set('status', e.target.value)} options={[{ value: 'aberto', label: 'Aberto' }, { value: 'em_acompanhamento', label: 'Em acompanhamento' }, { value: 'concluido', label: 'Concluído' }]} />
        <Checkbox className="self-end" label="Confidencial" checked={d.confidential} onChange={(v) => set('confidential', v)} />
        <div className="sm:col-span-2">
          {feedback ? (hasSnapshot(feedback)
            ? <FeedbackMetricsPanel snapshot={feedback.metrics_snapshot} date={feedback.date} frozen />
            : <p className="rounded-lg border border-border p-3 text-xs text-muted">Feedback registrado antes do painel de números: sem números congelados.</p>)
            : d.person_id && d.institution_id
              ? <FeedbackMetricsPanel snapshot={snapshotFor(metrics.items, d.person_id, d.institution_id, d.date || todayISO(), nowIso())} date={d.date || todayISO()} frozen={false} />
              : <p className="rounded-lg border border-border p-3 text-xs text-muted">Escolha a pessoa e a instituição para ver os números.</p>}
        </div>
        <fieldset className="sm:col-span-2 rounded-lg border border-border p-3">
          <legend className="label px-1">Revisões ({d.reviews.length})</legend>
          {d.reviews.length > 0 && <Progress className="mb-2" value={lastProgress} label="Evolução do plano" />}
          <ul className="mb-3 space-y-1 text-sm">{d.reviews.map((r, i) => <li key={i} className="rounded bg-surface-2/60 px-2 py-1"><span className="text-xs text-muted">{fmtDate(r.at.slice(0, 10))} · {r.progress}%</span> — {r.text}</li>)}</ul>
          <div className="grid gap-2 sm:grid-cols-[1fr_110px_auto]">
            <TextField label="Nova revisão" value={review.text} onChange={(e) => setReview({ ...review, text: e.target.value })} />
            <TextField label="Evolução %" type="number" min={0} max={100} value={review.progress} onChange={(e) => setReview({ ...review, progress: Math.max(0, Math.min(100, Number(e.target.value))) })} />
            <Button variant="secondary" className="self-end" onClick={() => { if (review.text.trim()) { set('reviews', [...d.reviews, { at: nowIso(), ...review }]); setReview({ text: '', progress: review.progress }); } }}>Adicionar</Button>
          </div>
        </fieldset>
      </div>
    </Dialog>
  );
}

function PinGate({ onUnlock }: { onUnlock: () => void }) {
  const { settings } = useSettings();
  const [pin, setPin] = React.useState(''); const [err, setErr] = React.useState('');
  if (!settings.permissions.feedback_pin) return (
    <EmptyState icon={<Lock />} title="Acesso restrito" description="Os feedbacks são restritos. Defina um PIN em Configurações › Permissões para liberar o acesso nesta sessão, ou desative a restrição."
      action={<Button variant="secondary" onClick={onUnlock}>Entrar mesmo assim (sem PIN definido)</Button>} />
  );
  return (
    <Card className="mx-auto max-w-sm p-6">
      <form onSubmit={async (e) => { e.preventDefault(); if (await checkPin(pin, settings.permissions.feedback_pin)) onUnlock(); else setErr('PIN incorreto.'); }} className="space-y-3">
        <p className="flex items-center gap-2 font-display text-lg uppercase"><Lock size={18} className="text-gold" />Feedbacks restritos</p>
        <TextField label="PIN de acesso" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} error={err} autoFocus />
        <Button type="submit" className="w-full">Desbloquear</Button>
      </form>
    </Card>
  );
}

let unlockedThisSession = false;

const FB_SECTIONS = [
  { key: 'positives', label: 'Positivos', dot: 'bg-success' },
  { key: 'to_develop', label: 'A desenvolver', dot: 'bg-orange' },
  { key: 'action_plan', label: 'Plano de ação', dot: 'bg-gold-300' },
] as const;

/** Texto do feedback em listas: só as seções preenchidas, uma ideia por item. */
function FeedbackSections({ f }: { f: Feedback }) {
  const filled = FB_SECTIONS.map((x) => ({ ...x, items: feedbackItems(f[x.key]) })).filter((x) => x.items.length);
  const empty = FB_SECTIONS.filter((x) => !feedbackItems(f[x.key]).length);
  return (
    <div className="mt-3 space-y-3">
      <div className={cn('grid gap-x-6 gap-y-4 text-sm', filled.length === 2 && 'md:grid-cols-2', filled.length === 3 && 'lg:grid-cols-3')}>
        {filled.map((x) => (
          <section key={x.key} aria-label={x.label} className="min-w-0">
            <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', x.dot)} />{x.label}</h4>
            {x.items.length === 1 ? <p className="leading-relaxed">{x.items[0]}</p> : (
              <ul className="space-y-1.5">
                {x.items.map((it, i) => (
                  <li key={i} className="flex gap-2 leading-relaxed"><span aria-hidden className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-muted" /><span className="min-w-0 break-words">{it}</span></li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      {empty.length > 0 && filled.length > 0 && <p className="text-xs text-muted">Não preenchido: {empty.map((x) => x.label).join(', ')}.</p>}
    </div>
  );
}

type FbMode = 'pessoa' | 'dia';
const FB_MODE_KEY = 'ccc:feedbacks:agrupar';
const statusText = (st: Feedback['status']) => STATUS_LABEL[st];

/** Cabeçalho do feedback: data, BU, status, prazo e sigilo. */
function FeedbackMeta({ f }: { f: Feedback }) {
  return (
    <span className="flex flex-wrap items-center gap-1 text-xs text-muted">{fmtDate(f.date)} <InstitutionBadge id={f.institution_id} />
      <span className={cn('chip border-border', f.status === 'concluido' && 'text-success', f.status === 'em_acompanhamento' && 'text-gold')}>{statusText(f.status)}</span>
      {f.deadline && <span className={cn('chip border-border', f.deadline < todayISO() && f.status !== 'concluido' && 'text-danger')}>Prazo {fmtDate(f.deadline)}</span>}
      {f.confidential && <span className="chip border-border"><Lock size={10} />Confidencial</span>}
    </span>
  );
}

/** Um feedback que abre e fecha pela setinha. Fechado: só cabeçalho + resumo. */
function FeedbackItem({ f, name, defaultOpen, onEdit, onDelete }: { f: Feedback; name?: string; defaultOpen: boolean; onEdit: (f: Feedback) => void; onDelete: (f: Feedback) => void }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const id = `fb-${f.id}`;
  return (
    <div className="min-w-0">
      <div className="flex items-start gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id} className="-ml-1 flex min-w-0 flex-1 items-start gap-2 rounded-lg p-1 text-left transition hover:bg-surface-2">
          <ChevronDown size={16} aria-hidden className={cn('mt-0.5 shrink-0 text-muted transition-transform duration-200', open ? 'rotate-0' : '-rotate-90')} />
          <span className="min-w-0 flex-1">
            {name && <span className="block font-semibold">{name} {f.is_demo && <DemoBadge />}</span>}
            <FeedbackMeta f={f} />
            {!open && <span className="mt-1 block text-xs text-muted">{feedbackSummary(f)}</span>}
          </span>
        </button>
        <div className="flex shrink-0"><Button variant="ghost" size="icon" aria-label="Editar feedback" onClick={() => onEdit(f)}><Pencil size={15} /></Button><Button variant="ghost" size="icon" aria-label="Excluir feedback" onClick={() => onDelete(f)}><Trash2 size={15} /></Button></div>
      </div>
      {open && <div id={id} className="pl-7"><FeedbackSections f={f} /><FeedbackMetricsSummary f={f} /></div>}
    </div>
  );
}

/** Lista de feedbacks: agrupar por pessoa ou por dia, filtros de status e período. */
function FeedbackList({ fs, nameOf, onEdit, onDelete }: { fs: Feedback[]; nameOf: (id: string) => string; onEdit: (f: Feedback) => void; onDelete: (f: Feedback) => void }) {
  const today = todayISO();
  const [mode, setModeState] = React.useState<FbMode>(() => { try { return localStorage.getItem(FB_MODE_KEY) === 'dia' ? 'dia' : 'pessoa'; } catch { return 'pessoa'; } });
  const setMode = (m: FbMode) => { setModeState(m); try { localStorage.setItem(FB_MODE_KEY, m); } catch { /* sem armazenamento */ } };
  const [status, setStatus] = React.useState<StatusFilter>('todos');
  const [period, setPeriod] = React.useState<PeriodFilter>('tudo');
  const inP = fs.filter((f) => inPeriod(f, period, today));
  const counts = statusCounts(inP);
  const list = inP.filter((f) => status === 'todos' || f.status === status);
  const chips: StatusFilter[] = ['todos', 'aberto', 'em_acompanhamento', 'concluido'];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Agrupar feedbacks" value={mode} onChange={setMode} options={[{ value: 'pessoa', label: 'Por pessoa' }, { value: 'dia', label: 'Por dia' }]} />
        <div role="radiogroup" aria-label="Status" className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={status === c} onClick={() => setStatus(c)}
              className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition', status === c ? 'border-gold-300/60 bg-gold-300/10 text-fg' : 'border-border/70 text-muted hover:text-fg')}>
              {c === 'todos' ? 'Todos' : statusText(c)}<span className="tabular-nums opacity-70">{counts[c]}</span>
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-xs text-muted">Período
          <select className="field h-9 w-auto py-1 pr-8 text-sm" value={period} onChange={(e) => setPeriod(e.target.value as PeriodFilter)}>
            <option value="tudo">Tudo</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="ano">Este ano</option>
          </select>
        </label>
      </div>
      {list.length === 0 ? <p className="py-6 text-center text-sm text-muted">Nenhum feedback com esses filtros.</p> : mode === 'pessoa' ? (
        <ul className="space-y-2">
          {byPerson(list).map((g) => (
            <li key={g.person_id}><Card className="p-4 sm:p-5">
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h3 className="font-semibold">{nameOf(g.person_id)}</h3>
                <span className="text-xs text-muted">{g.items.length} {g.items.length === 1 ? 'feedback' : 'feedbacks'}</span>
              </div>
              <div className="space-y-3 divide-y divide-border/50 [&>*+*]:pt-3">
                {g.items.map((f, i) => <FeedbackItem key={f.id} f={f} defaultOpen={i === 0} onEdit={onEdit} onDelete={onDelete} />)}
              </div>
            </Card></li>
          ))}
        </ul>
      ) : (
        <div className="space-y-4">
          {byDay(list, today).map((g) => (
            <section key={g.date} aria-label={g.label}>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{g.label} <span className="font-normal normal-case">· {g.items.length}</span></h3>
              <ul className="space-y-2">
                {g.items.map((f) => <li key={f.id}><Card className="p-4"><FeedbackItem f={f} name={nameOf(f.person_id)} defaultOpen={false} onEdit={onEdit} onDelete={onDelete} /></Card></li>)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Equipes() {
  const people = useCollection('people');
  const feedbacks = useCollection('feedbacks');
  const { settings } = useSettings();
  const { matches } = useScope();
  const { confirm, confirmNode } = useConfirm();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba');
  const tab: Tab = aba === 'numeros' || aba === 'feedbacks' || aba === 'ligacoes' ? aba : 'pessoas';
  const setTab = (t: Tab) => { const n = new URLSearchParams(params); if (t === 'pessoas') n.delete('aba'); else n.set('aba', t); n.delete('feedback'); setParams(n, { replace: true }); };
  const [q, setQ] = React.useState('');
  const [unlocked, setUnlocked] = React.useState(unlockedThisSession);
  const [editP, setEditP] = React.useState<Person | null>(null); const [newP, setNewP] = React.useState(false);
  const [editF, setEditF] = React.useState<Feedback | null>(null); const [newF, setNewF] = React.useState<string | null>(null);
  // Vindo da página da pessoa: /equipes?aba=feedbacks&feedback=<id> abre o novo feedback (depois do PIN, se houver)
  const fbParam = params.get('feedback');
  const restricted = settings.permissions.feedbacks_restricted && !unlocked;
  React.useEffect(() => {
    if (tab === 'feedbacks' && fbParam && !restricted) { setNewF(fbParam); const n = new URLSearchParams(params); n.delete('feedback'); setParams(n, { replace: true }); }
  }, [tab, fbParam, restricted]); // eslint-disable-line react-hooks/exhaustive-deps
  const pById = Object.fromEntries(people.items.map((p) => [p.id, p]));
  const ps = people.items.filter((p) => matches(p.institution_ids)).filter((p) => !q || `${p.name} ${p.role}`.toLowerCase().includes(q.toLowerCase()));
  const fs = feedbacks.items.filter((f) => matches(f.institution_id)).filter((f) => !q || (pById[f.person_id]?.name ?? '').toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.date.localeCompare(a.date));

  async function delP(p: Person): Promise<boolean> {
    const n = feedbacks.items.filter((f) => f.person_id === p.id);
    if (!(await confirm({ title: 'Excluir pessoa', message: `Excluir “${p.name}”${n.length ? ` e ${n.length} feedback(s)` : ''}?`, danger: true, confirmLabel: 'Excluir' }))) return false;
    for (const f of n) await actions.remove('feedbacks', f.id);
    await actions.remove('people', p.id); toast('Pessoa excluída.');
    return true;
  }
  async function delF(f: Feedback) { if (await confirm({ title: 'Excluir feedback', message: 'Excluir este feedback?', danger: true, confirmLabel: 'Excluir' })) await actions.remove('feedbacks', f.id); }

  return (
    <div>
      <PageHeader title="Equipes e Feedbacks" subtitle={`${ps.length} ${ps.length === 1 ? 'pessoa' : 'pessoas'}`}
        actions={<><Segmented label="Seção" value={tab} onChange={setTab} options={[{ value: 'pessoas', label: 'Pessoas' }, { value: 'numeros', label: 'Números' }, { value: 'ligacoes', label: 'Ligações' }, { value: 'feedbacks', label: 'Feedbacks' }]} />
          {tab === 'pessoas' ? <Button onClick={() => setNewP(true)}><UserPlus size={16} />Pessoa</Button> : tab === 'feedbacks' && !restricted && <Button onClick={() => setNewF('')}><MessageSquarePlus size={16} />Feedback</Button>}</>} />
      <SearchInput id="busca-eq" className="mb-3 max-w-md" placeholder="Buscar por nome…" value={q} onChange={setQ} />
      {people.error ? <ErrorState message={people.error} onRetry={people.reload} /> : people.loading ? <Loading /> : tab === 'numeros' ? <MetricsTab q={q} /> : tab === 'ligacoes' ? <CallsTab q={q} /> : tab === 'pessoas' ? (
        ps.length === 0 ? <EmptyState title="Nenhuma pessoa" description="Cadastre a equipe comercial e vincule cada pessoa às instituições em que atua." action={<Button onClick={() => setNewP(true)}><Plus size={16} />Pessoa</Button>} />
          : <PeopleTab people={ps} restricted={restricted} onUnlock={() => setTab('feedbacks')} onEdit={setEditP} onFeedback={(p) => { setTab('feedbacks'); if (!restricted) setNewF(p.id); }} />
      ) : restricted ? <PinGate onUnlock={() => { unlockedThisSession = true; setUnlocked(true); }} /> : feedbacks.loading ? <Loading /> : fs.length === 0 ? <EmptyState title="Nenhum feedback" action={<Button onClick={() => setNewF('')}><Plus size={16} />Feedback</Button>} /> : (
        <FeedbackList fs={fs} nameOf={(id) => pById[id]?.name ?? 'Pessoa removida'} onEdit={setEditF} onDelete={delF} />
      )}
      <PersonDialog open={newP || !!editP} person={editP} onDelete={delP} onOpenChange={(o) => { if (!o) { setNewP(false); setEditP(null); } }} />
      <FeedbackDialog open={newF !== null || !!editF} feedback={editF} personId={newF ?? undefined} onOpenChange={(o) => { if (!o) { setNewF(null); setEditF(null); } }} />
      {confirmNode}
    </div>
  );
}
