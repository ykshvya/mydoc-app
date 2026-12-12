import { secureStorage } from '../platform/storage';
import { GATEWAY_URL } from '../config';


export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Tokens = { access_token: string; refresh_token: string };

const KEY = 'mydoc.session.v1';
let tokens: Tokens | null = null;
let clinicId: string | null = null;
let logoutHandler: (() => void) | null = null;
let refreshing: Promise<boolean> | null = null;

export const session = {
  async load(): Promise<boolean> {
    const raw = await secureStorage.get(KEY);
    tokens = raw ? (JSON.parse(raw) as Tokens) : null;
    return !!tokens;
  },
  async set(t: Tokens | null) {
    tokens = t ? { access_token: t.access_token, refresh_token: t.refresh_token } : null;
    if (tokens) {
      await secureStorage.set(KEY, JSON.stringify(tokens));
    } else {
      await secureStorage.remove(KEY);
    }
  },
  setClinic(id: string | null) {
    clinicId = id;
  },
  onLogout(cb: () => void) {
    logoutHandler = cb;
  },
  authHeaders(): Record<string, string> {
    return tokens ? { Authorization: `Bearer ${tokens.access_token}` } : {};
  },
};

async function refresh(): Promise<boolean> {
  if (!tokens) return false;
  if (!refreshing) {
    const current = tokens.refresh_token;
    refreshing = (async () => {
      try {
        const r = await fetch(`${GATEWAY_URL}/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: current }),
        });
        if (!r.ok) return false;
        await session.set(await r.json());
        return true;
      } catch {
        return false;
      }
    })();
    refreshing.finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

export interface RequestOptions {
  body?: unknown;
  clinic?: string | null;
  idempotencyKey?: string;
  auth?: boolean;
}

export async function api<T = any>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const useAuth = opts.auth !== false;
  const doFetch = async () => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (useAuth && tokens) headers.Authorization = `Bearer ${tokens.access_token}`;
    const cid = opts.clinic === undefined ? clinicId : opts.clinic;
    if (cid) headers['X-Clinic-Id'] = cid;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30_000);
    try {
      return await fetch(GATEWAY_URL + path, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let res: Response;
  try {
    res = await doFetch();
  } catch {
    throw new ApiError(0, 'network', 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз');
  }

  if (res.status === 401 && useAuth && tokens) {
    if (await refresh()) {
      try {
        res = await doFetch();
      } catch {
        throw new ApiError(0, 'network', 'Нет связи с сервером');
      }
    } else {
      await session.set(null);
      logoutHandler?.();
      throw new ApiError(401, 'session', 'Сессия истекла, войдите снова');
    }
  }

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.code || 'error', e?.message || `Ошибка сервера (${res.status})`);
  }
  return data as T;
}

export const absUrl = (path: string) => (path.startsWith('http') ? path : GATEWAY_URL + path);

export function fieldErrors(e: unknown): Record<string, string> | null {
  if (e instanceof ApiError && e.code === 'validation') {
    try {
      return JSON.parse(e.message);
    } catch {
      return null;
    }
  }
  return null;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Что-то пошло не так');
