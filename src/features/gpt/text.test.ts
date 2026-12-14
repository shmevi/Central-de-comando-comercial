import { describe, expect, it } from 'vitest';
import { parseImport } from './text';

describe('parseImport', () => {
  it('lê linhas "Tipo: texto" com acento, markdown e numeração', () => {
    const r = parseImport(`Conquista: 12 matrículas na campanha de Natal
- **Pendência:** retornar leads do disparo de sexta
1. Destaque — Ana bateu 120% da meta
Prioridade da próxima semana: rematrícula 2027
Anotação: pais pedem desconto à vista`);
    expect(r.lines).toEqual([
      { kind: 'conquista', text: '12 matrículas na campanha de Natal' },
      { kind: 'pendencia', text: 'retornar leads do disparo de sexta' },
      { kind: 'destaque', text: 'Ana bateu 120% da meta' },
      { kind: 'prioridade', text: 'rematrícula 2027' },
      { kind: 'anotacao', text: 'pais pedem desconto à vista' },
    ]);
    expect(r.ignored).toBe(0);
  });
  it('aceita grupos com itens abaixo e ignora conversa', () => {
    const r = parseImport(`Claro! Aqui está:

Conquistas:
- 5 matrículas UNICIVE
- contrato com a escola parceira
Pendências:
- ligar para o Sr. João

Qualquer coisa me avise.`);
    expect(r.lines.map((l) => l.kind)).toEqual(['conquista', 'conquista', 'pendencia']);
    expect(r.lines[2].text).toBe('ligar para o Sr. João');
    expect(r.ignored).toBe(2);
  });
  it('não confunde hífen do meio do texto com tipo', () => {
    expect(parseImport('Reunião às 10h - pauta matrícula').lines).toEqual([]);
  });
});
