import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api';

/** Neuester Spielstand; wird jede Minute per ETag geprüft (kostet kaum Traffic). */
export const useLatestSnapshot = () =>
  useQuery({ queryKey: ['snapshot', 'latest'], queryFn: api.latestSnapshot, refetchInterval: 60_000, staleTime: 30_000 });

/** Fabrik-Angaben der Gruppe inkl. ETag für sicheres Speichern */
export const useFactoryOverrides = () => useQuery({ queryKey: ['factories'], queryFn: api.factories, refetchInterval: 120_000 });

export const usePlans = () => useQuery({ queryKey: ['plans'], queryFn: api.plans, refetchInterval: 120_000 });

/** Alle Pläne mit vollständigem Inhalt (für Epics und Meilensteine) */
export function useFullPlans() {
  const { data: metas } = usePlans();
  return useQuery({
    queryKey: ['plans-full', (metas ?? []).map((m) => `${m.id}:${m.updatedAt}`).join(',')],
    enabled: !!metas,
    queryFn: () => Promise.all((metas ?? []).map((m) => api.plan(m.id).then((r) => r.data))),
    staleTime: 60_000,
  });
}

/** Löst alle 30 Sekunden ein Re-Render aus, damit "vor X Min." aktuell bleibt */
export function useNow(interval = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}
