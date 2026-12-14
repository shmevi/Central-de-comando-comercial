import { describe, expect, it } from 'vitest';
import { commandOf, dateOf, interpret, kindOf, tidy } from './interpret';

const T = '2026-12-14'; // segunda-feira

describe('interpret', () => {
  it('classifica frases do dia a dia', () => {
    expect(kindOf('fechamos 12 matrículas na campanha de Natal').kind).toBe('conquista');
    expect(kindOf('batemos a meta de ligações').kind).toBe('conquista');
    expect(kindOf('ficou pendente ligar para os leads de sexta').kind).toBe('pendencia');
    expect(kindOf('preciso cobrar o boleto da Unicive').kind).toBe('pendencia');
    expect(kindOf('semana que vem focar na rematrícula').kind).toBe('prioridade');
    expect(kindOf('a Ana mandou bem no atendimento').kind).toBe('destaque');
    expect(kindOf('os pais estão pedindo desconto à vista').kind).toBe('anotacao');
  });
  it('prefixo explícito manda', () => {
    expect(kindOf('Pendência: matrícula do João')).toEqual({ kind: 'pendencia', text: 'matrícula do João' });
    expect(kindOf('anotação: fechamos cedo hoje')).toEqual({ kind: 'anotacao', text: 'fechamos cedo hoje' });
  });
  it('datas: ontem, anteontem, dia da semana passado', () => {
    expect(dateOf('ontem fechamos 3', T)).toBe('2026-12-13');
    expect(dateOf('anteontem', T)).toBe('2026-12-12');
    expect(dateOf('na sexta vendemos 2', T)).toBe('2026-12-11');
    expect(dateOf('hoje', T)).toBe(T);
    expect(dateOf('na segunda', T)).toBe(T);
    expect(dateOf('sexta-feira fechamos 1', T)).toBe('2026-12-11');
    expect(dateOf('ligar pros leads de sexta', T)).toBe(T);
  });
  it('quebra a mensagem em vários registros e limpa o texto', () => {
    const r = interpret('Anota aí: hoje fechamos 12 matrículas. Ficou pendente retornar os leads de sexta\nsemana que vem focar na rematrícula', T);
    expect(r).toEqual([
      { kind: 'conquista', text: 'Fechamos 12 matrículas', date: T },
      { kind: 'pendencia', text: 'Ficou pendente retornar os leads de sexta', date: T },
      { kind: 'prioridade', text: 'Semana que vem focar na rematrícula', date: T },
    ]);
  });
  it('tidy', () => { expect(tidy('registra que vendemos 3 cursos.')).toBe('Vendemos 3 cursos'); });
  it('comandos', () => {
    expect(commandOf('desfazer')).toEqual({ cmd: 'desfazer' });
    expect(commandOf('Resumo de hoje?')).toEqual({ cmd: 'resumo', scope: 'hoje' });
    expect(commandOf('resumo da semana')).toEqual({ cmd: 'resumo', scope: 'semana' });
    expect(commandOf('fechamos 2')).toBeNull();
  });
});
