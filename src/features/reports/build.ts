import type { EntityMap, ReportEntry, ReportEntryKind } from '@/domain/types';
import { addDays, fmtDate, fmtDuration, startOfWeek, toMin, weekDates } from '@/lib/time';

/** Linha para exportação (CSV/PDF), agrupada por seção. `value: null` = campo não preenchido (≠ zero). */
export type Row = { section: string; item: string; detail?: string; value?: number | string | null };

type Data = { routine_blocks: EntityMap['routine_blocks'][]; notes: EntityMap['notes'][]; report_entries: ReportEntry[] };
type Match = (id: string | null) => boolean;

const entriesOf = (entries: ReportEntry[], kind: ReportEntryKind, inDates: (d: string) => boolean, match: Match) =>
  entries.filter((e) => e.kind === kind && inDates(e.date) && (!e.institution_id || match(e.institution_id)))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

export interface DailyReport {
  date: string;
  summary: {
    /** null = rotina não gerada no dia (não preenchido, diferente de zero) */
    rotinaConcluidaMin: number | null; rotinaPlanejadaMin: number | null; blocosSemStatus: number | null;
    conquistas: number;
  };
  conquistas: ReportEntry[];
  destaques: ReportEntry[];
  pendencias: ReportEntry[];
  anotacao: ReportEntry | null;
  notasRapidas: EntityMap['notes'][];
}

export function buildDaily(date: string, data: Data, today: string, nowTime: string, match: Match): DailyReport {
  // Rotina é pessoal: não filtrada por instituição.
  const blocks = data.routine_blocks.filter((b) => b.date === date && !b.is_break);
  const generated = data.routine_blocks.some((b) => b.date === date);
  const elapsed = blocks.filter((b) => b.date < today || (b.date === today && toMin(b.end) <= toMin(nowTime)));
  const mins = (bs: typeof blocks) => bs.reduce((s, b) => s + toMin(b.end) - toMin(b.start), 0);
  const inDay = (d: string) => d === date;
  const anot = entriesOf(data.report_entries, 'anotacao', inDay, match);
  const conquistas = entriesOf(data.report_entries, 'conquista', inDay, match);
  return {
    date,
    summary: {
      rotinaConcluidaMin: generated ? mins(blocks.filter((b) => b.status === 'concluido')) : null,
      rotinaPlanejadaMin: generated ? mins(blocks) : null,
      blocosSemStatus: generated ? elapsed.filter((b) => b.status === 'planejado' || b.status === 'em_andamento').length : null,
      conquistas: conquistas.length,
    },
    conquistas,
    destaques: entriesOf(data.report_entries, 'destaque', inDay, match),
    pendencias: entriesOf(data.report_entries, 'pendencia', inDay, match),
    anotacao: anot.length ? anot[anot.length - 1] : null,
    notasRapidas: data.notes.filter((n) => n.date === date),
  };
}

export interface WeeklyReport {
  start: string; end: string; nextMonday: string;
  summary: { conquistas: number; rotinaConcluidaMin: number | null; prioridades: number };
  conquistas: ReportEntry[]; prioridades: ReportEntry[];
}

export function buildWeekly(date: string, data: Data, match: Match): WeeklyReport {
  const days = weekDates(date, 7); // seg–dom
  const start = days[0], end = days[6];
  const nextMonday = addDays(startOfWeek(date), 7);
  const inWeek = (d: string | null) => !!d && d >= start && d <= end;
  const blocks = data.routine_blocks.filter((b) => inWeek(b.date) && !b.is_break);
  const conquistas = entriesOf(data.report_entries, 'conquista', (d) => inWeek(d), match);
  const prioridades = entriesOf(data.report_entries, 'prioridade', (d) => d === nextMonday, match);
  return {
    start, end, nextMonday,
    summary: {
      conquistas: conquistas.length,
      rotinaConcluidaMin: blocks.length ? blocks.filter((b) => b.status === 'concluido').reduce((s, b) => s + toMin(b.end) - toMin(b.start), 0) : null,
      prioridades: prioridades.length,
    },
    conquistas, prioridades,
  };
}

const durOrNull = (m: number | null) => (m == null ? null : fmtDuration(m));

export function dailyRows(r: DailyReport): Row[] {
  const rows: Row[] = [];
  const s = r.summary;
  rows.push({ section: 'Resumo do dia', item: 'Rotina concluída', value: durOrNull(s.rotinaConcluidaMin), detail: s.rotinaPlanejadaMin == null ? 'Rotina não gerada' : `de ${fmtDuration(s.rotinaPlanejadaMin)} planejadas` });
  rows.push({ section: 'Resumo do dia', item: 'Blocos encerrados sem status', value: s.blocosSemStatus });
  rows.push({ section: 'Resumo do dia', item: 'Conquistas registradas', value: s.conquistas });
  r.conquistas.forEach((e) => rows.push({ section: 'Conquistas do dia', item: e.text }));
  r.destaques.forEach((e) => rows.push({ section: 'Destaques', item: e.text }));
  r.pendencias.forEach((e) => rows.push({ section: 'Pendências para amanhã', item: e.text }));
  rows.push({ section: 'Anotação final', item: 'Anotação', value: r.anotacao?.text ?? null });
  return rows;
}

export function weeklyRows(r: WeeklyReport): Row[] {
  const rows: Row[] = [];
  const s = r.summary;
  rows.push({ section: 'Resumo da semana', item: 'Rotina concluída', value: durOrNull(s.rotinaConcluidaMin) });
  rows.push({ section: 'Resumo da semana', item: 'Conquistas registradas', value: s.conquistas });
  r.conquistas.forEach((e) => rows.push({ section: 'Conquistas', item: e.text, detail: fmtDate(e.date) }));
  r.prioridades.forEach((e) => rows.push({ section: 'Prioridades da próxima semana', item: e.text }));
  return rows;
}

export function weeklySeries(date: string, blocks: EntityMap['routine_blocks'][]) {
  return weekDates(date, 5).map((d) => {
    const bs = blocks.filter((b) => b.date === d && !b.is_break);
    const done = bs.filter((b) => b.status === 'concluido').reduce((s, b) => s + toMin(b.end) - toMin(b.start), 0);
    return { date: d, label: fmtDate(d).slice(0, 5), hours: bs.length ? Math.round((done / 60) * 10) / 10 : null };
  });
}

export const displayValue = (v: Row['value']) => (v === undefined ? '' : v == null ? 'Não preenchido' : String(v));

/** Evita injeção de fórmula ao abrir no Excel/Sheets (célula começando com = + - @ tab ou CR). */
export const csvSafe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

export function toCSV(rows: Row[], title: string): string {
  const esc = (s: string) => `"${csvSafe(s).replace(/"/g, '""')}"`;
  const lines = [[title], ['Seção', 'Item', 'Valor', 'Detalhe'], ...rows.map((r) => [r.section, r.item, displayValue(r.value), r.detail ?? ''])];
  return '﻿' + lines.map((l) => l.map((c) => esc(String(c))).join(';')).join('\r\n');
}

export function download(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** PDF organizado: uma tabela por seção, com título da seção. Seções vazias aparecem como "Nada registrado". */
export async function toPDF(rows: Row[], title: string, subtitle: string, fileName: string, sectionOrder: string[]) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(20); doc.text(title.toUpperCase(), 40, 50);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90); doc.text(subtitle, 40, 68);
  let y = 92;
  for (const section of sectionOrder) {
    const rs = rows.filter((r) => r.section === section);
    if (y > doc.internal.pageSize.getHeight() - 80) { doc.addPage(); y = 50; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(140, 107, 46); doc.text(section, 40, y);
    autoTable(doc, {
      startY: y + 6, head: [['Item', 'Valor', 'Detalhe']],
      body: rs.length ? rs.map((r) => [r.item, displayValue(r.value), r.detail ?? '']) : [['Nada registrado', '', '']],
      headStyles: { fillColor: [36, 36, 41], textColor: [243, 239, 230] }, styles: { fontSize: 9, cellPadding: 4 },
      columnStyles: { 0: { cellWidth: 250 }, 1: { cellWidth: 90 } }, margin: { left: 40, right: 40 },
      didParseCell: (h) => { if (h.section === 'body' && h.column.index === 1 && h.cell.raw === 'Não preenchido') h.cell.styles.textColor = [178, 88, 10]; },
    });
    y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY) + 24;
  }
  doc.setFontSize(8); doc.setTextColor(120);
  doc.text('“Não preenchido” indica ausência de registro — não equivale a zero.', 40, doc.internal.pageSize.getHeight() - 30);
  doc.save(fileName);
}

export const DAILY_SECTIONS = ['Resumo do dia', 'Conquistas do dia', 'Destaques', 'Pendências para amanhã', 'Anotação final'];
export const WEEKLY_SECTIONS = ['Resumo da semana', 'Conquistas', 'Prioridades da próxima semana'];
