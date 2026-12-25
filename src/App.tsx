import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FifoOfflineSyncQueue } from '../packages/shared/src/syncQueue';
import type {
  HubStateSnapshot,
  OfflineSyncOp,
  SubsDashboardData,
  VeloModuleId,
} from '../packages/shared/src/types';
import { VeloHubLoginGate, VeloSubsLoginGate } from './components/AuthGates';
import { StandaloneAppShell } from './components/StandaloneAppShell';
import { VeloHubView } from './components/VeloHubView';
import { VeloSubsView } from './components/VeloSubsView';
import {
  exitDemoSession,
  resetDemoSimulationData,
  restoreActiveDemoSession,
} from './utils/demoLocalStore';
import { fetchWithRetry } from './utils/fetchWithRetry';
import { veloFetch } from './utils/veloApi';

const OFFLINE_QUEUE_STORAGE_KEY = 'velo_ecosystem_fifo_queue_v1';
const SUBS_AUTH_STORAGE_KEY = 'velo_subs_dev_authenticated_v1';

export default function App() {
  const [activeApp, setActiveApp] = useState<'hub' | 'subs'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('app') === 'subs' ? 'subs' : 'hub';
  });

  const [subsAuthenticated, setSubsAuthenticated] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(SUBS_AUTH_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [demoBoot] = useState(() => {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { active: false, expired: false, snapshot: null as HubStateSnapshot | null, userKey: null as string | null };
    }
    return restoreActiveDemoSession(window.localStorage);
  });

  const [demoSnapshot, setDemoSnapshot] = useState<HubStateSnapshot | null>(() => demoBoot.snapshot);
  const [demoExpiredBanner, setDemoExpiredBanner] = useState<string | null>(() =>
    demoBoot.expired && demoBoot.userKey
      ? `Batas masa berlaku Akun Demo 14 hari untuk ${demoBoot.userKey} telah habis. Silakan login atau daftar menggunakan akun Google Anda.`
      : null,
  );
  const [hubSnapshot, setHubSnapshot] = useState<HubStateSnapshot | null>(null);
  const [subsData, setSubsData] = useState<SubsDashboardData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [pendingOps, setPendingOps] = useState<OfflineSyncOp[]>([]);

  const queueRef = useRef<FifoOfflineSyncQueue | null>(null);
  if (!queueRef.current) {
    let initialOps: OfflineSyncOp[] = [];
    try {
      const raw = window.localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
      if (raw) {
        initialOps = JSON.parse(raw) as OfflineSyncOp[];
      }
    } catch {
      initialOps = [];
    }
    queueRef.current = new FifoOfflineSyncQueue(initialOps);
  }

  const syncQueueState = useCallback(() => {
    const q = queueRef.current;
    if (!q) return;
    const allPending = q.getAll().filter((op) => op.status !== 'synced');
    setPendingOps(allPending);
    try {
      window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(allPending));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const fetchHubState = useCallback(async () => {
    const res = await veloFetch('/api/hub/state');
    if (!res.ok) throw new Error('Gagal memuat Velo Hub');
    const json = (await res.json()) as HubStateSnapshot;
    setHubSnapshot(json);
    setLoadError(null);
  }, []);

  const fetchSubsDashboard = useCallback(async () => {
    const res = await veloFetch('/api/subs/dashboard');
    if (!res.ok) throw new Error('Gagal memuat Velo Subs');
    const json = (await res.json()) as SubsDashboardData;
    setSubsData(json);
    setLoadError(null);
  }, []);

  const safeFetchHubState = useCallback(async () => {
    try {
      await fetchHubState();
    } catch {
      // Keep existing snapshot when background refresh transiently fails
    }
  }, [fetchHubState]);

  const safeFetchSubsDashboard = useCallback(async () => {
    try {
      await fetchSubsDashboard();
    } catch {
      // Keep existing dashboard data when background refresh transiently fails
    }
  }, [fetchSubsDashboard]);

  const loadInitialData = useCallback(() => {
    setLoadError(null);
    return Promise.all([fetchHubState(), fetchSubsDashboard()]).catch((err) => {
      const msg =
        err instanceof Error && err.message !== 'Failed to fetch'
          ? err.message
          : 'Tidak dapat terhubung ke server Velo. Pastikan server aktif lalu coba lagi.';
      setLoadError(msg);
    });
  }, [fetchHubState, fetchSubsDashboard]);

  useEffect(() => {
    syncQueueState();
    void loadInitialData();
  }, [loadInitialData, syncQueueState]);

  const flushOfflineQueue = useCallback(async () => {
    const q = queueRef.current;
    if (!q) return;
    await q.flush(async (op) => {
      const res = await veloFetch('/api/sync/op', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op),
      });
      if (!res.ok) {
        return { ok: false };
      }
      const result = (await res.json()) as {
        ok: boolean;
        duplicate?: boolean;
        snapshot?: HubStateSnapshot;
      };
      if (result.snapshot) {
        if (result.snapshot.isDemo) {
          setDemoSnapshot(result.snapshot);
        } else {
          setHubSnapshot(result.snapshot);
        }
      }
      return { ok: result.ok, duplicate: result.duplicate };
    });
    q.clearSynced();
    syncQueueState();
  }, [syncQueueState]);

  const handleToggleOffline = useCallback(() => {
    setIsOfflineMode((prev) => {
      const next = !prev;
      if (!next) {
        void flushOfflineQueue();
      }
      return next;
    });
  }, [flushOfflineQueue]);

  const handleEnqueueOp = useCallback(
    async (module: VeloModuleId, action: string, payload: Record<string, unknown>) => {
      const q = queueRef.current;
      if (!q) return;
      q.enqueue(module, action, payload);
      syncQueueState();
      if (!isOfflineMode) {
        await flushOfflineQueue();
      }
    },
    [flushOfflineQueue, isOfflineMode, syncQueueState],
  );

  const handleHubLogout = useCallback(async () => {
    if (demoSnapshot) {
      if (typeof window !== 'undefined' && window.localStorage) {
        exitDemoSession(window.localStorage);
      }
      setDemoSnapshot(null);
      return;
    }
    try {
      await fetchWithRetry('/api/hub/auth/logout', { method: 'POST' });
      await fetchHubState();
    } catch {
      setHubSnapshot((prev) =>
        prev ? { ...prev, owner: { ...prev.owner, loggedInWithGoogle: false } } : prev,
      );
    }
  }, [demoSnapshot, fetchHubState]);

  const handleRefreshActiveHub = useCallback(async () => {
    if (demoSnapshot) {
      if (typeof window !== 'undefined' && window.localStorage) {
        const restored = restoreActiveDemoSession(window.localStorage);
        if (restored.active && restored.snapshot) {
          setDemoSnapshot(restored.snapshot);
        } else {
          setDemoSnapshot(null);
          if (restored.expired && restored.userKey) {
            setDemoExpiredBanner(
              `Batas masa berlaku Akun Demo 14 hari untuk ${restored.userKey} telah habis.`,
            );
          }
        }
      }
      return;
    }
    await safeFetchHubState();
  }, [demoSnapshot, safeFetchHubState]);

  const handleResetDemoSimulation = useCallback(() => {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const fresh = resetDemoSimulationData(window.localStorage);
    if (fresh) {
      setDemoSnapshot(fresh);
    }
  }, []);

  const handleSubsLogout = useCallback(() => {
    try {
      window.sessionStorage.removeItem(SUBS_AUTH_STORAGE_KEY);
    } catch {
      // ignore
    }
    setSubsAuthenticated(false);
  }, []);

  const appTarget = (import.meta.env.VITE_APP_TARGET as string | undefined) || 'suite';
  if (appTarget === 'ops' || appTarget === 'ess') {
    return (
      <StandaloneAppShell
        mode={appTarget}
        isOfflineMode={isOfflineMode}
        onToggleOffline={handleToggleOffline}
        pendingOps={pendingOps}
        onEnqueueOp={handleEnqueueOp}
        onFlushQueue={flushOfflineQueue}
      />
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#EEF1FB] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl p-6 shadow-xl text-center space-y-3">
          <h1 className="font-display text-lg font-bold text-slate-900">
            Koneksi Backend Velo Terputus
          </h1>
          <p className="text-xs text-slate-500">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              void loadInitialData();
            }}
            className="px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold"
          >
            Muat Ulang
          </button>
        </div>
      </div>
    );
  }

  if (!hubSnapshot || !subsData) {
    return (
      <div className="min-h-screen bg-[#EEF1FB] flex items-center justify-center p-6">
        <div className="w-full max-w-[1200px] h-[640px] rounded-3xl bg-white/80 animate-pulse p-8 grid grid-cols-12 gap-6">
          <div className="col-span-2 bg-slate-200/70 rounded-2xl" />
          <div className="col-span-7 space-y-4">
            <div className="h-36 bg-indigo-100/80 rounded-2xl" />
            <div className="grid grid-cols-4 gap-3 h-28">
              <div className="bg-slate-200/60 rounded-2xl" />
              <div className="bg-slate-200/60 rounded-2xl" />
              <div className="bg-slate-200/60 rounded-2xl" />
              <div className="bg-slate-200/60 rounded-2xl" />
            </div>
            <div className="h-64 bg-slate-200/60 rounded-2xl" />
          </div>
          <div className="col-span-3 bg-slate-200/60 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (activeApp === 'subs') {
    if (!subsAuthenticated) {
      return (
        <VeloSubsLoginGate
          onLoginSuccess={() => {
            try {
              window.sessionStorage.setItem(SUBS_AUTH_STORAGE_KEY, '1');
            } catch {
              // ignore
            }
            setSubsAuthenticated(true);
            void safeFetchSubsDashboard();
          }}
          onGoToHubPortal={() => {
            void safeFetchHubState();
            setActiveApp('hub');
          }}
        />
      );
    }

    return (
      <VeloSubsView
        data={subsData}
        onRefresh={safeFetchSubsDashboard}
        onSwitchToHub={() => {
          void safeFetchHubState();
          setActiveApp('hub');
        }}
        onLogout={handleSubsLogout}
        onSetSubsData={setSubsData}
        onSyncHub={safeFetchHubState}
      />
    );
  }

  const activeHubSnapshot = demoSnapshot ?? hubSnapshot;

  if (!demoSnapshot && !activeHubSnapshot.owner.loggedInWithGoogle) {
    return (
      <VeloHubLoginGate
        defaultEmail={activeHubSnapshot.owner.email}
        defaultName={activeHubSnapshot.owner.name}
        defaultBusiness={activeHubSnapshot.owner.businessName}
        initialError={demoExpiredBanner}
        onLoginSuccess={(nextSnapshot) => {
          if (typeof window !== 'undefined' && window.localStorage) {
            exitDemoSession(window.localStorage);
          }
          setDemoExpiredBanner(null);
          setDemoSnapshot(null);
          setHubSnapshot(nextSnapshot);
          void safeFetchSubsDashboard();
        }}
        onEnterDemo={(nextDemoSnapshot) => {
          setDemoExpiredBanner(null);
          setDemoSnapshot(nextDemoSnapshot);
          void safeFetchSubsDashboard();
        }}
        onDemoSyncedToSubs={() => {
          void safeFetchSubsDashboard();
        }}
        onGoToSubsPortal={() => {
          void safeFetchSubsDashboard();
          setActiveApp('subs');
        }}
      />
    );
  }

  return (
    <VeloHubView
      snapshot={activeHubSnapshot}
      pendingOps={pendingOps}
      isOfflineMode={isOfflineMode}
      onToggleOffline={handleToggleOffline}
      onSwitchToSubs={() => {
        void safeFetchSubsDashboard();
        setActiveApp('subs');
      }}
      onLogout={handleHubLogout}
      onRefresh={handleRefreshActiveHub}
      onEnqueueOp={handleEnqueueOp}
      onFlushQueue={flushOfflineQueue}
      onSetSnapshot={demoSnapshot ? setDemoSnapshot : setHubSnapshot}
      onResetDemoData={demoSnapshot ? handleResetDemoSimulation : undefined}
    />
  );
}
