import * as React from 'react';
import { BookOpen, CalendarDays, ChevronRight, Clock, GraduationCap, MoreHorizontal, Plus, Users, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { actions, useCollection } from '@/data/store';
import { useScope } from '@/app/scope';
import { PageHeader, Loading, ErrorState, EmptyState, DemoBadge, Progress, Segmented } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useDraft } from '@/components/ui/use-draft';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { Checkbox, SelectField, TextArea, TextField } from '@/components/ui/form';
import { InstitutionBadge, InstitutionSelect } from '@/components/domain/Institution';
import { useToast } from '@/components/ui/toast';
import { TRACKS } from '@/domain/labels';
import type { Training } from '@/domain/types';
import { MONTHS, WEEKDAYS_SHORT, todayISO, weekdayOf } from '@/lib/time';
import { cn } from '@/lib/utils';

function TrainingDialog({ open, onOpenChange, training }: { open: boolean; onOpenChange: (o: boolean) => void; training: Training | null }) {
  const people = useCollection('people');
  const toast = useToast();
  const empty = (): Omit<Training, 'id' | 'created_at' | 'updated_at'> => ({ title: '', track: 'atendimento', institution_id: null, date: null, duration_min: 60, description: '', attendees: [] });
  const { d, set, err, setErr } = useDraft(open, () => training ? { ...training } : empty(), [training]);
  const eligible = people.items.filter((p) => p.active && (!d.institution_id || p.institution_ids.includes(d.institution_id)));
  const att = (id: string) => d.attendees.find((a) => a.person_id === id);
  async function save() {
    const e: Record<string, string> = {};
    if (!d.title.trim()) e.title = 'Informe o título.';
    if (!(d.duration_min > 0)) e.dur = 'Duração deve ser maior que zero.';
    if (d.attendees.some((a) => a.score != null && (a.score < 0 || a.score > 10))) e.att = 'Notas de 0 a 10.';
    setErr(e); if (Object.keys(e).length) return;
    try { training ? await actions.update('trainings', training.id, d) : await actions.create('trainings', d); toast('Treinamento salvo.'); onOpenChange(false); }
    catch (er) { toast((er as Error).message, 'erro'); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={training ? 'Editar treinamento' : 'Novo treinamento'} wide
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField className="sm:col-span-2" label="Título" required value={d.title} onChange={(e) => set('title', e.target.value)} error={err.title} />
        <SelectField label="Trilha" value={d.track} onChange={(e) => set('track', e.target.value)} options={TRACKS} />
        <InstitutionSelect value={d.institution_id} onChange={(v) => set('institution_id', v)} />
        <TextField label="Data" type="date" value={d.date ?? ''} onChange={(e) => set('date', e.target.value || null)} />
        <TextField label="Duração (min)" type="number" min={1} value={d.duration_min} onChange={(e) => set('duration_min', Number(e.target.value))} error={err.dur} />
        <TextArea className="sm:col-span-2" label="Conteúdo" value={d.description} onChange={(e) => set('description', e.target.value)} />
        <fieldset className="sm:col-span-2 rounded-lg border border-border p-3">
          <legend className="label px-1">Participantes, presença e avaliação</legend>
          {eligible.length === 0 ? <p className="text-sm text-muted">Nenhuma pessoa ativa {d.institution_id ? 'nesta instituição' : ''}. Cadastre em Equipes.</p> : (
            <ul className="space-y-2">{eligible.map((p) => {
              const a = att(p.id);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 text-sm">
                  <Checkbox className="min-w-[180px] flex-1" label={p.name} checked={!!a} onChange={(v) => set('attendees', v ? [...d.attendees, { person_id: p.id, present: false, score: null }] : d.attendees.filter((x) => x.person_id !== p.id))} />
                  {a && <>
                    <Checkbox label="Presente" checked={a.present} onChange={(v) => set('attendees', d.attendees.map((x) => x.person_id === p.id ? { ...x, present: v } : x))} />
                    <label className="flex items-center gap-1 text-xs">Nota<input type="number" min={0} max={10} step={0.5} className="field h-8 w-20" value={a.score ?? ''} onChange={(e) => set('attendees', d.attendees.map((x) => x.person_id === p.id ? { ...x, score: e.target.value === '' ? null : Number(e.target.value) } : x))} /></label>
                  </>}
                </li>
              );
            })}</ul>
          )}
          {err.att && <p role="alert" className="text-xs text-danger">{err.att}</p>}
        </fieldset>
      </div>
    </Dialog>
  );
}

type Tab = 'agenda' | 'realizados' | 'trilhas';
type Status = 'agendado' | 'hoje' | 'realizado' | 'sem-data';

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const trackLabel = (v: string) => TRACKS.find((x) => x.value === v)?.label ?? 'Outro';
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Realizado = a data já passou. No dia, conta como "Hoje" (presença liberada). Sem data fica na agenda. */
function statusOf(t: Training, today: string): Status {
  if (!t.date) return 'sem-data';
  if (t.date < today) return 'realizado';
  return t.date === today ? 'hoje' : 'agendado';
}
function whenLabel(date: string, today: string) {
  const n = daysBetween(today, date);
  return n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : `Em ${n} dias`;
}
const shortDate = (iso: string) => `${WEEKDAYS_SHORT[weekdayOf(iso)].toLowerCase()}, ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
function average(t: Training) {
  const s = t.attendees.map((a) => a.score).filter((x): x is number => x != null);
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null;
}
const scoreTone = (v: number) => (v >= 8 ? 'text-success' : v >= 6 ? 'text-warning' : 'text-danger');

const STATUS_CHIP: Record<Status, { label: string; cls: string }> = {
  agendado: { label: 'Agendado', cls: 'border-transparent bg-[#6ea0e6]/15 text-[#9cc3f0]' },
  hoje: { label: 'Hoje', cls: 'border-transparent bg-gold-300/15 text-gold' },
  realizado: { label: 'Realizado', cls: 'border-transparent bg-success/15 text-success' },
  'sem-data': { label: 'Sem data', cls: 'border-border text-muted' },
};
function StatusChip({ s }: { s: Status }) { return <span className={cn('chip', STATUS_CHIP[s].cls)}>{STATUS_CHIP[s].label}</span>; }
function TrackChip({ v }: { v: string }) {
  return <span className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted"><BookOpen size={11} aria-hidden />{trackLabel(v)}</span>;
}

function ActionsMenu({ t, onEdit, onDelete }: { t: Training; onEdit: () => void; onDelete: () => void }) {
  return (
    <label className="relative -mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface-3 hover:text-fg focus-within:outline focus-within:outline-2 focus-within:outline-gold-300/60" title="Mais ações">
      <span className="sr-only">Ações de {t.title}</span>
      <MoreHorizontal size={18} aria-hidden />
      <select className="absolute inset-0 cursor-pointer opacity-0" value="" onChange={(e) => (e.target.value === 'editar' ? onEdit() : onDelete())}>
        <option value="" disabled>Ações</option>
        <option value="editar">Editar…</option>
        <option value="excluir">Excluir…</option>
      </select>
    </label>
  );
}

function Fact({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <div className="rounded-xl bg-surface-2 p-2.5"><div className="text-xs text-muted">{label}</div><div className={cn('text-base font-semibold tabular-nums', className)}>{children}</div></div>;
}

/** Cartão de destaque do próximo treinamento. */
function NextCard({ t, today, onEdit, onDelete }: { t: Training; today: string; onEdit: () => void; onDelete: () => void }) {
  const s = statusOf(t, today);
  const avg = average(t);
  const present = t.attendees.filter((a) => a.present).length;
  return (
    <article aria-label={`Próximo treinamento: ${t.title}`} className="card relative overflow-hidden border-gold-300/40 p-4 sm:p-5"
      style={{ backgroundImage: 'radial-gradient(260px 140px at 100% 0%, rgb(var(--gold-300) / .16), transparent 70%)' }}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-gold">{t.date ? `${whenLabel(t.date, today)} · ${shortDate(t.date)}` : 'Sem data definida'}</p>
        <ActionsMenu t={t} onEdit={onEdit} onDelete={onDelete} />
      </div>
      <h3 className="-mt-1 font-sans text-xl font-semibold normal-case leading-tight tracking-normal">{t.title} {t.is_demo && <DemoBadge />}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">{s !== 'agendado' && <StatusChip s={s} />}<InstitutionBadge id={t.institution_id} /><TrackChip v={t.track} /></div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Fact label="Duração">{t.duration_min} min</Fact>
        <Fact label={s === 'hoje' ? 'Presentes' : 'Inscritos'}>{s === 'hoje' ? `${present}/${t.attendees.length}` : t.attendees.length}</Fact>
        {s === 'hoje' && avg != null ? <Fact label="Nota" className={scoreTone(avg)}>{avg.toFixed(1)}</Fact> : <Fact label="Nota" className="text-muted">{s === 'hoje' ? 'hoje' : 'no dia'}</Fact>}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" className="h-11 flex-1" onClick={onEdit}><Users size={16} />Ver inscritos</Button>
        <Button variant={s === 'hoje' ? 'primary' : 'secondary'} className="h-11 flex-1" disabled={s !== 'hoje'} title={s === 'hoje' ? undefined : 'Liberado no dia do treinamento'} onClick={onEdit}>{s === 'hoje' ? 'Marcar presença' : 'Presença no dia'}</Button>
      </div>
    </article>
  );
}

/** Linha compacta (agenda seguinte e realizados), com a data em bloco à esquerda. */
function Row({ t, today, onEdit, onDelete }: { t: Training; today: string; onEdit: () => void; onDelete: () => void }) {
  const s = statusOf(t, today);
  const avg = average(t);
  const present = t.attendees.filter((a) => a.present).length;
  return (
    <li className="card flex gap-3 p-3.5">
      <div className={cn('grid h-[62px] w-[54px] shrink-0 place-content-center rounded-xl border border-border bg-surface-2 text-center', !t.date && 'text-muted')}>
        {t.date ? <>
          <span className="text-[11px] font-bold uppercase tracking-wider text-gold">{MONTHS[Number(t.date.slice(5, 7)) - 1].slice(0, 3)}</span>
          <strong className="text-[22px] leading-none tabular-nums">{t.date.slice(8, 10)}</strong>
          <span className="text-[11px] text-muted">{WEEKDAYS_SHORT[weekdayOf(t.date)].toLowerCase()}</span>
        </> : <CalendarDays size={20} aria-label="Sem data" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5"><StatusChip s={s} /><InstitutionBadge id={t.institution_id} /></div>
            <h3 className="mt-1 font-sans text-base font-semibold normal-case leading-snug tracking-normal">{t.title} {t.is_demo && <DemoBadge />}</h3>
          </div>
          <ActionsMenu t={t} onEdit={onEdit} onDelete={onDelete} />
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1"><Clock size={13} aria-hidden />{t.duration_min} min</span>
          {s === 'realizado'
            ? <span className="inline-flex items-center gap-1"><Users size={13} aria-hidden />Presença {present}/{t.attendees.length}</span>
            : <span className="inline-flex items-center gap-1"><Users size={13} aria-hidden />{plural(t.attendees.length, 'inscrito', 'inscritos')}</span>}
          <span className="inline-flex items-center gap-1"><BookOpen size={13} aria-hidden />{trackLabel(t.track)}</span>
          {s === 'realizado' && <span>Nota <strong className={avg == null ? 'text-muted' : scoreTone(avg)}>{avg == null ? 'sem avaliação' : avg.toFixed(1)}</strong></span>}
        </div>
      </div>
    </li>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-6 first:mt-0"><h2 className="mb-2.5 font-sans text-[13px] font-semibold uppercase tracking-wider text-muted">{title}</h2>{children}</section>;
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-border p-5 text-center text-sm text-muted">{children}</p>;
}

export default function Treinamentos() {
  const trainings = useCollection('trainings');
  const { matches } = useScope();
  const { confirmDelete, confirmNode } = useConfirm();
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba');
  const tab: Tab = aba === 'realizados' || aba === 'trilhas' ? aba : 'agenda';
  const track = params.get('trilha') ?? '';
  const go = (t: Tab, tr = track) => {
    const n = new URLSearchParams(params);
    if (t === 'agenda') n.delete('aba'); else n.set('aba', t);
    if (tr) n.set('trilha', tr); else n.delete('trilha');
    setParams(n, { replace: true });
  };
  const [editing, setEditing] = React.useState<Training | null>(null); const [creating, setCreating] = React.useState(false);
  const today = todayISO();

  const inScope = trainings.items.filter((t) => matches(t.institution_id));
  const visible = inScope.filter((t) => !track || t.track === track);
  const byDateAsc = (a: Training, b: Training) => (a.date ?? '').localeCompare(b.date ?? '');
  const upcoming = visible.filter((t) => t.date && t.date >= today).sort(byDateAsc);
  const undated = visible.filter((t) => !t.date).sort((a, b) => a.title.localeCompare(b.title));
  const done = visible.filter((t) => t.date && t.date < today).sort((a, b) => byDateAsc(b, a));
  const next = upcoming[0];
  const later = upcoming.slice(1);
  const byTrack = TRACKS.map((tr) => {
    const ts = inScope.filter((t) => t.track === tr.value);
    return { ...tr, count: ts.length, done: ts.filter((t) => t.date && t.date < today).length };
  });
  const nUp = inScope.filter((t) => !t.date || t.date >= today).length;
  const nDone = inScope.length - nUp;
  const edit = (t: Training) => setEditing(t);
  const del = (t: Training) => confirmDelete('Excluir treinamento', `“${t.title}”`, () => actions.remove('trainings', t.id));
  const rowProps = (t: Training) => ({ t, today, onEdit: () => edit(t), onDelete: () => del(t) });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Treinamentos" subtitle={`${plural(nUp, 'agendado', 'agendados')} · ${plural(nDone, 'realizado', 'realizados')}`}
        actions={<Button onClick={() => setCreating(true)} aria-label="Novo treinamento" className="h-12 w-12 rounded-[14px] p-0 sm:h-10 sm:w-auto sm:px-4"><Plus size={22} className="sm:hidden" /><Plus size={16} className="hidden sm:block" /><span className="hidden sm:inline">Treinamento</span></Button>} />
      <div className="mb-5 [&>div]:flex [&>div]:w-full [&_button]:flex-1 [&_button]:justify-center [&_button]:py-2.5 [&_button]:text-sm">
        <Segmented<Tab> label="Visão dos treinamentos" value={tab} onChange={(t) => go(t)}
          options={[{ value: 'agenda', label: 'Agenda' }, { value: 'realizados', label: 'Realizados' }, { value: 'trilhas', label: 'Trilhas' }]} />
      </div>
      {track && tab !== 'trilhas' && (
        <button type="button" onClick={() => go(tab, '')} className="chip mb-4 h-9 gap-1.5 border-gold-300/50 px-3 text-sm text-gold" aria-label={`Tirar o filtro da trilha ${trackLabel(track)}`}>
          Trilha: {trackLabel(track)} <X size={14} aria-hidden />
        </button>
      )}

      {trainings.error ? <ErrorState message={trainings.error} onRetry={trainings.reload} /> : trainings.loading ? <Loading /> : inScope.length === 0 ? (
        <EmptyState icon={<GraduationCap />} title="Nenhum treinamento" description="Cadastre o primeiro para acompanhar presença e notas da equipe." action={<Button onClick={() => setCreating(true)}><Plus size={16} />Treinamento</Button>} />
      ) : tab === 'agenda' ? (
        <>
          <Section title="Próximo treinamento">{next ? <NextCard {...rowProps(next)} /> : <Empty>Nada agendado{track ? ' nesta trilha' : ''}.</Empty>}</Section>
          <Section title="Depois">{later.length ? <ul className="grid gap-2.5">{later.map((t) => <Row key={t.id} {...rowProps(t)} />)}</ul> : <Empty>Nada mais agendado.</Empty>}</Section>
          {undated.length > 0 && <Section title="Sem data"><ul className="grid gap-2.5">{undated.map((t) => <Row key={t.id} {...rowProps(t)} />)}</ul></Section>}
        </>
      ) : tab === 'realizados' ? (
        <Section title={plural(done.length, 'realizado', 'realizados')}>{done.length ? <ul className="grid gap-2.5">{done.map((t) => <Row key={t.id} {...rowProps(t)} />)}</ul> : <Empty>Nenhum treinamento realizado{track ? ' nesta trilha' : ''} ainda.</Empty>}</Section>
      ) : (
        <ul aria-label="Trilhas" className="card divide-y divide-border overflow-hidden p-0">
          {byTrack.map((t) => (
            <li key={t.value}>
              <button type="button" onClick={() => go('agenda', t.value)} className={cn('flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-surface-2', !t.count && 'text-muted')}>
                <span className="flex-1 font-semibold">{t.label}</span>
                <span className="text-[13px] text-muted">{t.count ? `${t.done} de ${t.count} realizado${t.done === 1 ? '' : 's'}` : 'Nenhum ainda'}</span>
                <Progress className="w-14" value={t.count ? (t.done / t.count) * 100 : 0} label={`Realizados na trilha ${t.label}`} />
                <ChevronRight size={16} className="text-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <TrainingDialog open={creating || !!editing} training={editing} onOpenChange={(o) => { if (!o) { setCreating(false); setEditing(null); } }} />
      {confirmNode}
    </div>
  );
}
