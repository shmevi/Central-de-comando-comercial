import { describe, expect, it } from 'vitest';
import { parseGoogleReturn } from './client';

describe('volta do Google para a Central', () => {
  it('lê código e state, ou o erro, e ignora o resto', () => {
    expect(parseGoogleReturn('#google_code=4%2F0Ab&google_state=s_1')).toEqual({ code: '4/0Ab', state: 's_1' });
    expect(parseGoogleReturn('#google_erro=access_denied')).toEqual({ erro: 'access_denied' });
    expect(parseGoogleReturn('#access_token=x&type=recovery')).toBeNull();
    expect(parseGoogleReturn('')).toBeNull();
  });
});
