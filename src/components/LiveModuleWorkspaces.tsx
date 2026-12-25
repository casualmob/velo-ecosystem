import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  KeyRound,
  Laptop,
  LayoutGrid,
  MapPin,
  Power,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { paginateItems, VELO_APP_INFO } from '../../packages/shared/src/pricing';
import type {
  BranchUnitRecord,
  ModuleOpsState,
  OfflineSyncOp,
  UserAccountRecord,
  UserRole,
  VeloModuleId,
} from '../../packages/shared/src/types';
import { PaginationBar } from './PaginationBar';
import { veloFetch } from '../utils/veloApi';
import { VeloAppIcon } from './VeloAppIcons';
import { VeloPosModule } from '../modules/VeloPosModule';
import { VeloFlowModule } from '../modules/VeloFlowModule';
import { VeloHrisModule } from '../modules/VeloHrisModule';
import { VeloEssModule } from '../modules/VeloEssModule';

interface LiveModuleWorkspaceProps {
  moduleId: VeloModuleId;
  accounts: UserAccountRecord[];
  branches: BranchUnitRecord[];
  isOfflineMode: boolean;
  onToggleOffline: () => void;
  onEnqueueOp: (
    module: VeloModuleId,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<void>;
  pendingOps: OfflineSyncOp[];
  onFlushQueue: () => Promise<void>;
  onRefreshHub: () => Promise<void>;
  onClose: () => void;
}

const MODULE_ROLE_OPTIONS: Record<VeloModuleId, Array<{ role: UserRole; label: string }>> = {
  pos: [
    { role: 'pos_admin', label: 'POS Admin (Kelola Menu, Struk & Harga)' },
    { role: 'pos_kasir', label: 'POS Kasir (Transaksi Harian & Shift)' },
  ],
  flow: [
    { role: 'flow_crew', label: 'Flow Crew (Input Opname Gudang)' },
    { role: 'flow_pengawas', label: 'Flow Pengawas (Approval Mutasi & BOM)' },
    { role: 'flow_admin', label: 'Flow Admin (Pelanggan & Piutang)' },
    { role: 'flow_finance', label: 'Flow Finance (Tagihan & Retur)' },
  ],
  hris: [{ role: 'hris_admin', label: 'HRIS Admin (Shift, Absensi & Payroll)' }],
  ess: [{ role: 'ess_karyawan', label: 'ESS Karyawan (Absensi Wajah & GPS HP)' }],
};

const INSTALLER_PACKAGES: Record<
  VeloModuleId,
  Array<{ target: string; filename: string; notes: string; icon: 'desktop' | 'mobile' }>
> = {
  pos: [
    {
      target: 'Windows Desktop (.exe)',
      filename: 'Velo-Suite-Setup.exe',
      notes: 'Installer Electron (Hub + POS + Flow + HRIS) dengan SQLite lokal & cetak thermal',
      icon: 'desktop',
    },
    {
      target: 'Android Tablet / HP (.apk)',
      filename: 'Velo-Operations.apk',
      notes: 'Build Capacitor 8 untuk kasir mobile POS, Bluetooth printer & multi-role',
      icon: 'mobile',
    },
  ],
  flow: [
    {
      target: 'Windows Desktop (.exe)',
      filename: 'Velo-Suite-Setup.exe',
      notes: 'Installer Desktop (login role Crew/Pengawas/Admin/Finance otomatis masuk Velo Flow)',
      icon: 'desktop',
    },
    {
      target: 'Android Gudang (.apk)',
      filename: 'Velo-Operations.apk',
      notes: 'Scanner stok opname Crew & Approval Pengawas di HP/Tablet Android',
      icon: 'mobile',
    },
  ],
  hris: [
    {
      target: 'Khusus Desktop Windows (.exe)',
      filename: 'Velo-Suite-Setup.exe',
      notes: 'Database karyawan, jadwal shift kasir/gudang & rekap payroll',
      icon: 'desktop',
    },
  ],
  ess: [
    {
      target: 'Khusus HP Android (.apk)',
      filename: 'Velo-ESS.apk',
      notes: 'APK ringan khusus karyawan untuk absensi Face Recognition & GPS',
      icon: 'mobile',
    },
  ],
};

const OPS_CACHE_KEY = 'velo_module_ops_cache_v1';

const FALLBACK_OPS_STATE: ModuleOpsState = {
  products: [],
  materials: [],
  sales: [],
  flowLedger: [],
  employees: [],
  attendances: [],
};

export function LiveModuleWorkspaces({
  moduleId,
  accounts,
  branches,
  isOfflineMode,
  onToggleOffline,
  onEnqueueOp,
  pendingOps,
  onFlushQueue,
  onRefreshHub,
  onClose,
}: LiveModuleWorkspaceProps) {
  const info = VELO_APP_INFO[moduleId];
  const roleOptions = MODULE_ROLE_OPTIONS[moduleId];
  const installers = INSTALLER_PACKAGES[moduleId];

  const [activeTab, setActiveTab] = useState<'workspace' | 'roles' | 'install'>('workspace');
  const [opsState, setOpsState] = useState<ModuleOpsState>(() => {
    try {
      const raw = localStorage.getItem(OPS_CACHE_KEY);
      return raw ? (JSON.parse(raw) as ModuleOpsState) : FALLBACK_OPS_STATE;
    } catch {
      return FALLBACK_OPS_STATE;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(OPS_CACHE_KEY, JSON.stringify(opsState));
    } catch {
      // ignore storage quota errors
    }
  }, [opsState]);

  useEffect(() => {
    if (isOfflineMode) return;
    let active = true;
    veloFetch('/api/modules/state')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; moduleOps?: ModuleOpsState } | null) => {
        if (active && data?.ok && data.moduleOps) {
          setOpsState(data.moduleOps);
        }
      })
      .catch(() => {
        // remain on cached offline state
      });
    return () => {
      active = false;
    };
  }, [isOfflineMode, moduleId, pendingOps.length]);
  const [page, setPage] = useState(1);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole>(roleOptions[0].role);
  const [selectedUnitId, setSelectedUnitId] = useState(branches[0]?.id ?? 'unit-kemang');
  const [pinCode, setPinCode] = useState('1234');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPin, setEditPin] = useState('');
  const [editRole, setEditRole] = useState<UserRole>(roleOptions[0].role);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const moduleAccounts = useMemo(
    () => accounts.filter((a) => a.appModule === moduleId),
    [accounts, moduleId],
  );
  const pagedAccounts = paginateItems(moduleAccounts, page, 4);

  const pairingToken = `PAIR-${moduleId.toUpperCase()}-2026-KOPINUSANTARA`;

  async function handleAddEmployee(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim() || !username.trim()) return;
    setBusy(true);
    try {
      const res = await veloFetch('/api/hub/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim(),
          role: selectedRole,
          appModule: moduleId,
          assignedUnitId: selectedUnitId,
          pinCode: pinCode.trim() || '1234',
        }),
      });
      if (res.ok) {
        setFullName('');
        setUsername('');
        await onRefreshHub();
        setStatusMessage(`Karyawan baru (${selectedRole}) berhasil ditambahkan ke ${info.name}.`);
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusMessage(err.error || 'Role tidak tercakup pada paket aktif Anda.');
      }
    } catch {
      setStatusMessage('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(acc: UserAccountRecord) {
    setBusy(true);
    try {
      const res = await veloFetch(`/api/hub/accounts/${acc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !acc.active }),
      });
      if (res.ok) {
        await onRefreshHub();
        setStatusMessage(
          !acc.active
            ? `Akses ${acc.username} diaktifkan.`
            : `Akses ${acc.username} dinonaktifkan.`,
        );
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusMessage(err.error || 'Gagal memperbarui status akun.');
      }
    } catch {
      setStatusMessage('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRoleAndPin(accId: string) {
    setBusy(true);
    try {
      const res = await veloFetch(`/api/hub/accounts/${accId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: editRole, pinCode: editPin || '1234' }),
      });
      if (res.ok) {
        setEditingId(null);
        await onRefreshHub();
        setStatusMessage('Role dan PIN akses karyawan diperbarui.');
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusMessage(err.error || 'Role tidak tercakup pada paket aktif.');
      }
    } catch {
      setStatusMessage('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEmployee(acc: UserAccountRecord) {
    setBusy(true);
    try {
      const res = await veloFetch(`/api/hub/accounts/${acc.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await onRefreshHub();
        setStatusMessage(`Akun ${acc.username} dihapus dari ${info.name}.`);
      }
    } catch {
      setStatusMessage('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadBinaryInstaller(filename: string) {
    const baseUrl =
      (import.meta.env.VITE_INSTALLER_BASE_URL as string | undefined)?.trim().replace(/\/$/, '') ??
      '';
    const downloadUrl = baseUrl ? `${baseUrl}/${filename}` : `/downloads/${filename}`;

    if (baseUrl) {
      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
      setStatusMessage(`Mengunduh installer asli ${filename} dari ${baseUrl}...`);
      return;
    }

    try {
      const probe = await fetch(downloadUrl, { method: 'HEAD' });
      const contentType = probe.headers.get('content-type') || '';
      if (probe.ok && !contentType.includes('text/html')) {
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setStatusMessage(`Mengunduh installer ${filename}...`);
        return;
      }
    } catch {
      // fallback message below
    }

    setStatusMessage(
      `Installer ${filename} belum tersedia di server. Jalankan "npm run build:exe" / GitHub Actions (.github/workflows/build-installers.yml) lalu taruh file di public/downloads/ atau isi VITE_INSTALLER_BASE_URL di .env.`,
    );
  }

  async function handleDownloadInstallerConfig(filename: string, target: string) {
    const configPayload = {
      app: info.name,
      targetPlatform: target,
      installerFile: filename,
      pairingToken,
      syncEndpoint: `${window.location.origin}/api/sync/op`,
      assignedBranches: branches.map((b) => ({ id: b.id, name: b.name, category: b.category })),
      allowedRoles: roleOptions.map((r) => r.role),
    };
    const blob = new Blob([JSON.stringify(configPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.pairing.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    await onEnqueueOp(moduleId, 'device_pairing_installer', {
      actor: 'Owner Hub',
      role: 'owner',
      unitName: branches[0]?.name ?? 'Cabang Kemang',
      target: `${filename} (${pairingToken})`,
    });
    setStatusMessage(`Paket konfigurasi & installer ${filename} siap dipasang di perangkat.`);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Kelola & Pasang ${info.name}`}
    >
      <div className="w-full max-w-5xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50/80">
          <div className="flex items-center gap-3.5">
            <VeloAppIcon moduleId={moduleId} className="w-11 h-11" />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {info.name} — Workspace Operasional &amp; Manajemen
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleOffline}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
                isOfflineMode
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {isOfflineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              {isOfflineMode ? 'Offline' : 'Online'}
            </button>
            <button
              type="button"
              onClick={onFlushQueue}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync FIFO ({pendingOps.filter((o) => o.status !== 'synced').length})
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={`Tutup ${info.name}`}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="px-6 pt-3 flex items-center gap-2 border-b border-slate-100 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('workspace')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'workspace'
                ? 'border-[#4E65FF] text-[#4E65FF]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Workspace {info.name}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('roles')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'roles'
                ? 'border-[#4E65FF] text-[#4E65FF]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Kelola Role &amp; Karyawan ({moduleAccounts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('install')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'install'
                ? 'border-[#4E65FF] text-[#4E65FF]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Download className="w-4 h-4" />
            <span>Pasang Aplikasi (.exe / .apk)</span>
          </button>
        </div>

        <div className="p-6 overflow-y-auto velo-scrollbar space-y-5">
          {statusMessage && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {activeTab === 'workspace' && (
            <>
              {moduleId === 'pos' && (
                <VeloPosModule
                  opsState={opsState}
                  isOfflineMode={isOfflineMode}
                  onEnqueueOp={onEnqueueOp}
                  onUpdateOpsState={setOpsState}
                />
              )}
              {moduleId === 'flow' && (
                <VeloFlowModule
                  opsState={opsState}
                  isOfflineMode={isOfflineMode}
                  onEnqueueOp={onEnqueueOp}
                  onUpdateOpsState={setOpsState}
                />
              )}
              {moduleId === 'hris' && (
                <VeloHrisModule
                  opsState={opsState}
                  isOfflineMode={isOfflineMode}
                  onEnqueueOp={onEnqueueOp}
                  onUpdateOpsState={setOpsState}
                />
              )}
              {moduleId === 'ess' && (
                <VeloEssModule
                  opsState={opsState}
                  isOfflineMode={isOfflineMode}
                  onEnqueueOp={onEnqueueOp}
                  onUpdateOpsState={setOpsState}
                />
              )}
            </>
          )}

          {activeTab === 'roles' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Provisioning Form for this module */}
              <form
                onSubmit={handleAddEmployee}
                className="lg:col-span-5 rounded-2xl bg-[#F8F9FD] border border-slate-200 p-4 space-y-3 h-fit"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <UserPlus className="w-4 h-4 text-[#4E65FF]" />
                  <span>Tambah Admin / Karyawan {info.name}</span>
                </div>

                <div>
                  <label htmlFor="mod-emp-name" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Nama Karyawan
                  </label>
                  <input
                    id="mod-emp-name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: Dita Maharani"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="mod-emp-user" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Username Login
                    </label>
                    <input
                      id="mod-emp-user"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="dita_pos"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="mod-emp-pin" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      PIN Aplikasi
                    </label>
                    <input
                      id="mod-emp-pin"
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="mod-emp-role" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Role di {info.name}
                  </label>
                  <select
                    id="mod-emp-role"
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value as UserRole)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    {roleOptions.map((opt) => (
                      <option key={opt.role} value={opt.role}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="mod-emp-unit" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Cabang / Gudang Penempatan
                  </label>
                  <select
                    id="mod-emp-unit"
                    value={selectedUnitId}
                    onChange={(e) => setSelectedUnitId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.category.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-semibold transition-colors"
                >
                  Simpan &amp; Terbitkan Akses {info.name}
                </button>
              </form>

              {/* Employee List for this module */}
              <div className="lg:col-span-7 space-y-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900">
                      Daftar Akun &amp; Role {info.name}
                    </h3>
                  </div>

                  {pagedAccounts.items.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Belum ada karyawan terdaftar untuk modul {info.name}. Tambahkan melalui formulir di samping.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {pagedAccounts.items.map((acc) => {
                        const isEditing = editingId === acc.id;
                        return (
                          <div key={acc.id} className="py-3 space-y-2">
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-slate-900 truncate">
                                  {acc.fullName}{' '}
                                  <span className="text-slate-400 font-normal">@{acc.username}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                  Role: <strong className="text-[#4E65FF]">{acc.role}</strong> ·{' '}
                                  {acc.assignedUnitName} · PIN: {acc.pinCode ?? '1234'}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingId(null);
                                    } else {
                                      setEditingId(acc.id);
                                      setEditRole(acc.role);
                                      setEditPin(acc.pinCode ?? '1234');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-[11px] font-semibold"
                                >
                                  <KeyRound className="w-3 h-3" />
                                  Ubah
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleActive(acc)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                                    acc.active
                                      ? 'bg-emerald-50 text-emerald-700 hover:bg-rose-50 hover:text-rose-700'
                                      : 'bg-rose-50 text-rose-600 hover:bg-emerald-50 hover:text-emerald-700'
                                  }`}
                                >
                                  <Power className="w-3 h-3" />
                                  {acc.active ? 'Aktif' : 'Nonaktif'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  aria-label={`Hapus ${acc.username}`}
                                  onClick={() => handleDeleteEmployee(acc)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {isEditing && (
                              <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-2.5 rounded-xl">
                                <select
                                  value={editRole}
                                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                                >
                                  {roleOptions.map((opt) => (
                                    <option key={opt.role} value={opt.role}>
                                      {opt.role}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  value={editPin}
                                  onChange={(e) => setEditPin(e.target.value)}
                                  placeholder="PIN"
                                  className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs tabular-nums"
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleSaveRoleAndPin(acc.id)}
                                  className="px-3 py-1 rounded-lg bg-[#4E65FF] text-white text-xs font-semibold"
                                >
                                  Simpan
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <PaginationBar
                    currentPage={pagedAccounts.currentPage}
                    totalPages={pagedAccounts.totalPages}
                    totalItems={pagedAccounts.totalItems}
                    onPageChange={setPage}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'install' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#EFF2FF] border border-indigo-100 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#4E65FF]">
                    Token Pairing &amp; Sinkronisasi Perangkat {info.name}
                  </div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                    {pairingToken}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Masukkan token ini saat pertama kali memasang {info.name} agar akun karyawan dan
                    cabang otomatis tersinkron.
                  </div>
                </div>
                <span className="text-xs font-semibold text-emerald-700 bg-white px-3 py-1.5 rounded-xl border border-emerald-200">
                  Endpoint Sync Siap
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {installers.map((inst) => (
                  <div
                    key={inst.filename}
                    className="rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4 bg-white"
                  >
                    <div className="flex items-start gap-3">
                      <span className="w-10 h-10 rounded-xl bg-[#EFF2FF] text-[#4E65FF] flex items-center justify-center shrink-0">
                        {inst.icon === 'desktop' ? (
                          <Laptop className="w-5 h-5" />
                        ) : (
                          <Smartphone className="w-5 h-5" />
                        )}
                      </span>
                      <div>
                        <div className="text-sm font-bold text-slate-900">{inst.target}</div>
                        <div className="text-xs font-medium text-[#4E65FF] mt-0.5">
                          {inst.filename}
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5">{inst.notes}</p>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadBinaryInstaller(inst.filename)}
                        className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        Unduh Installer Asli ({inst.filename.endsWith('.exe') ? '.exe' : '.apk'})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadInstallerConfig(inst.filename, inst.target)}
                        className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        Unduh Config Pairing (.json)
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {moduleId === 'ess' && (
                <div className="rounded-2xl bg-violet-50 border border-violet-200 p-4 flex items-start gap-3 text-xs text-violet-900">
                  <ShieldAlert className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>Kebijakan Privasi Velo ESS:</strong> Perangkat Android ESS melakukan
                    absensi Face-API &amp; validasi geofence GPS (<MapPin className="w-3 h-3 inline" />{' '}
                    Leaflet). Aktivitas absensi ESS dikecualikan secara otomatis dari Audit Log Owner Hub.
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
