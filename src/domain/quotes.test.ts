import { describe, expect, it } from 'vitest';
import { QUOTES, quoteOfDay } from './quotes';

describe('frase do dia', () => {
  it('é a mesma o dia inteiro e muda no dia seguinte', () => {
    expect(quoteOfDay('2026-12-12')).toBe(quoteOfDay('2026-12-12T23:59'));
    expect(quoteOfDay('2026-12-13')).not.toBe(quoteOfDay('2026-12-12'));
  });
  it('"Outra frase" avança e dá a volta na lista', () => {
    const d = '2026-12-12';
    expect(quoteOfDay(d, 1)).toBe(quoteOfDay('2026-12-13'));
    expect(quoteOfDay(d, QUOTES.length)).toBe(quoteOfDay(d));
  });
  it('toda frase tem texto e autor, sem repetição', () => {
    expect(QUOTES.every((q) => q.text.trim() && q.author.trim())).toBe(true);
    expect(new Set(QUOTES.map((q) => q.text)).size).toBe(QUOTES.length);
    expect(QUOTES.length).toBeGreaterThanOrEqual(150);
  });
  it('original (quando há) não repete a tradução', () => {
    expect(QUOTES.filter((q) => q.original).every((q) => q.original!.trim() && q.original !== q.text)).toBe(true);
  });
});
