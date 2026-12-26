import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Chart from 'chart.js/auto';
import JsBarcode from 'jsbarcode';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { jsPDF } from 'jspdf';
import { applyPlugin } from 'jspdf-autotable';
import nusaPosMarkup from './legacy/nusaPosMarkup.html?raw';
import { initOriginalNusaPos } from './legacy/nusaPosEngine.js';
import * as posLogic from './utils/posLogic';
import * as syncEngine from './utils/syncEngine';
import * as authClient from './utils/authClient';
import * as branchIdentity from './utils/branchIdentity';
import * as adminDashboardMetrics from './utils/adminDashboardMetrics';
import * as backNavigation from './utils/backNavigation';
import { createRuntimeDatabaseAdapter } from './db/databaseFactory';
import type { DatabaseAdapter } from './db/DatabaseAdapter';
import type { StoreBranch, Transaction } from './types/pos';
import {
  GoogleDriveCenterModal,
  type ActiveSessionContext,
  type GoogleDriveModalTab,
} from './components/GoogleDriveCenterModal';
import {
  OnboardingSetupModal,
  type OnboardingStep,
  type PreverifiedGoogleAuthPayload,
} from './components/OnboardingSetupModal';
import { AdminBranchMonitorPage } from './components/AdminBranchMonitorPage';
import { FirebaseCashierAuthModal } from './components/FirebaseCashierAuthModal';
import {
  checkNusaPosMidtransStatus,
  createNusaPosMidtransQris,
  fetchVeloPosHubControls,
  signInCashierWithFirebase,
  syncPendingNusaTransactionsToFirestore,
} from './services/veloNusaBridge';
import type { StoredTransaction } from './db/types';
import type { GoogleDriveLinkState } from './types/googleDrive';
import {
  ensureActiveDriveToken,
  getInMemoryGoogleAccessToken,
  initGoogleAuthObserver,
  signInWithGoogleDrive,
} from './services/googleAuthService';
import {
  getGoogleDriveLinkState,
  isScheduledBackupDue,
  updateGoogleDriveLinkStatus,
} from './services/googleAccountLinker';
import {
  ensureNusaPosRootFolder,
  verifyGoogleDriveAccess,
} from './services/googleDriveService';
import { performBackupToGoogleDrive } from './services/backupRestoreService';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { exportFileToDevice } from './services/deviceStorageService';
import {
  hasPendingFullDriveBackup,
  pullBranchUpdatesFromGoogleDrive,
  syncBranchNowToGoogleDrive,
  type PacedSyncProgress,
  type PacedSyncResult,
} from './services/driveSyncQueueService';
import {
  applyIncomingLanSyncPacket,
  broadcastLanSyncPacket,
  startLanSyncListener,
  updateLanSyncIdentity,
  type LanSyncPacket,
} from './services/lanSyncService';

const NativeBluetoothPrinter = registerPlugin<{
  listPairedDevices: () => Promise<{ devices: Array<{ name: string; address: string }> }>;
  connect: (opts: { address: string }) => Promise<{ connected: boolean; name: string; address: string }>;
  write: (opts: { dataBase64: string }) => Promise<{ ok: boolean }>;
  disconnect: () => Promise<{ connected: boolean }>;
  isConnected: () => Promise<{ connected: boolean; name?: string; address?: string }>;
}>('NusaPosBluetoothPrinter');

const NativeImagePicker = registerPlugin<{
  pickImage: (opts?: {
    maxWidth?: number;
    quality?: number;
    source?: 'gallery' | 'camera';
    format?: 'jpeg' | 'webp';
  }) => Promise<{
    cancelled: boolean;
    dataUrl?: string;
    mimeType?: string;
    width?: number;
    height?: number;
  }>;
}>('NusaPosImagePicker');

applyPlugin(jsPDF);

declare global {
  interface Window {
    __nusaposHandleAndroidBack?: () => 'handled' | 'exit';
    app?: {
      updateGoogleDriveSummaryUI?: (state: GoogleDriveLinkState) => void;
      reloadLocalDataAfterRestore?: () => Promise<void>;
      getActiveGoogleSessionContext?: (roleOverride?: string) => ActiveSessionContext;
      completeOnboardingSession?: (summary: {
        store: StoreBranch;
        storeName: string;
        ownerName: string;
        driveLinkState?: GoogleDriveLinkState;
      }) => Promise<void>;
      enterPosBranchFromGoogle?: (
        branch: StoreBranch,
        driveLinkState?: GoogleDriveLinkState
      ) => Promise<void>;
      openTransactionDetail?: (
        trxOrId: string | StoredTransaction,
        options?: { fromAdmin?: boolean; readOnly?: boolean }
      ) => void;
      onDriveSyncCompleted?: (result: PacedSyncResult) => Promise<void> | void;
      onLanSyncReceived?: () => Promise<void> | void;
      handleBackNavigation?: () => 'handled' | 'exit';
      [key: string]: unknown;
    };
  }
}

function isEditableSelectionTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, [contenteditable="true"], .allow-select')) {
    return true;
  }
  return false;
}

export default function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dbAdapterRef = useRef<DatabaseAdapter | null>(null);

  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingInitialStep, setOnboardingInitialStep] =
    useState<OnboardingStep>('google_gate');
  const [onboardingAllowDismiss, setOnboardingAllowDismiss] = useState(false);
  const [preverifiedAuth, setPreverifiedAuth] =
    useState<PreverifiedGoogleAuthPayload | null>(null);

  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveInitialTab, setDriveInitialTab] = useState<GoogleDriveModalTab>('backup');
  const [pacedSyncProgress, setPacedSyncProgress] = useState<PacedSyncProgress | null>(null);
  const [branchMonitorMountNode, setBranchMonitorMountNode] = useState<HTMLElement | null>(null);
  const [firebaseCashierModalOpen, setFirebaseCashierModalOpen] = useState(false);
  const [driveSession, setDriveSession] = useState<ActiveSessionContext>({
    role: 'cashier',
    branchId: null,
    branchName: 'Pusat',
  });

  const onboardingOpenRef = useRef(onboardingOpen);
  const onboardingAllowDismissRef = useRef(onboardingAllowDismiss);
  const driveModalOpenRef = useRef(driveModalOpen);

  useEffect(() => {
    onboardingOpenRef.current = onboardingOpen;
  }, [onboardingOpen]);

  useEffect(() => {
    onboardingAllowDismissRef.current = onboardingAllowDismiss;
  }, [onboardingAllowDismiss]);

  useEffect(() => {
    driveModalOpenRef.current = driveModalOpen;
  }, [driveModalOpen]);

  const handleLinkStateChanged = useCallback((state: GoogleDriveLinkState) => {
    window.app?.updateGoogleDriveSummaryUI?.(state);
  }, []);

  useEffect(() => {
    const dbAdapter = createRuntimeDatabaseAdapter();
    dbAdapterRef.current = dbAdapter;

    let scheduledSyncTimer: number | null = null;
    let scheduledSheetSyncTimer: number | null = null;

    const triggerPacedDriveSync = async (opts?: {
      silent?: boolean;
      allowInteractiveAuth?: boolean;
      skipSpreadsheet?: boolean;
      fast?: boolean;
    }): Promise<PacedSyncResult> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return {
          ok: false,
          skippedReason: 'OFFLINE',
          errorMessage: 'Perangkat sedang offline. Data tetap tersimpan aman di lokal.',
          batchesProcessed: 0,
          itemsMarkedSynced: 0,
          syncedTransactionIds: [],
          snapshotUploaded: false,
        };
      }
      const ctx = window.app?.getActiveGoogleSessionContext?.() ?? {
        role: 'cashier' as const,
        branchId: null,
        branchName: 'Pusat',
      };
      if (!ctx.branchId) {
        return {
          ok: false,
          skippedReason: 'INVALID_BRANCH',
          errorMessage: 'Cabang aktif belum tersedia.',
          batchesProcessed: 0,
          itemsMarkedSynced: 0,
          syncedTransactionIds: [],
          snapshotUploaded: false,
        };
      }
      const res = await syncBranchNowToGoogleDrive(dbAdapter, {
        branchId: ctx.branchId,
        deviceId: authClient.getOrCreateDeviceId(),
        role: ctx.role,
        allowInteractiveAuth: Boolean(opts?.allowInteractiveAuth),
        includeSpreadsheetAndBackup: true,
        skipSpreadsheet: Boolean(opts?.skipSpreadsheet),
        fast: Boolean(opts?.fast),
        chunkSize: opts?.fast ? 20 : 5,
        paceDelayMs: opts?.fast ? 0 : (opts?.silent ? 500 : 150),
        settleDelayMs: opts?.fast ? 0 : (opts?.silent ? 400 : 100),
        onProgress: (p) => setPacedSyncProgress(p),
      });
      if (res.ok) {
        await window.app?.onDriveSyncCompleted?.(res);
      }
      const latestLink = await getGoogleDriveLinkState(dbAdapter).catch(() => null);
      if (latestLink) {
        handleLinkStateChanged(latestLink);
      }
      return res;
    };

    const googleDriveBridge = {
      openCenter: () => {
        void syncPendingNusaTransactionsToFirestore(() =>
          dbAdapter.getAll<Transaction>('transactions')
        );
      },
      syncNow: async () => {
        if (!navigator.onLine) {
          return {
            ok: false,
            skippedReason: 'OFFLINE',
            errorMessage: 'Offline: transaksi tersimpan di lokal & akan disinkronkan saat online.',
            batchesProcessed: 0,
            itemsMarkedSynced: 0,
            syncedTransactionIds: [],
            snapshotUploaded: false,
          };
        }
        const synced = await syncPendingNusaTransactionsToFirestore(() =>
          dbAdapter.getAll<Transaction>('transactions')
        );
        return {
          ok: true,
          batchesProcessed: 1,
          itemsMarkedSynced: synced,
          syncedTransactionIds: [],
          snapshotUploaded: true,
        };
      },
      pullLatestForBranch: async (opts: {
        branchId: string | null;
        role?: 'admin' | 'cashier';
      }) => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return {
            ok: false,
            merged: false,
            skippedReason: 'NETWORK',
            backupFileIds: [],
            mergedTransactions: 0,
            mergedInventory: 0,
          };
        }
        const res = await pullBranchUpdatesFromGoogleDrive(dbAdapter, {
          branchId: opts?.branchId ?? null,
          role: opts?.role === 'admin' ? 'admin' : 'cashier',
          isOnline: true,
        });
        const latestLink = await getGoogleDriveLinkState(dbAdapter).catch(() => null);
        if (latestLink) {
          handleLinkStateChanged(latestLink);
        }
        return res;
      },
      scheduleDriveSync: () => {
        void syncPendingNusaTransactionsToFirestore(() =>
          dbAdapter.getAll<Transaction>('transactions')
        );
      },
      broadcastLanUpdate: (payload: Omit<LanSyncPacket, 'v' | 'deviceId' | 'sentAt'>) => {
        const deviceId = authClient.getOrCreateDeviceId();
        void broadcastLanSyncPacket({
          v: 1,
          deviceId,
          sentAt: Date.now(),
          ...payload,
        });
      },
      syncLanIdentity: (branchId: string) => {
        const deviceId = authClient.getOrCreateDeviceId();
        void updateLanSyncIdentity(branchId, deviceId);
      },
      onAdminTabChanged: (tab: string, mountNode: HTMLElement | null) => {
        setBranchMonitorMountNode(tab === 'branch_monitor' ? mountNode : null);
      },
      openRegister: () => {
        setFirebaseCashierModalOpen(true);
      },
      signInFromLogin: async () => {
        setFirebaseCashierModalOpen(true);
        return { ok: true, handedOffToModal: true };
      },
      isNativePlatform: () => {
        try {
          return Capacitor.isNativePlatform();
        } catch {
          return false;
        }
      },
      exportFileToDevice,
      nativeBluetoothPrinter: NativeBluetoothPrinter,
      nativeImagePicker: NativeImagePicker,
    };

    const localDeviceId = authClient.getOrCreateDeviceId();
    let stopLanListener: (() => Promise<void>) | null = null;
    void startLanSyncListener({
      branchId: '',
      deviceId: localDeviceId,
      onPacket: (payloadJson) => {
        const ctx = window.app?.getActiveGoogleSessionContext?.();
        void applyIncomingLanSyncPacket(dbAdapter, payloadJson, {
          activeBranchId: ctx?.branchId ?? null,
          localDeviceId,
        }).then((res) => {
          if (res.applied) {
            void window.app?.onLanSyncReceived?.();
          }
        });
      },
    }).then((stop) => {
      stopLanListener = stop;
    });

    const cleanup = initOriginalNusaPos({
      Chart,
      JsBarcode,
      Html5Qrcode,
      Html5QrcodeSupportedFormats,
      jsPDF,
      posLogic,
      syncEngine,
      authClient,
      branchIdentity,
      adminDashboardMetrics,
      backNavigation,
      dbAdapter,
      googleDriveBridge,
    });

    const appObj = window.app as Record<string, unknown> | undefined;
    const origProcessPayment = appObj?.processPayment;

    // Override submitKasirLogin, switchToAdminMode, and logoutKasir for Velo Hub role-based routing (zero device Admin PIN)
    if (appObj) {
      const enterAdminDirect = (tab = 'dashboard') => {
        const st = (appObj.state || {}) as Record<string, unknown>;
        st.currentMode = 'admin';
        st.isAdminAuthenticated = true;
        document.getElementById('view-login-kasir')?.classList.add('hidden');
        document.getElementById('modal-admin')?.classList.add('hidden');
        document.getElementById('app-kasir')?.classList.add('hidden');
        document.getElementById('app-admin')?.classList.remove('hidden');
        (appObj as { switchAdminTab?: (t: string) => void }).switchAdminTab?.(tab);
      };

      const enterKasirDirect = () => {
        const st = (appObj.state || {}) as Record<string, unknown>;
        st.currentMode = 'kasir';
        document.getElementById('view-login-kasir')?.classList.add('hidden');
        document.getElementById('app-admin')?.classList.add('hidden');
        document.getElementById('app-kasir')?.classList.remove('hidden');
        (appObj as { nav?: (tab: string) => void }).nav?.('pos');
      };

      appObj.switchToAdminMode = () => {
        const role = localStorage.getItem('velo_pos_hub_role') || 'pos_kasir';
        if (role === 'pos_admin' || role === 'owner') {
          enterAdminDirect('dashboard');
          return;
        }
        (appObj as { showToast?: (msg: string, type?: string) => void }).showToast?.(
          'Akses Menu Admin hanya untuk akun POS Admin dari Velo Hub.',
          'warning'
        );
      };

      const origLogoutKasir = appObj.logoutKasir as (() => Promise<void> | void) | undefined;
      appObj.logoutKasir = async () => {
        localStorage.removeItem('velo_pos_hub_role');
        if (typeof origLogoutKasir === 'function') {
          await origLogoutKasir.call(appObj);
        }
        document.getElementById('app-admin')?.classList.add('hidden');
        document.getElementById('app-kasir')?.classList.add('hidden');
        document.getElementById('view-login-kasir')?.classList.remove('hidden');
      };

      appObj.submitKasirLogin = async () => {
        const userInput = (document.getElementById('login-username') as HTMLInputElement | null)?.value?.trim() || '';
        const passInput = (document.getElementById('login-password') as HTMLInputElement | null)?.value || '';
        const errBox = document.getElementById('login-error-msg');
        if (errBox) {
          errBox.classList.add('hidden');
          errBox.textContent = '';
        }
        if (!userInput || !passInput) {
          if (errBox) {
            errBox.textContent = 'Email/Username dan Password wajib diisi.';
            errBox.classList.remove('hidden');
          }
          return;
        }

        const res = await signInCashierWithFirebase(userInput, passInput);
        if (!res.ok || !res.uid) {
          if (errBox) {
            errBox.textContent = res.error || 'Email atau password kasir salah.';
            errBox.classList.remove('hidden');
          }
          return;
        }

        const hubRole = res.role || 'pos_kasir';
        localStorage.setItem('velo_pos_hub_role', hubRole);

        const resolvedEmail = res.email || (userInput.includes('@') ? userInput : `${userInput}@kopinusantara.id`);
        const branchId = res.branchId || 'mart-pusat';
        const branchName = res.branchName || 'Mart Pusat';
        const cashierName = res.fullName || resolvedEmail.split('@')[0];
        const storeObj = {
          id: branchId,
          branch_id: branchId,
          name: branchName,
          address: 'VELO Enterprise',
          taxRate: 0,
          serviceRate: 0,
          terminalId: 'K01',
          cashierName,
          username: resolvedEmail,
        };
        if (typeof window.app?.enterPosBranchFromGoogle === 'function') {
          await window.app.enterPosBranchFromGoogle(storeObj);
        } else {
          await window.app?.completeOnboardingSession?.({
            store: storeObj,
            storeName: branchName,
            ownerName: cashierName,
          });
        }

        if (hubRole === 'pos_admin' || hubRole === 'owner') {
          enterAdminDirect('dashboard');
        } else {
          enterKasirDirect();
        }
      };
    }

    // Inline Midtrans Dynamic QRIS inside #payment-info-content (no extra popup modal)
    let qrisPollTimer: number | null = null;
    let qrisActiveOrderId: string | null = null;
    let qrisGenerating = false;

    const stopInlineQris = () => {
      if (qrisPollTimer !== null) {
        window.clearInterval(qrisPollTimer);
        qrisPollTimer = null;
      }
      qrisActiveOrderId = null;
      qrisGenerating = false;
    };

    const startInlineMidtransQris = async () => {
      const infoContent = document.getElementById('payment-info-content');
      const payBtn = document.getElementById('btn-process-pay') as HTMLButtonElement | null;
      const totalText = document.getElementById('payment-total-display')?.textContent || '0';
      const amount = Number(totalText.replace(/[^0-9]/g, '')) || 0;
      if (!infoContent || amount <= 0 || qrisGenerating) return;

      qrisGenerating = true;
      if (payBtn) {
        payBtn.disabled = true;
        payBtn.textContent = 'MENUNGGU PEMBAYARAN QRIS...';
      }
      infoContent.innerHTML = `
        <div class="flex flex-col items-center justify-center space-y-2 py-6">
          <div class="text-xs font-bold text-blue-700">Memuat QRIS Dinamis Midtrans...</div>
        </div>
      `;

      try {
        const hubCtrl = await fetchVeloPosHubControls();
        if (!hubCtrl.qrisGatewayEnabled) {
          stopInlineQris();
          if (payBtn) {
            payBtn.disabled = false;
            payBtn.textContent = 'BAYAR QRIS MANUAL';
          }
          infoContent.innerHTML = `
            <div class="p-4 text-center space-y-2">
              <p class="text-xs font-bold text-amber-700">QRIS Gateway sedang dinonaktifkan di Owner Hub</p>
              <p class="text-[11px] text-gray-600">Gunakan QRIS Manual atau Tunai untuk menyelesaikan transaksi.</p>
            </div>
          `;
          return;
        }
        const res = await createNusaPosMidtransQris({
          client_uuid: crypto.randomUUID(),
          items: [{ sku: 'MART-POS', name: 'Belanja NusaPOS', qty: 1, unit_price: amount }],
          customer_name: 'Pelanggan NusaPOS',
        });

        // Verify user didn't switch away from QRIS while loading
        const modalHidden = document.getElementById('modal-payment')?.classList.contains('hidden');
        if (modalHidden || !res.ok || !res.qr_image_url) {
          stopInlineQris();
          return;
        }

        qrisActiveOrderId = res.order_id;
        infoContent.innerHTML = `
          <div class="w-full flex flex-col items-center text-center space-y-2">
            <p class="text-xs font-extrabold text-gray-800">QRIS Dinamis Midtrans</p>
            <p class="text-[10px] font-mono text-blue-600">${res.order_id}</p>
            <img src="${res.qr_image_url}" alt="QRIS Midtrans" class="w-40 h-40 rounded-xl border border-blue-200 bg-white object-contain p-1" />
            <p class="text-sm font-extrabold text-blue-700">Rp ${Math.round(amount).toLocaleString('id-ID')}</p>
            <p class="text-[10px] font-bold text-emerald-600 animate-pulse">Menunggu pembayaran otomatis...</p>
            <div class="flex items-center gap-1 w-full">
              <input id="nusa-qr-url-input" type="text" readonly value="${res.qr_image_url}" class="flex-1 min-w-0 px-2 py-1 rounded border border-gray-200 bg-white text-[9px] font-mono text-gray-600" />
              <button id="nusa-qr-copy-btn" type="button" class="px-2 py-1 rounded bg-gray-800 text-white text-[9px] font-bold shrink-0">Salin</button>
            </div>
            <a href="https://simulator.sandbox.midtrans.com/v2/qris/index" target="_blank" rel="noreferrer" class="text-[10px] font-bold text-blue-600 underline">Simulator Bayar (Sandbox) →</a>
          </div>
        `;

        const copyBtn = document.getElementById('nusa-qr-copy-btn');
        const urlInput = document.getElementById('nusa-qr-url-input') as HTMLInputElement | null;
        copyBtn?.addEventListener('click', () => {
          if (urlInput) {
            urlInput.select();
            navigator.clipboard?.writeText(res.qr_image_url).catch(() => {});
            copyBtn.textContent = 'Tersalin ✓';
            setTimeout(() => {
              copyBtn.textContent = 'Salin';
            }, 2000);
          }
        });

        qrisPollTimer = window.setInterval(async () => {
          if (!qrisActiveOrderId) return;
          const isModalClosed = document.getElementById('modal-payment')?.classList.contains('hidden');
          if (isModalClosed) {
            stopInlineQris();
            return;
          }
          try {
            const status = await checkNusaPosMidtransStatus(qrisActiveOrderId);
            if (status === 'settlement' || status === 'capture') {
              stopInlineQris();
              if (payBtn) payBtn.disabled = false;
              if (typeof origProcessPayment === 'function') {
                (origProcessPayment as (...a: unknown[]) => unknown).apply(appObj, []);
              }
            } else if (status === 'expire' || status === 'cancel' || status === 'deny') {
              stopInlineQris();
              if (payBtn) {
                payBtn.disabled = false;
                payBtn.textContent = 'BAYAR QRIS';
              }
            }
          } catch {
            // Ignore transient poll errors
          }
        }, 3000);
      } catch {
        stopInlineQris();
        if (payBtn) {
          payBtn.disabled = false;
          payBtn.textContent = 'BAYAR QRIS';
        }
      } finally {
        qrisGenerating = false;
      }
    };

    const payBtnEl = document.getElementById('btn-process-pay');
    const modalPaymentEl = document.getElementById('modal-payment');

    const observer = new MutationObserver(() => {
      const modalHidden = modalPaymentEl?.classList.contains('hidden');
      const btnText = (payBtnEl?.textContent || '').toUpperCase();
      if (modalHidden || !btnText.includes('QRIS')) {
        if (qrisPollTimer !== null) stopInlineQris();
        return;
      }
      if (!qrisActiveOrderId && !qrisGenerating && btnText === 'BAYAR QRIS') {
        void startInlineMidtransQris();
      }
    });

    if (payBtnEl) {
      observer.observe(payBtnEl, { childList: true, characterData: true, subtree: true });
    }
    if (modalPaymentEl) {
      observer.observe(modalPaymentEl, { attributes: true, attributeFilter: ['class'] });
    }

    // Native app feel: block non-input text selection & long-press copy context menus
    const handleContextMenu = (e: MouseEvent) => {
      if (!isEditableSelectionTarget(e.target)) {
        e.preventDefault();
      }
    };
    const handleSelectStart = (e: Event) => {
      if (!isEditableSelectionTarget(e.target)) {
        e.preventDefault();
      }
    };
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('selectstart', handleSelectStart);

    // Unified Back button handler (Android hardware/gesture back + Browser popstate)
    const handleUnifiedBack = (): 'handled' | 'exit' => {
      if (driveModalOpenRef.current) {
        setDriveModalOpen(false);
        return 'handled';
      }
      if (onboardingOpenRef.current) {
        if (onboardingAllowDismissRef.current) {
          setOnboardingOpen(false);
          setPreverifiedAuth(null);
        }
        return 'handled';
      }
      return window.app?.handleBackNavigation?.() ?? 'handled';
    };

    window.__nusaposHandleAndroidBack = handleUnifiedBack;

    // Seed browser history sentinel so accidental browser Back stays inside the app
    try {
      if (!window.history.state || !window.history.state.nusaposGuard) {
        window.history.pushState({ nusaposGuard: true }, '', window.location.href);
      }
    } catch {
      // Ignore restricted history API contexts
    }

    const handlePopState = () => {
      const outcome = handleUnifiedBack();
      if (outcome === 'handled') {
        try {
          window.history.pushState({ nusaposGuard: true }, '', window.location.href);
        } catch {
          // Ignore restricted history API contexts
        }
      }
    };
    window.addEventListener('popstate', handlePopState);

    const checkHasPendingDriveWork = async (): Promise<boolean> => {
      const [pendingRows, txRows, backupPending] = await Promise.all([
        dbAdapter.getAll('pending_uploads').catch(() => []),
        dbAdapter.getAll('transactions').catch(() => []),
        hasPendingFullDriveBackup(dbAdapter),
      ]);
      return (
        pendingRows.length > 0 ||
        txRows.some((t) => !(t as { synced?: boolean })?.synced) ||
        backupPending
      );
    };

    const runScheduledBackupIfDue = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const ls = await getGoogleDriveLinkState(dbAdapter);
      if (!isScheduledBackupDue(ls)) return;
      const token =
        getInMemoryGoogleAccessToken() ??
        (await ensureActiveDriveToken({
          emailHint: ls.googleEmail,
          allowInteractive: false,
        }).catch(() => null));
      if (!token) return;
      const ctx = window.app?.getActiveGoogleSessionContext?.() ?? {
        role: 'cashier' as const,
        branchId: null,
        branchName: 'Pusat',
      };
      if (!ctx.branchId) return;
      await performBackupToGoogleDrive(dbAdapter, token, {
        branchId: ctx.branchId,
        scope: ctx.role === 'admin' ? 'full_database' : 'branch',
        reason: 'scheduled',
        createdByRole: ctx.role,
        createdByGoogleEmail: ls.googleEmail,
        upsertLive: true,
      });
      const refreshed = await getGoogleDriveLinkState(dbAdapter);
      handleLinkStateChanged(refreshed);
    };

    // Hydrate persisted Drive link summary on startup & attempt zero-UI Android token recovery
    void dbAdapter
      .open()
      .then(() => getGoogleDriveLinkState(dbAdapter))
      .then(async (ls) => {
        handleLinkStateChanged(ls);
        if (ls.googleEmail && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          const recoveredToken = await ensureActiveDriveToken({
            emailHint: ls.googleEmail,
            allowInteractive: false,
          }).catch(() => null);
          if (recoveredToken) {
            if (await checkHasPendingDriveWork()) {
              void triggerPacedDriveSync({ silent: true });
            } else {
              void runScheduledBackupIfDue().catch(() => {});
            }
          }
        }
      })
      .catch(() => {});

    // Direct Google OAuth in-memory session observer (zero Firebase)
    const unsubscribeGoogleAuth = initGoogleAuthObserver(
      () => {
        void getGoogleDriveLinkState(dbAdapter).then(handleLinkStateChanged).catch(() => {});
        void triggerPacedDriveSync({ silent: true });
      },
      (status) => {
        if (status === 'expired' || status === 'revoked') {
          void updateGoogleDriveLinkStatus(dbAdapter, status)
            .then(handleLinkStateChanged)
            .catch(() => {});
        }
      }
    );

    // Paced offline-to-online Google Drive sync when network returns (with settle delay + 1 retry)
    let reconnectSettleTimer: number | null = null;
    let reconnectRetryTimer: number | null = null;
    const handleOnlineReconnect = () => {
      if (reconnectSettleTimer !== null) window.clearTimeout(reconnectSettleTimer);
      if (reconnectRetryTimer !== null) window.clearTimeout(reconnectRetryTimer);
      reconnectSettleTimer = window.setTimeout(() => {
        reconnectSettleTimer = null;
        void triggerPacedDriveSync({ silent: true }).then((res) => {
          if (res.ok) {
            void runScheduledBackupIfDue().catch(() => {});
            // Follow-up pull so if Kasir 1 finished uploading blackout transactions slightly later, Kasir 2 still receives them
            window.setTimeout(() => {
              if (!navigator.onLine) return;
              const ctx = window.app?.getActiveGoogleSessionContext?.();
              if (!ctx?.branchId) return;
              void googleDriveBridge
                .pullLatestForBranch({ branchId: ctx.branchId, role: ctx.role })
                .then((pullRes) => {
                  if (pullRes?.ok && pullRes?.merged) {
                    void window.app?.onDriveSyncCompleted?.({
                      ok: true,
                      batchesProcessed: 0,
                      itemsMarkedSynced: 0,
                      snapshotUploaded: false,
                      mergedRemote: true,
                      pulledTransactions: pullRes.mergedTransactions,
                      pulledInventory: pullRes.mergedInventory,
                    });
                  }
                })
                .catch(() => {});
            }, 6000);
          } else if (res.errorCode === 'NETWORK' && navigator.onLine) {
            reconnectRetryTimer = window.setTimeout(() => {
              reconnectRetryTimer = null;
              if (navigator.onLine) {
                void triggerPacedDriveSync({ silent: true });
              }
            }, 5000);
          }
        });
      }, 1200);
    };
    window.addEventListener('online', handleOnlineReconnect);

    const handleVisibilityResume = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void (async () => {
        await dbAdapter.open();
        if (await checkHasPendingDriveWork()) {
          await triggerPacedDriveSync({ silent: true });
        } else {
          await runScheduledBackupIfDue();
        }
      })().catch(() => {});
    };
    document.addEventListener('visibilitychange', handleVisibilityResume);

    // Background paced sync (every 2 minutes when online & Drive connected)
    const pacedSyncTimer = window.setInterval(() => {
      void triggerPacedDriveSync({ silent: true });
    }, 2 * 60 * 1000);

    // Background scheduled auto-backup evaluator (runs every 5 minutes when online & token active)
    const autoBackupTimer = window.setInterval(() => {
      void runScheduledBackupIfDue().catch(() => {});
    }, 5 * 60 * 1000);

    // Direct fast Firestore sync on startup & reconnect (bypasses slow Google Drive polling)
    void syncPendingNusaTransactionsToFirestore(() => dbAdapter.getAll<Transaction>('transactions'));

    return () => {
      observer.disconnect();
      stopInlineQris();
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('selectstart', handleSelectStart);
      window.removeEventListener('popstate', handlePopState);
      delete window.__nusaposHandleAndroidBack;
      window.removeEventListener('online', handleOnlineReconnect);
      document.removeEventListener('visibilitychange', handleVisibilityResume);
      if (reconnectSettleTimer !== null) {
        window.clearTimeout(reconnectSettleTimer);
      }
      if (reconnectRetryTimer !== null) {
        window.clearTimeout(reconnectRetryTimer);
      }
      if (scheduledSyncTimer !== null) {
        window.clearTimeout(scheduledSyncTimer);
      }
      if (scheduledSheetSyncTimer !== null) {
        window.clearTimeout(scheduledSheetSyncTimer);
      }
      if (stopLanListener) {
        void stopLanListener();
      }
      window.clearInterval(pacedSyncTimer);
      window.clearInterval(autoBackupTimer);
      unsubscribeGoogleAuth();
      if (typeof cleanup === 'function') cleanup();
      dbAdapter.close();
    };
  }, [handleLinkStateChanged]);

  return (
    <>
      <div
        ref={containerRef}
        className="h-full w-full"
        dangerouslySetInnerHTML={{ __html: nusaPosMarkup }}
      />
      {dbAdapterRef.current && (
        <OnboardingSetupModal
          open={onboardingOpen}
          dbAdapter={dbAdapterRef.current}
          initialStep={onboardingInitialStep}
          preverifiedAuth={preverifiedAuth}
          allowDismiss={onboardingAllowDismiss}
          onDismiss={() => {
            setOnboardingOpen(false);
            setPreverifiedAuth(null);
          }}
          onEnterExistingBranch={async (branch, linkState) => {
            setOnboardingOpen(false);
            setPreverifiedAuth(null);
            if (linkState) {
              handleLinkStateChanged(linkState);
            }
            await window.app?.enterPosBranchFromGoogle?.(branch, linkState);
          }}
          onCompleted={async (summary) => {
            setOnboardingOpen(false);
            setPreverifiedAuth(null);
            if (summary.driveLinkState) {
              handleLinkStateChanged(summary.driveLinkState);
            }
            await window.app?.completeOnboardingSession?.(summary);
          }}
        />
      )}
      {dbAdapterRef.current && (
        <GoogleDriveCenterModal
          open={driveModalOpen}
          onClose={() => setDriveModalOpen(false)}
          dbAdapter={dbAdapterRef.current}
          session={driveSession}
          initialTab={driveInitialTab}
          pacedSyncProgress={pacedSyncProgress}
          onDatabaseRestored={async () => {
            await window.app?.reloadLocalDataAfterRestore?.();
            setOnboardingOpen(false);
          }}
          onLinkStateChanged={handleLinkStateChanged}
        />
      )}
      {dbAdapterRef.current &&
        branchMonitorMountNode &&
        createPortal(
          <AdminBranchMonitorPage
            dbAdapter={dbAdapterRef.current}
            onLinkStateChanged={handleLinkStateChanged}
            onSelectTransaction={(tx) => {
              window.app?.openTransactionDetail?.(tx, { fromAdmin: true, readOnly: true });
            }}
          />,
          branchMonitorMountNode
        )}
      <FirebaseCashierAuthModal
        open={firebaseCashierModalOpen}
        onClose={() => setFirebaseCashierModalOpen(false)}
        onSuccess={async (info) => {
          setFirebaseCashierModalOpen(false);
          const branchId = info.branchName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'mart-pusat';
          const storeObj = {
            id: branchId,
            branch_id: branchId,
            name: info.branchName,
            address: 'VELO Enterprise',
            taxRate: 0,
            serviceRate: 0,
            terminalId: 'K01',
            cashierName: info.cashierName,
            username: info.email,
          };
          if (typeof window.app?.enterPosBranchFromGoogle === 'function') {
            await window.app.enterPosBranchFromGoogle(storeObj);
          } else {
            await window.app?.completeOnboardingSession?.({
              store: storeObj,
              storeName: info.branchName,
              ownerName: info.cashierName,
            });
          }
          document.getElementById('view-login-kasir')?.classList.add('hidden');
          document.getElementById('app-admin')?.classList.add('hidden');
          document.getElementById('app-kasir')?.classList.remove('hidden');
          (window.app as { nav?: (tab: string) => void } | undefined)?.nav?.('pos');
        }}
      />
    </>
  );
}
