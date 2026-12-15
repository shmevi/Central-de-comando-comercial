/**
 * Texto livre de feedback → lista de itens.
 * Quebra por linha e, dentro da linha, por " - " / " • " quando o texto foi digitado como lista corrida
 * ("- item - item - item"). Hífen sem espaço (follow-up) ou um único " - " no meio da frase não quebram.
 */
export function feedbackItems(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const line of (raw ?? '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const seps = t.match(/\s[-•–]\s/g)?.length ?? 0;
    const listy = /^[-•–*]\s*/.test(t) || seps >= 2;
    const parts = listy ? t.replace(/^[-•–*]\s*/, '').split(/\s+[-•–]\s+/) : [t.replace(/^(?:[-•–*]|\d+[.)])\s*/, '')];
    for (const p of parts) {
      const s = p.trim().replace(/^[-•–*]\s*/, '');
      if (s) out.push(s.charAt(0).toUpperCase() + s.slice(1));
    }
  }
  return out;
}
