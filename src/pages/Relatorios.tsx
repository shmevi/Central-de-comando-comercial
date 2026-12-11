import * as React from 'react';
import { AlertTriangle, CalendarClock, FileDown, FileSpreadsheet, NotebookPen, Plus, Sparkles, Star, Timer, Trash2, Trophy } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useCollection } from '@/data/store';
import { useNow, useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { PageHeader, Segmented, Loading, Card, CardHeader, Stat } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { DateNav } from '@/components/ui/date-nav';
import { addDays, fmtDate, fmtDuration, fmtLongDate } from '@/lib/time';
import {
  buildDaily, buildWeekly, dailyRows, weeklyRows, download, toCSV, toPDF, weeklySeries, DAILY_SECTIONS, WEEKLY_SECTIONS,
} from '@/features/reports/build';
import type { ReportEntry, ReportEntryKind } from '@/domain/types';
import { TeamAverages } from '@/features/reports/TeamAverages';
import { cn } from '@/lib/utils';

/** Entradas manuais (conquistas, destaques, pendências, prioridades), gravadas em report_entries. */
function EntryList({ entries, kind, date, label, placeholder, readOnlyDates }: {
  entries: ReportEntry[]; kind: ReportEntryKind; date: string; label: string; placeholder: string; readOnlyDates?: boolean;
}) {
  const col = useCollection('report_entries');
  const toast = useToast();
  const [text, setText] = React.useState('');
  const id = `entrada-${kind}`;
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const v = text.trim(); if (!v) return;
    try { await col.create({ date, kind, text: v, institution_id: null }); setText(''); toast('Registrado.'); } catch (er) { toast((er as Error).message, 'erro'); }
  }
  return (
    <div className="space-y-2">
      {entries.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {entries.map((en) => (
            <li key={en.id} className="panel flex items-start gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{en.text}</span>
              {readOnlyDates && <span className="text-xs text-muted">{fmtDate(en.date)}</span>}
              <button type="button" className="text-muted hover:text-danger" aria-label={`Excluir: ${en.text}`} onClick={() => col.remove(en.id).catch((er) => toast(er.message, 'erro'))}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex gap-2">
        <label htmlFor={id} className="sr-only">{label}</label>
        <input id={id} className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={4000} />
        <Button type="submit" variant="secondary" size="icon" className="h-10 w-10 shrink-0" aria-label={label}><Plus size={16} /></Button>
      </form>
    </div>
  );
}

/** Anotação final do dia: um texto por dia (cria, atualiza ou apaga se ficar vazio). */
function FinalNote({ date, current }: { date: string; current: ReportEntry | null }) {
  const col = useCollection('report_entries');
  const toast = useToast();
  const [text, setText] = React.useState(current?.text ?? '');
  React.useEffect(() => { setText(current?.text ?? ''); }, [current?.id, current?.text, date]);
  const dirty = text.trim() !== (current?.text ?? '');
  async function save() {
    const v = text.trim();
    try {
      if (current && !v) await col.remove(current.id);
      else if (current) await col.update(current.id, { text: v });
      else if (v) await col.create({ date, kind: 'anotacao', text: v, institution_id: null });
      toast('Anotação final salva.');
    } catch (er) { toast((er as Error).message, 'erro'); }
  }
  return (
    <div className="space-y-2">
      <label htmlFor="anotacao-final" className="sr-only">Anotação final do dia</label>
      <textarea id="anotacao-final" className="field min-h-[96px]" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Como foi o dia? Aprendizados, contexto para amanhã…" />
      <div className="flex justify-end"><Button size="sm" variant="secondary" disabled={!dirty} onClick={save}>Salvar anotação</Button></div>
    </div>
  );
}

function Section({ title, icon, children, subtitle, className }: { title: string; icon: React.ReactNode; children: React.ReactNode; subtitle?: string; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader title={title} icon={icon} subtitle={subtitle} />
      <div className="p-5 pt-4">{children}</div>
    </Card>
  );
}

function RoutineChart({ date, blocks }: { date: string; blocks: Parameters<typeof weeklySeries>[1] }) {
  const series = weeklySeries(date, blocks);
  return (
    <Section title="Horas de rotina concluídas" icon={<Timer size={16} />} subtitle="Dias sem rotina gerada aparecem como “não preenchido”">
      <div className="h-48" role="img" aria-label={`Horas concluídas por dia: ${series.map((s) => `${s.label} ${s.hours ?? 'não preenchido'}`).join(', ')}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={series} margin={{ top: 8, right: 4, left: -20, bottom: 0 }} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke="rgb(var(--border))" strokeDasharray="0" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--muted))', fontSize: 12 }} />
            <YAxis tickLine={false} axisLine={false} tick={{ fill: 'rgb(var(--muted))', fontSize: 12 }} allowDecimals={false} domain={[0, 9]} />
            <Tooltip cursor={{ fill: 'rgb(var(--surface-2))' }} contentStyle={{ background: 'rgb(var(--surface-2))', border: '1px solid rgb(var(--border))', borderRadius: 10, color: 'rgb(var(--fg))', fontSize: 12 }}
              formatter={(v: unknown) => [v == null ? 'Não preenchido' : `${String(v).replace('.', ',')} h`, 'Concluído']} labelFormatter={(l) => `Dia ${l}`} />
            <Bar dataKey="hours" fill="rgb(var(--chart-1))" radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="mt-3 w-full text-xs">
        <caption className="sr-only">Tabela de horas concluídas</caption>
        <thead><tr className="text-muted"><th className="text-left font-normal">Dia</th><th className="text-right font-normal">Horas</th></tr></thead>
        <tbody>{series.map((s) => <tr key={s.date}><td>{s.label}</td><td className={cn('text-right tabular-nums', s.hours == null && 'italic text-orange')}>{s.hours == null ? 'Não preenchido' : `${String(s.hours).replace('.', ',')} h`}</td></tr>)}</tbody>
      </table>
    </Section>
  );
}

export default function Relatorios() {
  const now = useNow();
  const { matches, scope } = useScope();
  const { byId } = useInstitutions();
  const toast = useToast();
  const [kind, setKind] = React.useState<'diario' | 'semanal' | 'time'>('diario');
  const [date, setDate] = React.useState(now.date);
  const routine = useCollection('routine_blocks'); const notes = useCollection('notes'); const entries = useCollection('report_entries');
  const loading = [routine, notes, entries].some((c) => !c.loaded);
  const data = { routine_blocks: routine.items, notes: notes.items, report_entries: entries.error ? [] : entries.items };
  const match = (id: string | null) => matches(id);
  const daily = loading ? null : buildDaily(date, data, now.date, now.time, match);
  const weekly = loading ? null : buildWeekly(date, data, match);
  const rows = kind === 'diario' ? (daily ? dailyRows(daily) : []) : (weekly ? weeklyRows(weekly) : []);
  const scopeLabel = scope === 'all' ? 'Todas as instituições' : scope === 'none' ? 'Sem instituição' : byId[scope]?.name ?? '';
  const period = kind === 'time' ? 'Médias de 3, 6 e 12 meses por pessoa' : kind === 'diario' ? fmtDate(date) : weekly ? `${fmtDate(weekly.start)} a ${fmtDate(weekly.end)}` : '';
  const title = `Relatório ${kind === 'diario' ? 'diário' : 'semanal'} — Central de Comando Comercial`;
  const fileBase = `relatorio-${kind}-${kind === 'diario' ? date : weekly?.start ?? date}`;
  // Conquistas da semana são registradas no dia selecionado (sem passar de hoje).
  const weeklyEntryDate = weekly ? (now.date < weekly.end ? (now.date > weekly.start ? now.date : weekly.start) : weekly.end) : date;

  return (
    <div>
      <PageHeader title="Relatórios" eyebrow="Estratégia" subtitle={`${period} · ${scopeLabel}`}
        actions={<>
          <Segmented label="Tipo" value={kind} onChange={setKind} options={[{ value: 'diario', label: 'Diário' }, { value: 'semanal', label: 'Semanal' }, { value: 'time', label: 'Time' }]} />
          {kind !== 'time' && <><Button variant="secondary" disabled={loading} onClick={() => { download(`${fileBase}.csv`, toCSV(rows, `${title} · ${period} · ${scopeLabel}`), 'text/csv;charset=utf-8'); toast('CSV exportado.'); }}><FileSpreadsheet size={16} />CSV</Button>
          <Button disabled={loading} onClick={() => toPDF(rows, title, `${period} · ${scopeLabel} · gerado em ${fmtDate(now.date)} ${now.time}`, `${fileBase}.pdf`, kind === 'diario' ? DAILY_SECTIONS : WEEKLY_SECTIONS).then(() => toast('PDF exportado.')).catch((e) => toast(e.message, 'erro'))}><FileDown size={16} />PDF</Button></>}
        </>} />
      {kind === 'time' ? <TeamAverages /> : <>
      <DateNav date={date} today={now.date} onChange={setDate} onPrev={() => setDate(addDays(date, kind === 'diario' ? -1 : -7))} onNext={() => setDate(addDays(date, kind === 'diario' ? 1 : 7))}>
        <span className="text-xs text-muted">{kind === 'diario' && fmtLongDate(date)}</span>
      </DateNav>
      {entries.error && (
        <p role="alert" className="mb-5 flex items-start gap-2 rounded-xl border border-orange/30 bg-orange/5 p-3 text-xs">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-orange" />
          <span>Conquistas, destaques e anotações manuais indisponíveis: {entries.error}</span>
        </p>
      )}

      {loading || !daily || !weekly ? <Loading /> : kind === 'diario' ? (
        <div className="space-y-6">
          <section aria-label="Resumo do dia" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat label="Rotina concluída" value={daily.summary.rotinaConcluidaMin == null ? <span className="text-base font-medium italic text-orange">Não preenchido</span> : fmtDuration(daily.summary.rotinaConcluidaMin)}
              icon={<Timer size={16} />} hint={daily.summary.rotinaPlanejadaMin == null ? 'Rotina não gerada' : `de ${fmtDuration(daily.summary.rotinaPlanejadaMin)} planejadas`} />
            <Stat label="Blocos sem status" value={daily.summary.blocosSemStatus ?? <span className="text-base font-medium italic text-orange">Não preenchido</span>} icon={<AlertTriangle size={16} />} tone={daily.summary.blocosSemStatus ? 'orange' : 'neutral'} hint="Blocos já encerrados" />
            <Stat label="Conquistas" value={daily.summary.conquistas} icon={<Trophy size={16} />} tone={daily.summary.conquistas ? 'gold' : 'neutral'} />
          </section>
          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <Section title="Conquistas do dia" icon={<Trophy size={16} />} subtitle="Registre resultados que merecem ficar no histórico">
              <EntryList entries={daily.conquistas} kind="conquista" date={date} label="Registrar conquista" placeholder="Ex.: 5 matrículas fechadas na UNICIVE" />
            </Section>
            <Section title="Destaques" icon={<Star size={16} />}>
              <EntryList entries={daily.destaques} kind="destaque" date={date} label="Registrar destaque" placeholder="Destaque do dia…" />
            </Section>
            <Section title="Pendências para amanhã" icon={<CalendarClock size={16} />}>
              <EntryList entries={daily.pendencias} kind="pendencia" date={date} label="Registrar pendência" placeholder="Pendência para amanhã…" />
            </Section>
            <Section title="Anotação final" icon={<NotebookPen size={16} />} subtitle={daily.notasRapidas.length ? `${daily.notasRapidas.length} anotação(ões) rápida(s) neste dia` : undefined}>
              <FinalNote date={date} current={daily.anotacao} />
            </Section>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <section aria-label="Resumo da semana" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat label="Rotina concluída" value={weekly.summary.rotinaConcluidaMin == null ? <span className="text-base font-medium italic text-orange">Não preenchido</span> : fmtDuration(weekly.summary.rotinaConcluidaMin)} icon={<Timer size={16} />} />
            <Stat label="Conquistas" value={weekly.summary.conquistas} icon={<Trophy size={16} />} tone={weekly.summary.conquistas ? 'gold' : 'neutral'} />
            <Stat label="Prioridades definidas" value={weekly.summary.prioridades} icon={<Sparkles size={16} />} hint={`Semana de ${fmtDate(weekly.nextMonday)}`} />
          </section>
          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <Section title="Conquistas" icon={<Trophy size={16} />} subtitle={`Novas entradas são registradas em ${fmtDate(weeklyEntryDate)}`}>
              <EntryList entries={weekly.conquistas} kind="conquista" date={weeklyEntryDate} label="Registrar conquista da semana" placeholder="Conquista da semana…" readOnlyDates />
            </Section>
            <Section title="Prioridades da próxima semana" icon={<Sparkles size={16} />} subtitle={`Semana de ${fmtDate(weekly.nextMonday)}`}>
              <EntryList entries={weekly.prioridades} kind="prioridade" date={weekly.nextMonday} label="Registrar prioridade da próxima semana" placeholder="Prioridade para a próxima semana…" />
            </Section>
            <RoutineChart date={date} blocks={routine.items} />
          </div>
        </div>
      )}
      </>}
    </div>
  );
}
