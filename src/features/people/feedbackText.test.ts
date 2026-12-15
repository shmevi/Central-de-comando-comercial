import { describe, expect, it } from 'vitest';
import { feedbackItems } from './feedbackText';

describe('feedbackItems', () => {
  it('quebra lista corrida com " - "', () => {
    expect(feedbackItems('- Está desorganizada, perdendo leads - Abordagem genérica, tem que melhorar - Muito presa ao script')).toEqual([
      'Está desorganizada, perdendo leads', 'Abordagem genérica, tem que melhorar', 'Muito presa ao script',
    ]);
  });
  it('respeita linhas e marcadores', () => {
    expect(feedbackItems('1. ligar mais\n• follow-up em 24h\n\n- revisar proposta')).toEqual(['Ligar mais', 'Follow-up em 24h', 'Revisar proposta']);
  });
  it('não quebra hífen de palavra nem um único " - " no meio da frase', () => {
    expect(feedbackItems('Atendimento das 10 - 12h foi bom e o follow-up também')).toEqual(['Atendimento das 10 - 12h foi bom e o follow-up também']);
  });
  it('vazio', () => { expect(feedbackItems('')).toEqual([]); expect(feedbackItems(null)).toEqual([]); });
});
