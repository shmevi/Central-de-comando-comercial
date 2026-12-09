import { describe, it, expect } from 'vitest';
import { buildDaily, buildWeekly, csvSafe, dailyRows, displayValue, toCSV, weeklyRows } from './build';
import type { ReportEntry } from '@/domain/types';

const empty = { routine_blocks: [], notes: [], report_entries: [] as ReportEntry[] };
const entry = (p: Partial<ReportEntry>): ReportEntry => ({ id: Math.random().toString(36).slice(2), created_at: '2026-11-05T20:00:00Z', updated_at: '', date: '2026-11-05', kind: 'conquista', text: 'x', institution_id: null, ...p });
const block = (p: Partial<{ date: string; status: 'concluido' | 'planejado' }>) => ({ id: Math.random().toString(36).slice(2), created_at: '', updated_at: '', date: '2026-11-05', start: '12:12', end: '13:00', title: 'X', category: '', status: 'concluido' as const, notes: '', is_break: false, break_exception: false, break_exception_reason: '', institution_id: null, ...p });

describe('relatório diário', () => {
  it('diferencia não preenchido de zero', () => {
    const r = buildDaily('2026-11-05', empty, '2026-11-05', '15:00', () => true);
    expect(r.summary.rotinaConcluidaMin).toBeNull();
    expect(r.summary.conquistas).toBe(0);
    const rows = dailyRows(r);
    expect(displayValue(rows.find((x) => x.item === 'Rotina concluída')!.value)).toBe('Não preenchido');
    expect(displayValue(rows.find((x) => x.item === 'Anotação')!.value)).toBe('Não preenchido');
    expect(displayValue(0)).toBe('0');
  });
  it('rotina não some ao filtrar por instituição', () => {
    const r = buildDaily('2026-11-05', { ...empty, routine_blocks: [block({})] }, '2026-11-05', '15:00', (id) => id === 'inst-x');
    expect(r.summary.rotinaConcluidaMin).toBe(48);
  });
  it('conquistas, destaques, pendências e anotação final', () => {
    const report_entries = [entry({ kind: 'conquista', text: 'Bati a meta' }), entry({ kind: 'destaque', text: 'Destaque' }), entry({ kind: 'pendencia', text: 'Ligar amanhã' }),
      entry({ kind: 'anotacao', text: 'Fim do dia' }), entry({ kind: 'conquista', text: 'De ontem', date: '2026-11-04' })];
    const r = buildDaily('2026-11-05', { ...empty, report_entries }, '2026-11-05', '15:00', () => true);
    expect(r.conquistas.map((e) => e.text)).toEqual(['Bati a meta']);
    expect(r.destaques.map((e) => e.text)).toEqual(['Destaque']);
    expect(r.pendencias.map((e) => e.text)).toEqual(['Ligar amanhã']);
    expect(r.anotacao?.text).toBe('Fim do dia');
    expect(dailyRows(r).some((x) => x.section === 'Pendências para amanhã' && x.item === 'Ligar amanhã')).toBe(true);
  });
});

describe('relatório semanal', () => {
  it('conquistas, rotina e prioridades da próxima semana', () => {
    const report_entries = [entry({ kind: 'conquista', text: 'Semana boa', date: '2026-11-03' }), entry({ kind: 'prioridade', text: 'Campanha', date: '2026-11-09' })];
    const routine_blocks = [block({ date: '2026-11-02' }), block({ date: '2026-11-03', status: 'planejado' }), block({ date: '2026-11-10' })];
    const r = buildWeekly('2026-11-05', { ...empty, report_entries, routine_blocks }, () => true);
    expect(r.start).toBe('2026-11-02'); expect(r.nextMonday).toBe('2026-11-09');
    expect(r.conquistas.map((e) => e.text)).toEqual(['Semana boa']);
    expect(r.prioridades.map((e) => e.text)).toEqual(['Campanha']);
    expect(r.summary.rotinaConcluidaMin).toBe(48);
    expect(weeklyRows(r).some((x) => x.section === 'Prioridades da próxima semana' && x.item === 'Campanha')).toBe(true);
  });
});

describe('exportação', () => {
  it('CSV neutraliza fórmulas', () => {
    expect(csvSafe('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(csvSafe('-1')).toBe(`'-1`);
    expect(csvSafe('Texto')).toBe('Texto');
  });
  it('CSV com BOM e separador ;', () => {
    const csv = toCSV([{ section: 'A', item: 'B', value: 1 }], 'Título');
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"A";"B";"1";""');
  });
});
