import { describe, expect, it } from 'vitest';
import { createMeta, decrypt, encrypt, generatePassword, strength, unlock } from './crypto';

describe('cofre', () => {
  it('cifra e decifra; senha mestra errada não abre', async () => {
    const { meta, key } = await createMeta('minha senha mestra', 1000);
    const c = await encrypt(key, { title: 'Banco', password: 's3nh@' });
    expect(c.data).not.toContain('s3nh@');
    const k2 = await unlock('minha senha mestra', meta);
    expect(k2).not.toBeNull();
    expect(await decrypt(k2!, c.iv, c.data)).toEqual({ title: 'Banco', password: 's3nh@' });
    expect(await unlock('outra senha', meta)).toBeNull();
  });
  it('mesmo conteúdo gera cifras diferentes (IV aleatório)', async () => {
    const { key } = await createMeta('x', 1000);
    const a = await encrypt(key, 'igual'); const b = await encrypt(key, 'igual');
    expect(a.data).not.toBe(b.data);
  });
  it('gerador e força', () => {
    const p = generatePassword(16);
    expect(p).toHaveLength(16);
    expect(strength(p)).toBe(3);
    expect(strength('123')).toBe(0);
    expect(strength('abcdefgh')).toBe(1);
  });
});
