// Client for the Clovercroft save server (same-origin, /api).

export interface ServerProgress {
  completed: number[];
  dogName: string;
  lastLevel: number | null;
}

export interface Account {
  username: string;
  token: string;
}

export class SaveApiError extends Error {
  status: number;
  code: string;
  retryAfter?: number;
  constructor(status: number, code: string, retryAfter?: number) {
    super(code);
    this.name = 'SaveApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const TIMEOUT_MS = 8000;
const ACCOUNT_KEY = 'clovercroft.account';

async function request<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch('/api' + path, {
      method,
      headers,
      credentials: 'same-origin',
      signal: ctrl.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new SaveApiError(0, 'network');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: unknown; retryAfter?: unknown };
    throw new SaveApiError(
      res.status,
      typeof d.error === 'string' ? d.error : 'error',
      typeof d.retryAfter === 'number' ? d.retryAfter : undefined,
    );
  }
  return data as T;
}

export function register(username: string, pin: string): Promise<Account> {
  return request<Account>('POST', '/register', { username, pin });
}

export function login(username: string, pin: string): Promise<Account> {
  return request<Account>('POST', '/login', { username, pin });
}

export function getProgress(token: string): Promise<ServerProgress> {
  return request<ServerProgress>('GET', '/progress', undefined, token);
}

export function putProgress(token: string, p: ServerProgress): Promise<ServerProgress> {
  return request<ServerProgress>('PUT', '/progress', p, token);
}

export function logout(token: string): Promise<void> {
  return request<void>('POST', '/logout', undefined, token);
}

export function deleteAccount(token: string): Promise<void> {
  return request<void>('DELETE', '/account', undefined, token);
}

export function validateUsername(s: string): string | null {
  const t = s.trim();
  if (t.length < 3) return 'Name needs at least 3 characters';
  if (t.length > 20) return 'Name can be up to 20 characters';
  if (!/^[A-Za-z0-9 _-]+$/.test(t)) return 'Use letters, numbers, spaces, _ or -';
  return null;
}

export function validatePin(s: string): string | null {
  if (!/^\d{4,6}$/.test(s)) return 'PIN is 4 to 6 digits';
  return null;
}

export function friendlyError(e: unknown): string {
  if (e instanceof SaveApiError) {
    if (e.status === 0) return "Can't reach the save server, your progress is still saved on this device";
    if (e.status === 409 || e.code === 'taken') return 'That name is taken, try another';
    if (e.status === 429 || e.code === 'locked') return 'Too many tries, wait a few minutes';
    if (e.status === 401 && e.code === 'auth') return 'Please sign in again';
    if (e.status === 401 || e.code === 'wrong') return "Name or PIN didn't match";
    if (e.status === 400) return 'Please check your name and PIN';
  }
  return 'Something went wrong, your progress is still saved on this device';
}

export function loadAccount(): Account | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { username?: unknown; token?: unknown };
    if (typeof v.username === 'string' && typeof v.token === 'string' && v.token) {
      return { username: v.username, token: v.token };
    }
  } catch {
    /* storage blocked or corrupt */
  }
  return null;
}

export function saveAccount(a: Account | null): void {
  try {
    if (a) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(a));
    else localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    /* storage blocked */
  }
}
