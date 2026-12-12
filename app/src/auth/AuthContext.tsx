import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, session } from '../api/client';
import { ClinicRef, Me, Role } from '../api/types';
import { secureStorage } from '../platform/storage';
import { registerForPush } from '../security/push';

type Status = 'loading' | 'signedOut' | 'signedIn';
export type DemoInfo = { name: string; phone: string; password: string };

interface AuthState {
  status: Status;
  me: Me | null;
  role: Role | null;
  clinicId: string | null;
  clinics: ClinicRef[];
  clinicName: string;
  hasBothRoles: boolean;
  login: (phone: string, password: string) => Promise<void>;
  loginOtp: (phone: string, code: string) => Promise<void>;
  loginDemo: (role: Role) => Promise<DemoInfo>;
  logout: () => Promise<void>;
  setRole: (r: Role) => void;
  setClinic: (id: string) => void;
  reloadMe: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
const CTX_KEY = 'mydoc.context.v1';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [role, setRoleState] = useState<Role | null>(null);
  const [clinicId, setClinicState] = useState<string | null>(null);

  const applyContext = useCallback((m: Me, wantRole?: Role | null, wantClinic?: string | null) => {
    const roles: Role[] = (['patient', 'doctor'] as Role[]).filter((r) => m.roles[r].length > 0);
    // если ролей две — пусть пользователь выберет сам (экран выбора роли)
    const r: Role | null = wantRole && roles.includes(wantRole) ? wantRole : roles.length === 1 ? roles[0] : null;
    const list = r ? m.roles[r] : [];
    const c = list.find((x) => x.clinic_id === wantClinic)?.clinic_id ?? list[0]?.clinic_id ?? null;
    setRoleState(r);
    setClinicState(c);
    session.setClinic(c);
    secureStorage.set(CTX_KEY, JSON.stringify({ role: r, clinic: c })).catch(() => undefined);
  }, []);

  const reset = useCallback(() => {
    setMe(null);
    setRoleState(null);
    setClinicState(null);
    session.setClinic(null);
    setStatus('signedOut');
  }, []);

  useEffect(() => {
    session.onLogout(reset);
    (async () => {
      try {
        if (!(await session.load())) return reset();
        const m = await api<Me>('GET', '/v1/me', { clinic: null });
        const saved = JSON.parse((await secureStorage.get(CTX_KEY)) || '{}');
        setMe(m);
        applyContext(m, saved.role, saved.clinic);
        setStatus('signedIn');
      } catch {
        await session.set(null);
        reset();
      }
    })();
  }, [applyContext, reset]);

  const finish = useCallback(
    async (res: any) => {
      await session.set(res);
      setMe(res.me);
      applyContext(res.me);
      setStatus('signedIn');
      registerForPush().catch(() => undefined);
    },
    [applyContext],
  );

  const value = useMemo<AuthState>(() => {
    const clinics = me && role ? me.roles[role] : [];
    return {
      status,
      me,
      role,
      clinicId,
      clinics,
      clinicName: clinics.find((c) => c.clinic_id === clinicId)?.clinic_name || '',
      hasBothRoles: !!me && me.roles.patient.length > 0 && me.roles.doctor.length > 0,
      login: async (phone, password) => {
        const res = await api('POST', '/v1/auth/login', { body: { phone, password }, auth: false, clinic: null });
        await finish(res);
      },
      loginOtp: async (phone, code) => {
        const res = await api('POST', '/v1/auth/otp/verify', { body: { phone, code }, auth: false, clinic: null });
        await finish(res);
      },
      loginDemo: async (r) => {
        const res = await api('POST', '/v1/demo/start', { body: { role: r }, auth: false, clinic: null });
        await finish(res);
        return res.demo as DemoInfo;
      },
      logout: async () => {
        try {
          await api('POST', '/v1/auth/logout', { clinic: null });
        } catch {
          // сессию всё равно стираем локально
        }
        await session.set(null);
        await secureStorage.remove(CTX_KEY).catch(() => undefined);
        reset();
      },
      setRole: (r) => me && applyContext(me, r),
      setClinic: (id) => me && applyContext(me, role, id),
      reloadMe: async () => {
        const m = await api<Me>('GET', '/v1/me', { clinic: null });
        setMe(m);
        applyContext(m, role, clinicId);
      },
    };
  }, [status, me, role, clinicId, applyContext, finish, reset]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
