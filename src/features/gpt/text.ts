/**
 * Integração com o ChatGPT sem API paga:
 * 1) GPT personalizado com Ação → Edge Function `diario-gpt` (grava direto no Diário de bordo).
 * 2) Colar de volta: o ChatGPT devolve linhas "Tipo: texto" e o app importa (parseImport).
 */
import type { ReportEntryKind } from '@/domain/types';

export const GPT_INSTRUCTIONS = `Você é o assistente do Diário de bordo da Central de Comando Comercial.
Seu trabalho: transformar o que eu contar sobre o dia (texto ou áudio) em registros curtos no diário, usando a ação registrarNoDiario.

Tipos:
- conquista: resultado alcançado (matrícula fechada, meta batida, contrato assinado).
- destaque: algo ou alguém que se destacou.
- pendencia: o que ficou para depois / precisa de retorno.
- prioridade: foco da PRÓXIMA semana (o sistema coloca na segunda-feira seguinte).
- anotacao: contexto, aprendizado, observação.

Regras:
1. Separe cada fato em um registro próprio, com frase curta e objetiva em português, começando pelo essencial (números primeiro).
2. Não invente números, nomes ou fatos. Se faltar algo importante, pergunte antes.
3. Antes de gravar, mostre a lista (tipo + texto) e peça "ok". Se eu disser "pode gravar direto", grave sem perguntar nesta conversa.
4. Se eu falar de outro dia ("ontem", "sexta"), envie a data no campo data (AAAA-MM-DD). Nunca use data futura, exceto para prioridade.
5. Antes de gravar, use listarDiario para não repetir o que já está registrado.
6. Depois de gravar, confirme em uma linha o que foi gravado.
7. Quando eu pedir um resumo da semana, use listarDiario e escreva um resumo curto, pronto para mandar no WhatsApp.`;

export const PASTE_PROMPT = `Organize o que vou contar em registros para o meu diário comercial.
Responda SOMENTE com linhas neste formato, uma por fato, sem comentários:
Conquista: ...
Destaque: ...
Pendência: ...
Prioridade: ...
Anotação: ...
Use frases curtas, em português, com os números primeiro. Não invente nada.

O que aconteceu:
`;

export interface ImportLine { kind: ReportEntryKind; text: string }

const KIND_OF: [RegExp, ReportEntryKind][] = [
  [/^conquistas?$/, 'conquista'], [/^destaques?$/, 'destaque'], [/^pendencias?$/, 'pendencia'],
  [/^prioridades?( da (proxima )?semana)?$/, 'prioridade'], [/^(anotac(ao|oes)|notas?|observac(ao|oes))$/, 'anotacao'],
];

/**
 * Lê o texto devolvido pelo ChatGPT. Aceita "Conquista: x", "- **Pendência:** x", "1. Destaque — x"
 * e também listas agrupadas ("Conquistas:" numa linha e os itens abaixo). Linhas sem tipo são ignoradas.
 */
export function parseImport(raw: string): { lines: ImportLine[]; ignored: number } {
  const lines: ImportLine[] = [];
  let ignored = 0;
  let current: ReportEntryKind | null = null;
  for (const row of raw.split(/\r?\n/)) {
    const clean = row.replace(/[*_`#>]/g, '').replace(/^\s*(?:[-•–]|\d+[.)])\s*/, '').trim();
    if (!clean) continue;
    const m = /^([^:—–-]{3,40}?)\s*[:—–-]\s*(.*)$/.exec(clean);
    const label = m ? m[1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim() : '';
    const kind = m ? KIND_OF.find(([re]) => re.test(label))?.[1] ?? null : null;
    if (kind) {
      const text = m![2].trim();
      if (text) lines.push({ kind, text: text.slice(0, 4000) });
      else current = kind; // cabeçalho de grupo: os próximos itens são desse tipo
      continue;
    }
    if (current && /^\s*(?:[-•–]|\d+[.)])/.test(row)) { lines.push({ kind: current, text: clean.slice(0, 4000) }); continue; }
    ignored++;
  }
  return { lines, ignored };
}
