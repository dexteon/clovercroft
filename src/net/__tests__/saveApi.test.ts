import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SaveApiError,
  friendlyError,
  getProgress,
  login,
  register,
  validatePin,
  validateUsername,
} from '../saveApi';

function mockFetch(status: number, body?: unknown) {
  const f = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal('fetch', f);
  return f;
}

afterEach(() => vi.unstubAllGlobals());

describe('saveApi', () => {
  it('register posts and returns account', async () => {
    const f = mockFetch(201, { token: 't', username: 'Ann' });
    expect(await register('Ann', '1234')).toEqual({ token: 't', username: 'Ann' });
    expect(f.mock.calls[0][0]).toBe('/api/register');
    expect(f.mock.calls[0][1].method).toBe('POST');
  });

  it('maps 409 to taken', async () => {
    mockFetch(409, { error: 'taken' });
    const e = await register('Ann', '1234').catch((x) => x);
    expect(e).toBeInstanceOf(SaveApiError);
    expect(friendlyError(e)).toBe('That name is taken, try another');
  });

  it('maps 401, 429 and network errors', async () => {
    mockFetch(401, { error: 'wrong' });
    expect(friendlyError(await login('Ann', '1').catch((x) => x))).toBe("Name or PIN didn't match");
    mockFetch(429, { error: 'locked', retryAfter: 60 });
    const e = await login('Ann', '1').catch((x) => x);
    expect(e.retryAfter).toBe(60);
    expect(friendlyError(e)).toBe('Too many tries, wait a few minutes');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fail')));
    const n = await getProgress('t').catch((x) => x);
    expect(n.status).toBe(0);
    expect(friendlyError(n)).toContain("Can't reach the save server");
  });

  it('sends bearer token', async () => {
    const f = mockFetch(200, { completed: [], dogName: 'B', lastLevel: null });
    await getProgress('abc');
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer abc');
  });

  it('validates input', () => {
    expect(validateUsername('ab')).not.toBeNull();
    expect(validateUsername('Good name_1')).toBeNull();
    expect(validateUsername('bad!')).not.toBeNull();
    expect(validatePin('123')).not.toBeNull();
    expect(validatePin('1234')).toBeNull();
    expect(validatePin('12a4')).not.toBeNull();
  });
});
