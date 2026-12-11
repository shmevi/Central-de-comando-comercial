import { describe, expect, it } from 'vitest';
import { chatTime, dayLabel, fmtPhone, initialsOf, mergeMessages, pieces, previewOf, samePhone } from './format';
import { createDemoWhatsapp, createRemoteWhatsapp, WaError } from '@/integrations/whatsapp/client';
import type { WaMessage } from '@/integrations/whatsapp/client';

const NOW = new Date(2026, 11, 11, 15, 0).getTime();
const msg = (id: string, at: number, extra: Partial<WaMessage> = {}): WaMessage => ({ id, jid: 'x@s.whatsapp.net', fromMe: false, at, type: 'text', text: id, status: null, hasMedia: false, ...extra });

describe('formatos', () => {
  it('hora na lista e separador de dia', () => {
    expect(chatTime(new Date(2026, 11, 11, 9, 5).getTime(), NOW)).toBe('09:05');
    expect(chatTime(new Date(2026, 11, 10, 22, 0).getTime(), NOW)).toBe('Ontem');
    expect(chatTime(new Date(2026, 10, 2).getTime(), NOW)).toBe('02/11/2026');
    expect(dayLabel(new Date(2026, 11, 11, 1).getTime(), NOW)).toBe('Hoje');
    expect(dayLabel(new Date(2026, 11, 8).getTime(), NOW)).toMatch(/terça-feira, 8 de dezembro/);
    expect(dayLabel(new Date(2025, 11, 8).getTime(), NOW)).toMatch(/2025/);
  });
  it('telefone, iniciais e prévia', () => {
    expect(fmtPhone('5581999990000')).toBe('+55 81 99999-0000');
    expect(fmtPhone('14155550100')).toBe('+14155550100');
    expect(samePhone('(81) 99999-0000', '5581999990000')).toBe(true);
    expect(samePhone('81 9999-0000', '558199990001')).toBe(false);
    expect(initialsOf('Marina Lopes')).toBe('ML');
    expect(initialsOf('+55 81 9999')).toBe('#');
    expect(previewOf({ lastType: 'image', lastText: 'Turma' })).toBe('Foto: Turma');
    expect(previewOf({ lastType: 'audio', lastText: '' })).toBe('Áudio');
    expect(previewOf({ lastType: 'text', lastText: 'Valor *R$ 489*\nà vista' })).toBe('Valor R$ 489 à vista');
  });
  it('junta páginas sem repetir e atualiza o status', () => {
    const a = [msg('1', 1), msg('2', 2, { status: 'sent' })];
    const b = [msg('2', 2, { status: 'read' }), msg('3', 3)];
    const r = mergeMessages(a, b);
    expect(r.map((m) => m.id)).toEqual(['1', '2', '3']);
    expect(r[1].status).toBe('read');
  });
  it('formatação do WhatsApp e links, sem pegar nome_de_arquivo', () => {
    expect(pieces('Oi *Ana*, veja https://site.com/a.')).toEqual([
      { t: 'text', v: 'Oi ' }, { t: 'bold', v: 'Ana' }, { t: 'text', v: ', veja ' }, { t: 'link', v: 'https://site.com/a' }, { t: 'text', v: '.' }]);
    expect(pieces('arquivo_final_v2.pdf')).toEqual([{ t: 'text', v: 'arquivo_final_v2.pdf' }]);
    expect(pieces('_sim_ ~não~')).toEqual([{ t: 'italic', v: 'sim' }, { t: 'text', v: ' ' }, { t: 'strike', v: 'não' }]);
  });
});

describe('cliente', () => {
  it('demonstração: lista, envia, marca como lida e confere número', async () => {
    const c = createDemoWhatsapp(() => NOW);
    const chats = await c.chats();
    expect(chats.length).toBeGreaterThan(3);
    expect(chats[0].lastAt).toBeGreaterThanOrEqual(chats[1].lastAt);
    const first = chats.find((x) => x.unread > 0)!;
    await c.read(first.jid, []);
    expect((await c.chats()).find((x) => x.jid === first.jid)!.unread).toBe(0);
    const sent = await c.send(first.jid, 'Olá');
    expect(sent).toMatchObject({ fromMe: true, text: 'Olá', status: 'sent' });
    expect((await c.messages(first.jid)).messages.at(-1)!.text).toBe('Olá');
    expect(await c.check('(81) 98888-7777')).toEqual({ exists: true, jid: '5581988887777@s.whatsapp.net' });
    await expect(c.check('123')).rejects.toBeInstanceOf(WaError);
  });
  it('remoto: manda a operação e traduz o erro do servidor', async () => {
    const calls: unknown[] = [];
    const ok = createRemoteWhatsapp(async (_n, o) => { calls.push(o.body); return { data: { chats: [] }, error: null }; }, () => () => {});
    expect(await ok.chats()).toEqual([]);
    expect(calls).toEqual([{ op: 'chats' }]);
    const bad = createRemoteWhatsapp(async () => ({ data: null, error: { context: new Response(JSON.stringify({ code: 'not_configured', error: 'Falta configurar' }), { status: 503 }) } }), () => () => {});
    await expect(bad.status()).rejects.toMatchObject({ code: 'not_configured', message: 'Falta configurar' });
    const missing = createRemoteWhatsapp(async () => ({ data: null, error: { context: new Response('{"code":"NOT_FOUND","message":"Requested function was not found"}', { status: 404 }) } }), () => () => {});
    await expect(missing.status()).rejects.toMatchObject({ code: 'not_deployed' });
  });
});
