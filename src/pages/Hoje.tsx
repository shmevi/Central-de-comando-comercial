import * as React from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus, RefreshCw, Share2, X } from 'lucide-react';
import { useCollection } from '@/data/store';
import { useNow, useSettings } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { Card, CardHeader, Progress } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { effectiveMinutes, workdayStatus, workedMinutes, type WorkdayStatus } from '@/lib/workday';
import { WEEKDAYS_SHORT, addDays, fmtDuration, fmtLongDate, toMin, weekdayOf } from '@/lib/time';
import { cn } from '@/lib/utils';
import { useDayBlocks } from '@/features/routine/useDayBlocks';
import type { Note, RoutineBlock } from '@/domain/types';
// As 159 frases só são baixadas quando o cartão aparece (fora do pacote inicial).
type QuotesMod = typeof import('@/domain/quotes');
let quotesP: Promise<QuotesMod> | null = null;
const loadQuotes = () => (quotesP ??= import('@/domain/quotes'));

/**
 * Tela Hoje — responde "o que eu faço agora?":
 * topo com o bloco atual e a jornada; "Próximos" junta rotina e agenda (só o que ainda vem);
 * anotação rápida ao lado.
 */

const NEXT_ITEMS = 3;

function greeting(time: string) {
  const h = Number(time.slice(0, 2));
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

/** Uma frase sobre o momento: bloco atual, intervalo, início ou fim do expediente. */
function nowLine(status: WorkdayStatus, current: RoutineBlock | undefined, start: string): React.ReactNode {
  if (status === 'sem_expediente') return 'Sem expediente hoje.';
  if (status === 'antes') return <>Expediente começa às <strong className="font-semibold text-fg">{start}</strong>.</>;
  if (status === 'encerrado') return 'Expediente encerrado.';
  if (current) return <>Agora: <strong className="font-semibold text-fg">{current.title}</strong> · até {current.end}</>;
  return status === 'intervalo' ? 'Intervalo.' : 'Em expediente.';
}

type NextItem = { id: string; start: string; end: string; title: string; kind: 'rotina' | 'compromisso' | 'reuniao'; muted?: boolean };

/** Próximos itens do dia: blocos da rotina e compromissos/reuniões que ainda não começaram. Some quando não há nada. */
function NextUp({ date, time, blocks, currentId }: { date: string; time: string; blocks: RoutineBlock[]; currentId?: string }) {
  const events = useCollection('agenda_events');
  const meetings = useCollection('meetings');
  const { matches } = useScope();
  const t = toMin(time);
  const items: NextItem[] = [
    ...blocks.filter((b) => b.id !== currentId && toMin(b.start) >= t).map((b) => ({ id: b.id, start: b.start, end: b.end, title: b.title, kind: 'rotina' as const, muted: b.is_break })),
    ...events.items.filter((e) => e.date === date && matches(e.institution_id) && toMin(e.end) > t).map((e) => ({ id: e.id, start: e.start, end: e.end, title: e.title, kind: 'compromisso' as const })),
    ...meetings.items.filter((m) => m.date === date && matches(m.institution_id) && toMin(m.end) > t).map((m) => ({ id: m.id, start: m.start, end: m.end, title: m.title, kind: 'reuniao' as const })),
  ].sort((a, b) => a.start.localeCompare(b.start) || (a.kind === 'rotina' ? 1 : -1)).slice(0, NEXT_ITEMS);
  if (!items.length) return null;
  return (
    <Card>
      <CardHeader title="Próximos" action={<span className="flex gap-3 text-xs"><Link to="/rotina" className="text-muted hover:text-gold">Rotina</Link><Link to="/agenda" className="text-muted hover:text-gold">Agenda</Link></span>} />
      <ol className="space-y-1 p-5 pt-3 text-sm">
        {items.map((i) => (
          <li key={i.id} className={cn('flex items-baseline gap-3 py-1', i.muted && 'opacity-60')}>
            <span className="w-11 shrink-0 tabular-nums text-xs text-muted">{i.start}</span>
            <span className="min-w-0 flex-1 truncate">{i.title}</span>
            {i.kind !== 'rotina' && <span className="shrink-0 text-xs text-gold">{i.kind === 'reuniao' ? 'Reunião' : 'Compromisso'}</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

const CARRY_DAYS = 7;
const CARRY_MAX = 5;

/**
 * Anotações em destaque: o que surgiu no dia e não pode ser esquecido.
 * Cada uma vira um cartão com "feita" (risca, não apaga: continua no relatório do dia).
 * As não feitas dos últimos dias continuam aqui, marcadas com o dia em que foram anotadas.
 */
function QuickNote({ date }: { date: string }) {
  const notes = useCollection('notes');
  const toast = useToast();
  const [text, setText] = React.useState('');
  const since = addDays(date, -CARRY_DAYS);
  const today = notes.items.filter((n) => n.date === date)
    .sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.created_at.localeCompare(a.created_at));
  const carried = notes.items.filter((n) => !n.done && n.date < date && n.date >= since)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)).slice(0, CARRY_MAX);
  const pending = today.filter((n) => !n.done).length + carried.length;
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    try { await notes.create({ date, text: text.trim() }); setText(''); toast('Anotação salva.'); } catch (er) { toast((er as Error).message, 'erro'); }
  }
  async function toggle(n: Note) {
    try { await notes.update(n.id, { done: !n.done }); if (!n.done) toast('Feito.'); } catch (er) { toast((er as Error).message, 'erro'); }
  }
  const dayLabel = (d: string) => (d === addDays(date, -1) ? 'De ontem' : `De ${WEEKDAYS_SHORT[weekdayOf(d)].toLowerCase()}, ${d.slice(8, 10)}/${d.slice(5, 7)}`);
  const item = (n: Note, from?: string) => (
    <li key={n.id} className={cn('flex items-start gap-1 rounded-xl border p-1.5 pr-1 transition',
      n.done ? 'border-border/60 bg-surface-2/50' : 'border-gold-300/35 bg-gold-300/[.07]')}>
      <button type="button" onClick={() => toggle(n)} aria-pressed={!!n.done} aria-label={n.done ? `Desmarcar: ${n.text}` : `Marcar como feita: ${n.text}`}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-surface-3">
        <span className={cn('grid h-[22px] w-[22px] place-items-center rounded-full border-2 transition', n.done ? 'border-success bg-success text-bg' : 'border-gold-300/70')}>
          {n.done && <Check size={14} strokeWidth={3} aria-hidden />}
        </span>
      </button>
      <div className="min-w-0 flex-1 py-2.5">
        {from && <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wider text-gold">{dayLabel(from)}</p>}
        <p className={cn('whitespace-pre-wrap break-words text-[15px] leading-snug', n.done && 'text-muted line-through')}>{n.text}</p>
      </div>
      <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-3 hover:text-danger" onClick={() => notes.remove(n.id)} aria-label="Excluir anotação"><X size={16} aria-hidden /></button>
    </li>
  );
  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="font-sans text-[13px] font-semibold uppercase tracking-wider text-muted">Anotações</h2>
        <span className="text-xs text-muted">{today.length === 1 ? '1 anotação hoje' : `${today.length} anotações hoje`}{pending ? ` · ${pending} a fazer` : ''}</span>
      </div>
      <form onSubmit={add} className="flex gap-2">
        <label htmlFor="quick-note" className="sr-only">Anotação rápida</label>
        <input id="quick-note" className="field h-12 text-[15px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Anotar algo para não esquecer…" enterKeyHint="done" />
        <Button type="submit" size="icon" aria-label="Salvar anotação" className="h-12 w-12 shrink-0"><Plus size={20} /></Button>
      </form>
      {(today.length > 0 || carried.length > 0) && (
        <ul className="mt-3 space-y-2" aria-label="Anotações">
          {today.filter((n) => !n.done).map((n) => item(n))}
          {carried.map((n) => item(n, n.date))}
          {today.filter((n) => n.done).map((n) => item(n))}
        </ul>
      )}
    </Card>
  );
}

/** Frase do dia: muda sozinha a cada dia; "Outra frase" avança na lista; "Compartilhar" usa o menu do celular ou copia. */
function QuoteCard({ date }: { date: string }) {
  const toast = useToast();
  const [offset, setOffset] = React.useState(0);
  React.useEffect(() => setOffset(0), [date]);
  const [mod, setMod] = React.useState<QuotesMod | null>(null);
  React.useEffect(() => { let alive = true; loadQuotes().then((m) => { if (alive) setMod(m); }, () => null); return () => { alive = false; }; }, []);
  if (!mod) return (
    <section aria-label="Frase do dia" className="card p-5 sm:p-6">
      <p className="text-xs font-bold uppercase tracking-[.12em] text-gold">Frase do dia</p>
      <div aria-hidden className="mt-4 h-[124px] animate-pulse rounded-lg bg-surface-2" />
    </section>
  );
  const q = mod.quoteOfDay(date, offset);
  const text = `“${q.text}”${q.original ? `\n(${q.original})` : ''}\n— ${q.author}`;
  async function share() {
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); toast('Frase copiada.');
    } catch (e) { if ((e as Error).name !== 'AbortError') toast('Não foi possível compartilhar.', 'erro'); }
  }
  return (
    <section aria-label="Frase do dia" className="card relative overflow-hidden border-gold-300/35 p-5 sm:p-6"
      style={{ backgroundImage: 'radial-gradient(300px 200px at 0% 0%, rgb(var(--gold-300) / .16), transparent 70%)' }}>
      <p className="text-xs font-bold uppercase tracking-[.12em] text-gold">Frase do dia</p>
      <figure className="mt-4">
        <span aria-hidden className="block h-6 font-quote text-[56px] leading-[.6] text-gold">“</span>
        <blockquote className="font-quote text-[22px] italic leading-snug text-fg sm:text-2xl" aria-live="polite">{q.text}</blockquote>
        {q.original && <p lang="en" className="mt-2 text-[13px] italic leading-snug text-muted">“{q.original}”</p>}
        <figcaption className="mt-2.5 text-sm text-muted">— {q.author}{q.source ? `, ${q.source}` : ''}</figcaption>
      </figure>
      <div className="mt-4 flex gap-2">
        <Button variant="secondary" className="h-10" onClick={() => setOffset((o) => o + 1)}><RefreshCw size={15} />Outra frase</Button>
        <Button variant="secondary" className="h-10" onClick={share}><Share2 size={15} />Compartilhar</Button>
      </div>
    </section>
  );
}

export default function Hoje() {
  const now = useNow();
  const { settings, workday } = useSettings();
  const { day, off } = useDayBlocks(now.date, true);

  const status = workdayStatus(now.date, now.time, workday);
  const total = Math.max(1, effectiveMinutes(workday));
  const worked = workedMinutes(now.date, now.time, workday);
  const pct = Math.round((worked / total) * 100);
  const current = day.find((b) => toMin(b.start) <= toMin(now.time) && toMin(now.time) < toMin(b.end));
  const focus = settings.weekly_focus[String(weekdayOf(now.date))];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="brand-title text-[26px] leading-none sm:text-[32px]">{greeting(now.time)}, <span className="text-gold">{settings.display_name}</span></h1>
        <p className="text-xs text-muted">{fmtLongDate(now.date)} · {now.time}</p>
      </header>

      <QuoteCard date={now.date} />

      <div className="space-y-2 px-1">
        {focus && <p className="text-sm text-muted">Foco do dia: <strong className="font-semibold text-fg">{focus}</strong></p>}
        <p className="text-sm text-muted">{off && day.length === 0 ? 'Dia de folga — sem rotina hoje.' : nowLine(status, current, workday.start)}</p>
        {status !== 'sem_expediente' && !(off && day.length === 0) && (
          <div className="flex items-center gap-3">
            <Progress value={pct} label="Progresso da jornada" className="h-1.5" />
            <span className="shrink-0 text-xs tabular-nums text-muted">{fmtDuration(worked)} de {fmtDuration(total)}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        <QuickNote date={now.date} />
        <NextUp date={now.date} time={now.time} blocks={day} currentId={current?.id} />
      </div>
    </div>
  );
}
