import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { api, errorText } from '../api/client';
import { useAuth } from '../auth/AuthContext';

export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const { clinicId } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const shownPath = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!path) return;
    const my = ++seq.current;
    // другой адрес или клиника (например, другой день в расписании) — старые данные не показываем ни секунды
    const key = `${clinicId}|${path}`;
    if (shownPath.current !== key) setData(null);
    shownPath.current = key;
    setLoading(true);
    setError(null);
    try {
      const res = await api<T>('GET', path);
      if (my === seq.current) setData(res);
    } catch (e) {
      if (my === seq.current) setError(errorText(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, clinicId, ...deps]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { data, error, loading, reload: load, setData };
}
