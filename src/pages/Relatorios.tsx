import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowDownRight, ClipboardPaste, ArrowUpRight, BookOpen, CalendarClock, ChevronLeft, ChevronRight, Copy, Download, GraduationCap,
  Info, MessageSquare, NotebookPen, Phone, Plus, Send, Sparkles, Star, Timer, Trash2, Trophy, UserSearch, Users,
} from 'lucide-react';
import { useCollection } from '@/data/store';
import { useNow, useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { PageHeader, Segmented, Loading, Card, CardHeader, Progress } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { fmtBRL, fmtPct } from '@/lib/metrics';
import { fmtDate, fmtDuration } from '@/lib/time';
import { download, toCSV, toPDF } from '@/features/reports/build';
import {
  PERIODS, SUMMARY_SECTIONS, buildSummary, nextMondayAfter, periodRanges, readings, shiftPeriod, summaryRows, whatsappText,
  type PeriodKind, type Range, type Reading, type Summary,
} from '@/features/reports/summary';
import type { ReportEntry, ReportEntryKind } from '@/domain/types';
import { TeamAverages } from '@/features/reports/TeamAverages';
import { cn } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { PASTE_PROMPT, parseImport } from '@/features/gpt/text';
import { openDiarioChat } from '@/features/diario/DiarioChat';

const DASH = <span className="text-muted">—</span>;
const int = (v: number) => Math.round(v).toLocaleString('pt-BR');

/** Variação vs período anterior: seta + percentual (ou p.p. para taxas). */
function Delta({ cur, prev, pp }: { cur: number | null | undefined; prev: number | null | undefined; pp?: boolean }) {
  if (cur == null || prev == null || (!pp && prev === 0)) return null;
  const d = pp ? (cur - prev) * 100 : (cur / prev - 1) * 100;
  if (Math.abs(d) < 0.5) return <span className="text-[11px] text-muted">= anterior</span>;
  const up = d > 0;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums', up ? 'text-success' : 'text-orange')}>
      {up ? <ArrowUpRight size={12} aria-hidden /> : <ArrowDownRight size={12} aria-hidden />}
      <span className="sr-only">{up ? 'Alta de' : 'Queda de'}</span>
      {Math.abs(d).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}{pp ? ' p.p.' : '%'}
    </span>
  );
}

function Kpi({ label, value, hint, delta }: { label: string; value: React.ReactNode; hint?: React.ReactNode; delta?: React.ReactNode }) {
  return (
    <div className="card min-w-0 p-4">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-1.5 truncate font-display text-[clamp(20px,5.4vw,30px)] font-bold leading-tight tabular-nums">{value}</div>
      <div className="mt-1 flex min-h-[16px] flex-wrap items-center gap-x-2 text-[11px] text-muted">{delta}{hint && <span>{hint}</span>}</div>
    </div>
  );
}

/** Linha de operação: ícone, nome, número e detalhe; com `to`, leva para a página de origem. */
function OpRow({ to, icon, label, value, detail, children }: { to?: string; icon: React.ReactNode; label: string; value: React.ReactNode; detail?: React.ReactNode; children?: React.ReactNode }) {
  const body = <>
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted" aria-hidden>{icon}</span>
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="font-semibold tabular-nums">{value}</span>
      </span>
      {detail && <span className="block text-[11px] text-muted">{detail}</span>}
      {children}
    </span>
  </>;
  return (
    <li>
      {to ? (
        <Link to={to} className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-surface-2">{body}<ChevronRight size={14} className="shrink-0 text-muted" aria-hidden /></Link>
      ) : <div className="flex items-center gap-3 px-3 py-2.5 pr-[2.15rem]">{body}</div>}
    </li>
  );
}

const TONE: Record<Reading['tone'], { icon: React.ReactNode; cls: string }> = {
  bom: { icon: <ArrowUpRight size={14} />, cls: 'text-success bg-success/10' },
  atencao: { icon: <AlertTriangle size={14} />, cls: 'text-orange bg-orange/10' },
  info: { icon: <Info size={14} />, cls: 'text-gold bg-gold-300/10' },
};

const KINDS: { value: ReportEntryKind; label: string; icon: React.ReactNode; placeholder: string }[] = [
  { value: 'conquista', label: 'Conquista', icon: <Trophy size={14} />, placeholder: 'Ex.: 5 matrículas fechadas na UNICIVE' },
  { value: 'destaque', label: 'Destaque', icon: <Star size={14} />, placeholder: 'Algo que merece destaque…' },
  { value: 'pendencia', label: 'Pendência', icon: <CalendarClock size={14} />, placeholder: 'O que ficou para depois…' },
  { value: 'prioridade', label: 'Prioridade', icon: <Sparkles size={14} />, placeholder: 'Prioridade da próxima semana…' },
  { value: 'anotacao', label: 'Anotação', icon: <NotebookPen size={14} />, placeholder: 'Contexto, aprendizado, lembrete…' },
];
const GROUP_TITLE: Record<ReportEntryKind, string> = {
  conquista: 'Conquistas', destaque: 'Destaques', pendencia: 'Pendências', prioridade: 'Prioridades da próxima semana', anotacao: 'Anotações',
};
const ORDER: ReportEntryKind[] = ['conquista', 'destaque', 'pendencia', 'prioridade', 'anotacao'];

/** Importar do ChatGPT (sem integração): copia o pedido, cola a resposta, grava tudo de uma vez. */
function ImportDialog({ open, onOpenChange, dateFor }: { open: boolean; onOpenChange: (o: boolean) => void; dateFor: (k: ReportEntryKind) => string }) {
  const col = useCollection('report_entries');
  const toast = useToast();
  const [raw, setRaw] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const { lines } = parseImport(raw);
  const count = (k: ReportEntryKind) => lines.filter((l) => l.kind === k).length;
  async function save() {
    setBusy(true);
    try {
      for (const l of lines) await col.create({ date: dateFor(l.kind), kind: l.kind, text: l.text, institution_id: null });
      toast(`${lines.length} ${lines.length === 1 ? 'registro importado' : 'registros importados'}.`); setRaw(''); onOpenChange(false);
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Importar do ChatGPT" description="Conte o dia ao ChatGPT e cole aqui a resposta."
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button disabled={!lines.length || busy} onClick={save}>Gravar {lines.length || ''} {lines.length === 1 ? 'registro' : 'registros'}</Button>
      </>}>
      <div className="space-y-3">
        <p className="text-sm"><b>1.</b> Copie o pedido, cole no ChatGPT e escreva (ou fale) o que aconteceu.</p>
        <Button variant="secondary" size="sm" onClick={() => navigator.clipboard.writeText(PASTE_PROMPT).then(() => toast('Pedido copiado. Cole no ChatGPT.'), () => toast('Não foi possível copiar.', 'erro'))}><Copy size={14} />Copiar pedido para o ChatGPT</Button>
        <label htmlFor="importar-chatgpt" className="block text-sm"><b>2.</b> Cole aqui a resposta dele:</label>
        <textarea id="importar-chatgpt" className="field min-h-[140px] text-sm" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={'Conquista: 12 matrículas na campanha de Natal\nPendência: retornar leads de sexta'} />
        {raw.trim() && (
          <p className="text-xs text-muted" aria-live="polite">
            {lines.length ? KINDS.filter((k) => count(k.value)).map((k) => `${count(k.value)} ${k.label.toLowerCase()}`).join(' · ') : 'Nenhuma linha reconhecida. Use o formato “Tipo: texto”.'}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** Diário de bordo: um campo só, com o tipo escolhido acima. */
function Logbook({ s, r, today }: { s: Summary; r: Range; today: string }) {
  const col = useCollection('report_entries');
  const toast = useToast();
  const [kind, setKind] = React.useState<ReportEntryKind>('conquista');
  const [text, setText] = React.useState('');
  const k = KINDS.find((x) => x.value === kind)!;
  const nextMon = nextMondayAfter(r, today);
  // Entradas novas: no dia escolhido; em períodos maiores, hoje (ou o último dia do período, se já passou).
  const dateFor = (k: ReportEntryKind) => (k === 'prioridade' ? nextMon : r.kind === 'dia' ? r.start : today < r.start ? r.start : today > r.end ? r.end : today);
  const date = dateFor(kind);
  const [importing, setImporting] = React.useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const v = text.trim(); if (!v) return;
    try { await col.create({ date, kind, text: v, institution_id: null }); setText(''); toast('Registrado no diário de bordo.'); } catch (er) { toast((er as Error).message, 'erro'); }
  }
  const groups = ORDER.filter((g) => s.entries[g].length);
  return (
    <Card>
      <CardHeader title="Diário de bordo" icon={<BookOpen size={16} />} subtitle={kind === 'prioridade' ? `Vale para a semana de ${fmtDate(nextMon)}` : `Novos registros em ${fmtDate(date)}`}
        action={<div className="flex gap-1"><Button variant="secondary" size="sm" onClick={openDiarioChat}><MessageSquare size={14} />Conversar</Button><Button variant="ghost" size="icon" onClick={() => setImporting(true)} aria-label="Importar do ChatGPT" title="Importar do ChatGPT"><ClipboardPaste size={14} /></Button></div>} />
      <ImportDialog open={importing} onOpenChange={setImporting} dateFor={dateFor} />
      <div className="space-y-4 p-5 pt-4">
        <form onSubmit={add} className="space-y-2">
          <div role="radiogroup" aria-label="Tipo de registro" className="flex flex-wrap gap-1.5">
            {KINDS.map((o) => (
              <button key={o.value} type="button" role="radio" aria-checked={kind === o.value} onClick={() => setKind(o.value)}
                className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
                  kind === o.value ? 'border-gold-300/60 bg-gold-300/10 text-fg' : 'border-border/70 text-muted hover:text-fg')}>
                {o.icon}{o.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <label htmlFor="diario-bordo" className="sr-only">Texto do registro ({k.label.toLowerCase()})</label>
            <input id="diario-bordo" className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder={k.placeholder} maxLength={4000} />
            <Button type="submit" size="icon" className="h-10 w-10 shrink-0" aria-label={`Registrar ${k.label.toLowerCase()}`}><Plus size={16} /></Button>
          </div>
        </form>
        {groups.length === 0 ? (
          <p className="text-sm text-muted">Nada registrado neste período.</p>
        ) : groups.map((g) => (
          <section key={g} aria-label={GROUP_TITLE[g]}>
            <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{KINDS.find((x) => x.value === g)!.icon}{GROUP_TITLE[g]}</h3>
            <ul className="space-y-1.5 text-sm">
              {s.entries[g].map((en: ReportEntry) => (
                <li key={en.id} className="panel flex items-start gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{en.text}</span>
                  {r.kind !== 'dia' && g !== 'prioridade' && <span className="shrink-0 text-xs text-muted">{fmtDate(en.date).slice(0, 5)}</span>}
                  <button type="button" className="text-muted hover:text-danger" aria-label={`Excluir: ${en.text}`} onClick={() => col.remove(en.id).catch((er) => toast(er.message, 'erro'))}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Card>
  );
}

/** Menu "Exportar" (select nativo por cima do botão: abre a lista do sistema no celular). */
function ExportMenu({ onPick, disabled }: { onPick: (v: 'pdf' | 'csv') => void; disabled?: boolean }) {
  return (
    <label className={cn('relative inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 text-sm font-semibold transition hover:bg-surface-3 focus-within:outline focus-within:outline-2 focus-within:outline-gold-300/60', disabled && 'pointer-events-none opacity-50')}>
      <Download size={16} aria-hidden />Exportar
      <select aria-label="Exportar relatório" className="absolute inset-0 cursor-pointer opacity-0" value="" disabled={disabled} onChange={(e) => onPick(e.target.value as 'pdf' | 'csv')}>
        <option value="" disabled>Exportar</option>
        <option value="pdf">PDF</option>
        <option value="csv">Planilha (CSV)</option>
      </select>
    </label>
  );
}

export default function Relatorios() {
  const now = useNow();
  const { matches, scope } = useScope();
  const { byId } = useInstitutions();
  const toast = useToast();
  const [view, setView] = React.useState<'resumo' | 'time'>('resumo');
  const [kind, setKind] = React.useState<PeriodKind>('mes');
  const [date, setDate] = React.useState(now.date);

  const cols = {
    person_metrics: useCollection('person_metrics'), person_calls: useCollection('person_calls'), call_goals: useCollection('call_goals'),
    dispatches: useCollection('dispatches'), dispatch_budgets: useCollection('dispatch_budgets'),
    meetings: useCollection('meetings'), trainings: useCollection('trainings'), feedbacks: useCollection('feedbacks'), interviews: useCollection('interviews'),
    routine_blocks: useCollection('routine_blocks'), report_entries: useCollection('report_entries'),
  };
  const loading = Object.values(cols).some((c) => !c.loaded);
  const { cur, prev } = periodRanges(kind, date);
  const match = (id: string | null) => matches(id);
  const data = {
    person_metrics: cols.person_metrics.items, person_calls: cols.person_calls.items, call_goals: cols.call_goals.items,
    dispatches: cols.dispatches.items, dispatch_budgets: cols.dispatch_budgets.items,
    meetings: cols.meetings.items, trainings: cols.trainings.items, feedbacks: cols.feedbacks.items, interviews: cols.interviews.items,
    routine_blocks: cols.routine_blocks.items, report_entries: cols.report_entries.error ? [] : cols.report_entries.items,
  };
  const s = loading ? null : buildSummary(data, cur, now.date, match);
  const p = loading ? null : buildSummary(data, prev, now.date, match);
  const read = s && p ? readings(s, p, cur) : [];
  const scopeLabel = scope === 'all' ? 'Todas as instituições' : scope === 'none' ? 'Sem instituição' : byId[scope]?.name ?? '';
  const isCurrent = periodRanges(kind, now.date).cur.start === cur.start;
  const partialSales = !cur.monthly && !!s?.sales;

  async function copy() {
    if (!s) return;
    const text = whatsappText(s, read, cur, scopeLabel);
    try {
      if (navigator.share && /Mobi|Android|iPhone/i.test(navigator.userAgent)) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); toast('Resumo copiado. É só colar no WhatsApp.');
    } catch (e) { if ((e as Error).name !== 'AbortError') toast('Não foi possível copiar.', 'erro'); }
  }
  function exportAs(v: 'pdf' | 'csv') {
    if (!s) return;
    const rows = summaryRows(s, read);
    const title = 'Relatório comercial — Central de Comando Comercial';
    const sub = `${cur.label} · ${scopeLabel}`;
    const file = `relatorio-${kind}-${cur.start}`;
    if (v === 'csv') { download(`${file}.csv`, toCSV(rows, `${title} · ${sub}`), 'text/csv;charset=utf-8'); toast('Planilha exportada.'); return; }
    toPDF(rows, title, `${sub} · gerado em ${fmtDate(now.date)} ${now.time}`, `${file}.pdf`, SUMMARY_SECTIONS).then(() => toast('PDF exportado.')).catch((e) => toast(e.message, 'erro'));
  }

  const callsPct = s?.calls.goal && s.calls.done != null ? (s.calls.done / s.calls.goal) * 100 : null;
  const budgetPct = s?.dispatch.budget && s.dispatch.spent != null ? (s.dispatch.spent / s.dispatch.budget) * 100 : null;

  return (
    <div>
      <PageHeader title="Relatórios" eyebrow="Estratégia" subtitle={view === 'time' ? `Médias de 3, 6 e 12 meses por pessoa · ${scopeLabel}` : `${cur.label} · ${scopeLabel}`}
        actions={<>
          <Segmented label="Visão" value={view} onChange={setView} options={[{ value: 'resumo', label: 'Resumo' }, { value: 'time', label: 'Time' }]} />
          {view === 'resumo' && <>
            <Button variant="secondary" disabled={!s} onClick={copy}><Copy size={16} />Copiar resumo</Button>
            <ExportMenu disabled={!s} onPick={exportAs} />
          </>}
        </>} />

      {view === 'time' ? <>
        <p className="mb-4 text-sm text-muted">Números mês a mês de cada pessoa ficam em <Link className="font-medium text-gold underline-offset-2 hover:underline" to="/equipes?aba=numeros">Equipes › Números</Link>.</p>
        <TeamAverages />
      </> : <>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <Segmented label="Período (M = meses)" value={kind} onChange={(k) => setKind(k)} options={PERIODS} />
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Período anterior" onClick={() => setDate(shiftPeriod(kind, date, -1))}><ChevronLeft size={18} /></Button>
            <span className="min-w-[7.5rem] text-center text-sm font-semibold first-letter:uppercase" aria-live="polite">{cur.label}</span>
            <Button variant="ghost" size="icon" aria-label="Próximo período" disabled={isCurrent} onClick={() => setDate(shiftPeriod(kind, date, 1))}><ChevronRight size={18} /></Button>
            {!isCurrent && <Button variant="ghost" size="sm" onClick={() => setDate(now.date)}>Atual</Button>}
          </div>
        </div>

        {cols.report_entries.error && (
          <p role="alert" className="mb-5 flex items-start gap-2 rounded-xl border border-orange/30 bg-orange/5 p-3 text-xs">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-orange" />
            <span>Diário de bordo indisponível: {cols.report_entries.error}</span>
          </p>
        )}

        {!s || !p ? <Loading /> : (
          <div className="space-y-6">
            <Card>
              <CardHeader title="Leitura do período" icon={<Sparkles size={16} />} subtitle={`Comparado com ${prev.label}${cur.end >= now.date && cur.start <= now.date ? ' · período em andamento' : ''}`} />
              <div className="p-5 pt-4">
                {read.length === 0 ? <p className="text-sm text-muted">Sem variações relevantes para comentar neste período.</p> : (
                  <ul className="space-y-2">
                    {read.map((x, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-sm">
                        <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', TONE[x.tone].cls)} aria-hidden>{TONE[x.tone].icon}</span>
                        <span>{x.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>

            <section aria-label="Vendas">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
                <h2 className="text-sm font-semibold">Vendas</h2>
                {partialSales && <span className="text-[11px] text-muted">lançadas por mês · mostrando {cur.months[0] && periodRanges('mes', `${cur.months[0]}-01`).cur.label}</span>}
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi label="Faturamento" value={s.sales?.sum.revenue != null ? fmtBRL(s.sales.sum.revenue) : DASH} delta={<Delta cur={s.sales?.sum.revenue} prev={p.sales?.sum.revenue} />} />
                <Kpi label="Vendas" value={s.sales ? int(s.sales.sum.sales) : DASH} hint={s.sales ? `de ${int(s.sales.sum.leads)} leads` : undefined} delta={<Delta cur={s.sales?.sum.sales} prev={p.sales?.sum.sales} />} />
                <Kpi label="Conversão" value={s.sales?.conversion != null ? fmtPct(s.sales.conversion) : DASH} delta={<Delta pp cur={s.sales?.conversion} prev={p.sales?.conversion} />} />
                <Kpi label="Ticket médio" value={s.sales?.ticket != null ? fmtBRL(s.sales.ticket) : DASH} delta={<Delta cur={s.sales?.ticket} prev={p.sales?.ticket} />} />
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
              <Card>
                <CardHeader title="Operação" icon={<Timer size={16} />} subtitle="Toque para abrir a página de origem" />
                <ul className="p-2 pb-3">
                  <OpRow to="/equipes?aba=ligacoes" icon={<Phone size={16} />} label="Ligações" value={s.calls.done != null ? int(s.calls.done) : DASH}
                    detail={s.calls.goal ? `meta ${int(s.calls.goal)}` : cur.monthly ? 'sem meta definida' : 'meta é mensal'}>
                    {callsPct != null && <Progress className="mt-1.5 h-1.5" value={callsPct} label="Ligações vs meta" />}
                  </OpRow>
                  <OpRow to="/disparos" icon={<Send size={16} />} label="Disparos" value={s.dispatch.leads != null ? `${int(s.dispatch.leads)} leads` : DASH}
                    detail={s.dispatch.spent != null ? `${fmtBRL(s.dispatch.spent)}${s.dispatch.budget ? ` de ${fmtBRL(s.dispatch.budget)}` : ''}` : undefined}>
                    {budgetPct != null && <Progress className="mt-1.5 h-1.5" budget over={budgetPct > 100} value={budgetPct} label="Gasto vs orçamento" />}
                  </OpRow>
                  <OpRow to="/reunioes" icon={<Users size={16} />} label="Reuniões" value={s.meetings.count || DASH}
                    detail={s.meetings.count ? <>{s.meetings.actionsOpen} ações abertas{s.meetings.actionsLate ? <> · <span className="text-orange">{s.meetings.actionsLate} atrasadas</span></> : null}</> : undefined} />
                  <OpRow to="/treinamentos" icon={<GraduationCap size={16} />} label="Treinamentos" value={s.trainings.count || DASH} detail={s.trainings.count ? `${s.trainings.present} presenças` : undefined} />
                  <OpRow to="/equipes?aba=feedbacks" icon={<MessageSquare size={16} />} label="Feedbacks" value={s.feedbacks || DASH} />
                  <OpRow icon={<UserSearch size={16} />} label="Entrevistas" value={s.interviews || DASH} />
                  <OpRow to="/rotina" icon={<Timer size={16} />} label="Rotina concluída" value={s.routine ? fmtDuration(s.routine.doneMin) : DASH}
                    detail={s.routine ? `de ${fmtDuration(s.routine.plannedMin)} planejadas` : undefined} />
                </ul>
              </Card>
              <Logbook s={s} r={cur} today={now.date} />
            </div>
          </div>
        )}
      </>}
    </div>
  );
}
