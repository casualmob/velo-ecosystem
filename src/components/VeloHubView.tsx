import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  Check,
  CheckCheck,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Info,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  MailCheck,
  Menu,
  MoreVertical,
  Pencil,
  Plus,
  Power,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { verifyLicensePayload } from '../../packages/shared/src/license';
import {
  formatIdr,
  getAllowedModulesForLicense,
  getEffectivePlanId,
  getPlanById,
  hasModuleAccessWithPlans,
  paginateItems,
  VELO_APP_INFO,
} from '../../packages/shared/src/pricing';
import type {
  ApprovalBatchItem,
  BranchUnitRecord,
  HubNotificationItem,
  HubStateSnapshot,
  OfflineSyncOp,
  PlanId,
  UserAccountRecord,
  UserRole,
  VeloModuleId,
  WarehouseCategory,
} from '../../packages/shared/src/types';
import {
  filterHubAccounts,
  filterHubApprovals,
  filterHubAuditLogs,
  filterHubBranches,
  filterHubReportRows,
  filterPricingPlans,
} from '../utils/searchFilters';
import { BUNDLED_AVATARS, getPersonAvatarUrl } from '../utils/avatars';
import { buildHubSummaryReport } from '../utils/reportBuilders';
import { veloFetch } from '../utils/veloApi';
import { downloadExcelReport, downloadPdfReport, KelolaRevenueChart } from './KelolaCharts';
import { LiveModuleWorkspaces } from './LiveModuleWorkspaces';
import { LiveQrisCheckoutCard } from './LiveQrisCheckoutCard';
import { PaginationBar } from './PaginationBar';
import { ProfileSecurityPanel } from './ProfileSecurityPanel';
import { VeloAppIcon, VeloHubLogo } from './VeloAppIcons';

type HubNavId =
  | 'dashboard'
  | 'branches'
  | 'approvals'
  | 'accounts'
  | 'audit'
  | 'analytics'
  | 'subscription';

interface VeloHubViewProps {
  snapshot: HubStateSnapshot;
  pendingOps: OfflineSyncOp[];
  isOfflineMode: boolean;
  onToggleOffline: () => void;
  onSwitchToSubs: () => void;
  onLogout: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onEnqueueOp: (
    module: VeloModuleId,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<void>;
  onFlushQueue: () => Promise<void>;
  onSetSnapshot: (next: HubStateSnapshot) => void;
  onResetDemoData?: () => void;
}

const WEEKDAY_META: Array<{ day: string; note: string }> = [
  { day: 'Sen', note: 'Review stok awal minggu & cek kesiapan operasional cabang' },
  { day: 'Sel', note: 'Rekonsiliasi transaksi kasir POS & pengecekan mutasi gudang' },
  { day: 'Rab', note: 'Tinjauan approval batch lintas modul & stok pengaman' },
  { day: 'Kam', note: 'Pengingat jadwal shift & persiapan rekap payroll tim' },
  { day: 'Jum', note: 'Evaluasi performa mingguan & arsip laporan operasional' },
];

function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getGlobalWeekSchedule(weekOffset: number) {
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = formatLocalIsoDate(todayMidnight);
  const dow = todayMidnight.getDay();
  const mondayDelta = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(todayMidnight);
  monday.setDate(todayMidnight.getDate() + mondayDelta + weekOffset * 7);

  const monthFmt = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric' });
  const shortMonthFmt = new Intl.DateTimeFormat('id-ID', { month: 'short' });
  const fullDateFmt = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const days = WEEKDAY_META.map((meta, idx) => {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + idx);
    const iso = formatLocalIsoDate(dt);
    return {
      iso,
      day: meta.day,
      dateNum: dt.getDate(),
      monthShort: shortMonthFmt.format(dt),
      fullDateLabel: fullDateFmt.format(dt),
      note: meta.note,
      isToday: iso === todayIso,
    };
  });

  const firstLabel = monthFmt.format(monday);
  const friday = new Date(monday);
  friday.setDate(monday.getDate() + 4);
  const lastLabel = monthFmt.format(friday);
  const rangeMonthLabel =
    firstLabel === lastLabel ? firstLabel : `${shortMonthFmt.format(monday)}–${lastLabel}`;

  return { days, rangeMonthLabel, todayIso };
}

const ROLE_OPTIONS: Array<{ role: UserRole; module: VeloModuleId; label: string }> = [
  { role: 'pos_kasir', module: 'pos', label: 'POS Kasir (Velo POS)' },
  { role: 'pos_admin', module: 'pos', label: 'POS Admin (Velo POS)' },
  { role: 'flow_crew', module: 'flow', label: 'Flow Crew — Opname (Velo Flow)' },
  { role: 'flow_pengawas', module: 'flow', label: 'Flow Pengawas — Approval (Velo Flow)' },
  { role: 'flow_admin', module: 'flow', label: 'Flow Admin — Piutang (Velo Flow)' },
  { role: 'flow_finance', module: 'flow', label: 'Flow Finance — Tagihan/Retur (Velo Flow)' },
  { role: 'hris_admin', module: 'hris', label: 'HRIS Admin — Payroll (Velo HRIS)' },
  { role: 'ess_karyawan', module: 'ess', label: 'ESS Karyawan — Absen HP (Velo ESS)' },
];

export function VeloHubView({
  snapshot,
  pendingOps,
  isOfflineMode,
  onToggleOffline,
  onSwitchToSubs,
  onLogout,
  onRefresh,
  onEnqueueOp,
  onFlushQueue,
  onSetSnapshot,
  onResetDemoData,
}: VeloHubViewProps) {
  const [activeNav, setActiveNav] = useState<HubNavId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDayIso, setSelectedDayIso] = useState<string>(() => {
    const initial = getGlobalWeekSchedule(0);
    return initial.days.find((d) => d.isToday)?.iso ?? initial.days[0].iso;
  });
  const [hoveredDayIso, setHoveredDayIso] = useState<string | null>(null);

  // Pagination states per tab
  const [dashPage, setDashPage] = useState(1);
  const [branchPage, setBranchPage] = useState(1);
  const [approvalPage, setApprovalPage] = useState(1);
  const [accountPage, setAccountPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [analyticsPage, setAnalyticsPage] = useState(1);

  const [infoModalModule, setInfoModalModule] = useState<VeloModuleId | null>(null);
  const [liveModule, setLiveModule] = useState<VeloModuleId | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchUnitRecord | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<UserAccountRecord | null>(null);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [showFullLicenseKey, setShowFullLicenseKey] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Branch form
  const [branchName, setBranchName] = useState('');
  const [branchType, setBranchType] = useState<'branch' | 'warehouse'>('branch');
  const [branchCat, setBranchCat] = useState<WarehouseCategory>('fnb');
  const [branchAddr, setBranchAddr] = useState('');

  // Account form
  const [accUsername, setAccUsername] = useState('');
  const [accFullName, setAccFullName] = useState('');
  const [accRole, setAccRole] = useState<UserRole>('pos_kasir');
  const [accUnitId, setAccUnitId] = useState(snapshot.branches[0]?.id ?? 'unit-kemang');
  const [accPin, setAccPin] = useState('1234');

  // Owner profile form & security tabs
  const [profileTab, setProfileTab] = useState<'profile' | 'change_password' | 'change_email'>('profile');
  const [ownerNameInput, setOwnerNameInput] = useState(snapshot.owner.name);
  const [ownerPhoneInput, setOwnerPhoneInput] = useState(snapshot.owner.phone ?? '');
  const [ownerBizInput, setOwnerBizInput] = useState(snapshot.owner.businessName);

  // Store merchant payment settings (Own Midtrans OR Static QRIS photo upload)
  const [payMethod, setPayMethod] = useState<'midtrans_own' | 'qris_static'>(
    snapshot.storePayment.activeMethod,
  );
  const [ownMerchantId, setOwnMerchantId] = useState(snapshot.storePayment.midtransMerchantId);
  const [ownClientKey, setOwnClientKey] = useState(snapshot.storePayment.midtransClientKey);
  const [ownServerKey, setOwnServerKey] = useState(snapshot.storePayment.midtransServerKeyMasked);
  const [ownEnv, setOwnEnv] = useState<'sandbox' | 'production'>(
    snapshot.storePayment.midtransEnvironment,
  );
  const [qrisName, setQrisName] = useState(snapshot.storePayment.qrisMerchantName);
  const [qrisNmid, setQrisNmid] = useState(snapshot.storePayment.qrisNmid);
  const [qrisPhoto, setQrisPhoto] = useState(snapshot.storePayment.qrisImageDataUrl);

  // Subscription to Velo Subs via Midtrans
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [activeMidtransOrder, setActiveMidtransOrder] = useState<{
    orderId: string;
    snapToken: string;
    planId: PlanId;
    billingCycle: 'monthly' | 'annual';
    amount: number;
  } | null>(null);
  const [signatureValid, setSignatureValid] = useState<boolean | null>(null);
  const [reportBranchFilter, setReportBranchFilter] = useState<string>('ALL');

  const effectivePlanId = getEffectivePlanId(snapshot.license);
  const effectivePlan = getPlanById(effectivePlanId, snapshot.pricingPlans);
  const allowedModules = useMemo(
    () => getAllowedModulesForLicense(snapshot.license, snapshot.pricingPlans),
    [snapshot.license, snapshot.pricingPlans],
  );
  const allowedRoleOptions = useMemo(
    () => ROLE_OPTIONS.filter((opt) => allowedModules.includes(opt.module)),
    [allowedModules],
  );

  useEffect(() => {
    if (
      allowedRoleOptions.length > 0 &&
      !allowedRoleOptions.some((opt) => opt.role === accRole)
    ) {
      setAccRole(allowedRoleOptions[0].role);
    }
  }, [allowedRoleOptions, accRole]);

  useEffect(() => {
    setOwnerNameInput(snapshot.owner.name);
    setOwnerPhoneInput(snapshot.owner.phone ?? '');
    setOwnerBizInput(snapshot.owner.businessName);
  }, [snapshot.owner.name, snapshot.owner.phone, snapshot.owner.businessName]);

  function openOwnerProfileModal(tab: 'profile' | 'change_password' | 'change_email' = 'profile') {
    setOwnerNameInput(snapshot.owner.name);
    setOwnerPhoneInput(snapshot.owner.phone ?? '');
    setOwnerBizInput(snapshot.owner.businessName);
    setProfileTab(tab);
    setProfileModalOpen(true);
  }

  function openNewAccountModal() {
    if (
      allowedRoleOptions.length > 0 &&
      !allowedRoleOptions.some((opt) => opt.role === accRole)
    ) {
      setAccRole(allowedRoleOptions[0].role);
    }
    setAccountModalOpen(true);
  }
  const pendingApprovals = useMemo(
    () => snapshot.approvals.filter((a) => a.status === 'pending'),
    [snapshot.approvals],
  );
  const unreadNotifications = useMemo(
    () => snapshot.notifications.filter((n) => !n.read),
    [snapshot.notifications],
  );

  const trialDaysLeft = useMemo(() => {
    const diff = Date.parse(snapshot.license.expiresAt) - Date.now();
    return Math.max(0, Math.ceil(diff / 86400_000));
  }, [snapshot.license.expiresAt]);

  function notify(message: string) {
    setToastMsg(message);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === message ? null : curr));
    }, 3600);
  }

  function handleSearchChange(next: string) {
    setSearchQuery(next);
    setDashPage(1);
    setApprovalPage(1);
    setAccountPage(1);
    setBranchPage(1);
    setAuditPage(1);
    setAnalyticsPage(1);
  }

  const filteredApprovals = useMemo(
    () => filterHubApprovals(snapshot.approvals, approvalFilter, searchQuery),
    [snapshot.approvals, approvalFilter, searchQuery],
  );

  const filteredBranches = useMemo(
    () => filterHubBranches(snapshot.branches, searchQuery),
    [snapshot.branches, searchQuery],
  );

  const filteredAccounts = useMemo(
    () => filterHubAccounts(snapshot.accounts, searchQuery),
    [snapshot.accounts, searchQuery],
  );

  const filteredAuditLogs = useMemo(
    () => filterHubAuditLogs(snapshot.auditLogs, searchQuery),
    [snapshot.auditLogs, searchQuery],
  );

  const filteredReportRows = useMemo(
    () => filterHubReportRows(snapshot.analytics.reportRows, searchQuery),
    [snapshot.analytics.reportRows, searchQuery],
  );

  const filteredPlans = useMemo(
    () => filterPricingPlans(snapshot.pricingPlans, searchQuery),
    [snapshot.pricingPlans, searchQuery],
  );

  const pagedDashApprovals = paginateItems(filteredApprovals, dashPage, 4);
  const pagedApprovals = paginateItems(filteredApprovals, approvalPage, 5);
  const pagedBranches = paginateItems(filteredBranches, branchPage, 4);
  const pagedAccounts = paginateItems(filteredAccounts, accountPage, 5);
  const pagedAudit = paginateItems(filteredAuditLogs, auditPage, 5);
  const pagedReportRows = paginateItems(
    reportBranchFilter === 'ALL'
      ? filteredReportRows
      : filteredReportRows.filter((r) => r.unitName === reportBranchFilter),
    analyticsPage,
    4,
  );

  const summaryReport = useMemo(
    () => buildHubSummaryReport(snapshot, reportBranchFilter),
    [snapshot, reportBranchFilter],
  );

  const analyticsSummary = useMemo(() => {
    const rows = summaryReport.rows;
    const totalRev = summaryReport.kpis.totalRevenueIdr;
    const totalBom = summaryReport.kpis.totalBomCostIdr;
    const totalTrx = summaryReport.kpis.totalTransactions;
    const approvedCount = summaryReport.kpis.approvalApproved;
    const byCategory: Record<WarehouseCategory, number> = { fnb: 0, retail: 0, bengkel: 0 };
    const byPayment: Record<string, number> = {};
    for (const r of rows) {
      byCategory[r.category] = (byCategory[r.category] ?? 0) + r.posRevenueIdr;
      byPayment[r.paymentMethod] = (byPayment[r.paymentMethod] ?? 0) + r.posRevenueIdr;
    }
    return { totalRev, totalBom, totalTrx, approvedCount, byCategory, byPayment };
  }, [summaryReport]);

  async function handleNotificationClick(notif: HubNotificationItem) {
    setNotificationsOpen(false);
    setActiveNav(notif.targetNav);
    if (notif.targetItemId) {
      setHoveredRowId(notif.targetItemId);
    }
    if (!notif.read) {
      try {
        const res = await veloFetch('/api/hub/notifications/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: notif.id }),
        });
        if (res.ok) {
          onSetSnapshot((await res.json()) as HubStateSnapshot);
        }
      } catch {
        // Ignore transient network errors when marking notification read
      }
    }
  }

  async function handleMarkAllNotificationsRead() {
    try {
      const res = await veloFetch('/api/hub/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markAll: true }),
      });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        notify('Semua notifikasi ditandai sudah dibaca.');
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    }
  }

  async function handleApprovalDecision(item: ApprovalBatchItem, decision: 'approved' | 'rejected') {
    setBusyAction(true);
    try {
      const res = await veloFetch(`/api/hub/approvals/${item.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        notify(
          decision === 'approved'
            ? `Batch "${item.title}" disetujui.`
            : `Batch "${item.title}" ditolak.`,
        );
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
      setOpenRowMenuId(null);
    }
  }

  async function handleBulkApprovalDecision(decision: 'approved' | 'rejected') {
    if (selectedBatchIds.length === 0) return;
    setBusyAction(true);
    try {
      const res = await veloFetch('/api/hub/approvals/bulk-decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedBatchIds, decision }),
      });
      if (res.ok) {
        const count = selectedBatchIds.length;
        setSelectedBatchIds([]);
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        notify(
          decision === 'approved'
            ? `${count} batch disetujui sekaligus.`
            : `${count} batch ditolak sekaligus.`,
        );
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  function toggleBatchSelectAll(visibleItems: ApprovalBatchItem[]) {
    const visibleIds = visibleItems.map((i) => i.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedBatchIds.includes(id));
    if (allSelected) {
      setSelectedBatchIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedBatchIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  }

  function openNewBranchModal() {
    setEditingBranch(null);
    setBranchName('');
    setBranchType('branch');
    setBranchCat('fnb');
    setBranchAddr('');
    setBranchModalOpen(true);
  }

  function openEditBranchModal(branch: BranchUnitRecord) {
    setEditingBranch(branch);
    setBranchName(branch.name);
    setBranchType(branch.type);
    setBranchCat(branch.category);
    setBranchAddr(branch.address);
    setBranchModalOpen(true);
  }

  async function handleSaveBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!branchName.trim()) return;
    setBusyAction(true);
    try {
      const url = editingBranch
        ? `/api/hub/branches/${editingBranch.id}`
        : '/api/hub/branches';
      const res = await veloFetch(url, {
        method: editingBranch ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: branchName,
          type: branchType,
          category: branchCat,
          address: branchAddr,
        }),
      });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        setBranchName('');
        setBranchAddr('');
        setEditingBranch(null);
        setBranchModalOpen(false);
        notify(
          editingBranch
            ? 'Data cabang / gudang berhasil diperbarui.'
            : 'Cabang / Gudang baru berhasil ditambahkan.',
        );
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteBranch(branchId: string) {
    setBusyAction(true);
    try {
      const res = await veloFetch(`/api/hub/branches/${branchId}`, { method: 'DELETE' });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        notify('Unit dihapus dari daftar operasional.');
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accUsername.trim() || !accFullName.trim()) return;
    const roleMeta = allowedRoleOptions.find((r) => r.role === accRole);
    if (!roleMeta) {
      notify(
        `Role tidak tercakup pada ${effectivePlan.name}. Upgrade paket di Velo Subs untuk membuka modul tambahan.`,
      );
      return;
    }
    setBusyAction(true);
    try {
      const res = await veloFetch('/api/hub/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: accUsername,
          fullName: accFullName,
          role: roleMeta.role,
          appModule: roleMeta.module,
          assignedUnitId: accUnitId,
          pinCode: accPin,
        }),
      });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        setAccUsername('');
        setAccFullName('');
        setAccountModalOpen(false);
        notify('Akun karyawan berhasil dibuat & di-provisioning.');
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error || 'Role tidak tercakup pada paket aktif Anda.');
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleAccountActive(account: UserAccountRecord) {
    setBusyAction(true);
    try {
      const res = await veloFetch(`/api/hub/accounts/${account.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !account.active }),
      });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        notify(
          !account.active
            ? `Akun ${account.username} diaktifkan kembali.`
            : `Akun ${account.username} dinonaktifkan.`,
        );
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error || 'Gagal memperbarui status akun.');
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveAccountEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAccount) return;
    const roleMeta = allowedRoleOptions.find((r) => r.role === editingAccount.role);
    if (!roleMeta) {
      notify(
        `Role ${editingAccount.role} tidak tercakup pada ${effectivePlan.name}. Pilih role yang aktif di paket Anda.`,
      );
      return;
    }
    setBusyAction(true);
    try {
      const res = await veloFetch(`/api/hub/accounts/${editingAccount.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: editingAccount.fullName,
          username: editingAccount.username,
          role: roleMeta.role,
          appModule: roleMeta.module,
          assignedUnitId: editingAccount.assignedUnitId,
          pinCode: editingAccount.pinCode,
          active: editingAccount.active,
        }),
      });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        setEditingAccount(null);
        notify('Perubahan akun, role & unit penempatan disimpan.');
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error || 'Role tidak tercakup pada paket aktif Anda.');
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteAccount(account: UserAccountRecord) {
    setBusyAction(true);
    try {
      const res = await veloFetch(`/api/hub/accounts/${account.id}`, { method: 'DELETE' });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        notify(`Akun ${account.fullName} (@${account.username}) dihapus.`);
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveOwnerProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction(true);
    try {
      const res = await veloFetch('/api/hub/owner', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ownerNameInput,
          phone: ownerPhoneInput,
          businessName: ownerBizInput,
          loggedInWithGoogle: true,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as HubStateSnapshot & { error?: string };
      if (res.ok) {
        onSetSnapshot(payload);
        setProfileModalOpen(false);
        notify('Profil Owner & nomor kontak terdaftar diperbarui.');
      } else {
        notify(payload.error || 'Gagal memperbarui profil Owner.');
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  function handleQrisPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setQrisPhoto(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveStorePayment(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction(true);
    try {
      const res = await veloFetch('/api/hub/payment-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activeMethod: payMethod,
          midtransMerchantId: ownMerchantId,
          midtransClientKey: ownClientKey,
          midtransServerKeyMasked: ownServerKey,
          midtransEnvironment: ownEnv,
          qrisMerchantName: qrisName,
          qrisNmid,
          qrisImageDataUrl: qrisPhoto,
        }),
      });
      if (res.ok) {
        onSetSnapshot((await res.json()) as HubStateSnapshot);
        notify(
          payMethod === 'qris_static'
            ? 'Pengaturan QRIS Statis & Foto QRIS Toko disimpan.'
            : 'Pengaturan Midtrans Merchant Sendiri disimpan.',
        );
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSendTrialOtp() {
    setBusyAction(true);
    try {
      const res = await veloFetch('/api/trial/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: snapshot.owner.email }),
      });
      const data = await res.json();
      if (res.ok) {
        setOtpSent(true);
        if (data.sandboxOtpPreview) setOtpPreview(String(data.sandboxOtpPreview));
        notify(`Velo Subs mengirim OTP ke ${snapshot.owner.email}.`);
      }
    } catch {
      notify('Gagal terhubung ke server OTP. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleVerifyTrialOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction(true);
    try {
      const res = await veloFetch('/api/trial/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: snapshot.owner.email, code: otpCode }),
      });
      const data = await res.json();
      if (res.ok) {
        onSetSnapshot(data.snapshot as HubStateSnapshot);
        setOtpModalOpen(false);
        setOtpSent(false);
        setOtpCode('');
        notify('OTP terverifikasi! Trial 14 Hari seluruh modul aktif.');
      } else {
        notify(data.error || 'Kode OTP tidak valid.');
      }
    } catch {
      notify('Gagal memverifikasi OTP ke server. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleMidtransCheckout(planId: PlanId) {
    if (planId === 'basic') {
      notify('Paket BASIC sudah aktif gratis selamanya.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await veloFetch('/api/midtrans/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, billingCycle }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          orderId: string;
          snapToken: string;
          order: { grossAmount: number };
        };
        setActiveMidtransOrder({
          orderId: data.orderId,
          snapToken: data.snapToken,
          planId,
          billingCycle,
          amount: data.order.grossAmount,
        });
        notify(`Order langganan ke Velo Subs ${data.orderId} dibuat.`);
      }
    } catch {
      notify('Gagal terhubung ke server pembayaran. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSimulateSettlement(orderId: string) {
    setBusyAction(true);
    try {
      const res = await veloFetch(
        `/api/midtrans/status?orderId=${encodeURIComponent(orderId)}&simulate=settlement`,
      );
      if (res.ok) {
        const data = (await res.json()) as { snapshot: HubStateSnapshot };
        onSetSnapshot(data.snapshot);
        setActiveMidtransOrder(null);
        notify('Pembayaran langganan ke Velo Subs Settlement! Lisensi aktif.');
      }
    } catch {
      notify('Gagal mengecek status pembayaran. Coba lagi.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleVerifySignature() {
    const valid = await verifyLicensePayload(snapshot.license);
    setSignatureValid(valid);
    notify(
      valid
        ? 'Signature HMAC-SHA256 lisensi terverifikasi valid offline.'
        : 'Signature lisensi tidak valid!',
    );
  }

  function handleExportExcel() {
    const slug =
      reportBranchFilter === 'ALL'
        ? 'semua-cabang'
        : reportBranchFilter.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadExcelReport(
      `velo-hub-laporan-${slug}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Laporan Ringkasan Hub',
      summaryReport.tableHeaders,
      summaryReport.excelRows,
      {
        accentHex: '4E65FF',
        cellStyles: summaryReport.cellStyles,
        summaryRows: [
          ['Laporan', `Laporan Ringkasan ${summaryReport.businessName}`],
          ['Cakupan Unit', summaryReport.scopeLabel],
          ['Owner / Paket', `${summaryReport.ownerName} (${summaryReport.ownerEmail}) · ${summaryReport.planName}`],
          ['Total Omzet POS', summaryReport.kpis.totalRevenueIdr],
          ['Total HPP / BOM Flow', summaryReport.kpis.totalBomCostIdr],
          ['Estimasi Laba Kotor', `${formatIdr(summaryReport.kpis.grossProfitIdr)} (${summaryReport.kpis.grossMarginPct}%)`],
          ['Total Transaksi', `${summaryReport.kpis.totalTransactions} trx (Rata-rata ${formatIdr(summaryReport.kpis.avgTransactionIdr)})`],
          ['Status Approval Batch', `${summaryReport.kpis.approvalApproved} Disetujui · ${summaryReport.kpis.approvalPending} Pending · ${summaryReport.kpis.approvalRejected} Ditolak`],
        ],
      },
    );
    notify(`Laporan Excel (${summaryReport.scopeLabel}) berhasil diunduh.`);
  }

  function handleExportPdf() {
    const slug =
      reportBranchFilter === 'ALL'
        ? 'semua-cabang'
        : reportBranchFilter.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const catLine = summaryReport.byCategory
      .map((c) => `${c.category.toUpperCase()}: ${formatIdr(c.revenueIdr)} (${c.pct}%)`)
      .join(' · ');
    const payLine = summaryReport.byPayment
      .map((p) => `${p.method}: ${formatIdr(p.revenueIdr)} (${p.pct}%)`)
      .join(' · ');

    downloadPdfReport(
      `velo-hub-laporan-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`,
      `Laporan Ringkasan ${summaryReport.businessName}`,
      summaryReport.pdfSubtitle,
      summaryReport.tableHeaders,
      summaryReport.tableRows,
      [78, 101, 255],
      {
        cellStyles: summaryReport.cellStyles,
        extraPdfLines: [
          `Paket Aktif: ${summaryReport.planName} | Unit: ${summaryReport.kpis.unitCount} | Approval Batch: ${summaryReport.kpis.approvalApproved} Disetujui, ${summaryReport.kpis.approvalPending} Pending, ${summaryReport.kpis.approvalRejected} Ditolak`,
          catLine ? `Kategori: ${catLine}` : '',
          payLine ? `Metode Bayar: ${payLine}` : '',
        ].filter(Boolean),
      },
    );
    setPdfPreviewOpen(false);
    notify(`Laporan PDF (${summaryReport.scopeLabel}) berhasil diunduh.`);
  }

  function handleLaunchApp(moduleId: VeloModuleId) {
    const unlocked = hasModuleAccessWithPlans(
      snapshot.license,
      moduleId,
      snapshot.pricingPlans,
    );
    if (!unlocked) {
      setOtpModalOpen(true);
      notify(
        `Modul ${VELO_APP_INFO[moduleId].name} terkunci. Verifikasi OTP Trial via Velo Subs atau berlangganan.`,
      );
      return;
    }
    setLiveModule(moduleId);
  }

  async function handleCopyLicenseKey() {
    try {
      await navigator.clipboard.writeText(snapshot.license.licenseKey);
      notify('Kode lisensi digital disalin ke clipboard.');
    } catch {
      notify(`Kode lisensi aktif: ${snapshot.license.licenseKey}`);
    }
  }

  const maskedOwnerKey = showFullLicenseKey
    ? snapshot.license.licenseKey
    : `${snapshot.license.licenseKey.slice(0, 8)} •••• •••• ${snapshot.license.licenseKey.slice(-4)}`;

  const navItems: Array<{
    id: HubNavId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    badgeUrgent?: boolean;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutGrid className="w-4 h-4" />,
      badge: unreadNotifications.length > 0 ? unreadNotifications.length : undefined,
      badgeUrgent: unreadNotifications.length > 0,
    },
    {
      id: 'branches',
      label: 'Cabang & Gudang',
      icon: <Building2 className="w-4 h-4" />,
      badge: snapshot.branches.length,
    },
    {
      id: 'approvals',
      label: 'Approval Batch',
      icon: <CheckSquare className="w-4 h-4" />,
      badge: pendingApprovals.length,
      badgeUrgent: pendingApprovals.length > 0,
    },
    {
      id: 'accounts',
      label: 'Manajemen Akun',
      icon: <Users className="w-4 h-4" />,
      badge: snapshot.accounts.length,
    },
    {
      id: 'audit',
      label: 'Audit Log',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: snapshot.auditLogs.length,
    },
    {
      id: 'analytics',
      label: 'Analitik & Laporan',
      icon: <BarChart3 className="w-4 h-4" />,
      badge: snapshot.analytics.reportRows.length,
    },
    {
      id: 'subscription',
      label: 'Langganan & Bayar',
      icon: <CreditCard className="w-4 h-4" />,
      badge: snapshot.pricingPlans.length,
    },
  ];

  const weekSchedule = useMemo(() => getGlobalWeekSchedule(weekOffset), [weekOffset]);
  const displayDayIso = hoveredDayIso ?? selectedDayIso;
  const activeDayObj =
    weekSchedule.days.find((d) => d.iso === displayDayIso) ?? weekSchedule.days[0];

  return (
    <div className="min-h-screen bg-[#DFE4FA] p-2 sm:p-4 lg:p-6 flex items-stretch justify-center">
      <div className="w-full max-w-[1440px] bg-[#F8F9FD] rounded-[28px] shadow-[0_24px_64px_rgba(78,101,255,0.13)] overflow-hidden flex flex-col lg:flex-row relative">
        {/* Mobile Top Bar */}
        <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <VeloHubLogo className="w-8 h-8" />
            <span className="font-display font-bold text-slate-900">Velo Hub</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSwitchToSubs}
              className="px-3 py-1.5 rounded-lg bg-[#EFF2FF] text-[#4E65FF] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Portal Velo Subs
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu Navigasi"
              className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* COLUMN 1: LEFT SIDEBAR */}
        <aside
          className={`${
            mobileMenuOpen ? 'flex fixed inset-y-0 left-0 z-40 shadow-2xl' : 'hidden lg:flex'
          } w-[244px] bg-white shrink-0 border-r border-slate-100/90 flex-col justify-between py-6 select-none`}
        >
          <div>
            <div className="px-5 mb-7 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <VeloHubLogo className="w-8 h-8" />
                <span className="font-display text-[17px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
                  Velo Hub
                </span>
              </div>
              {mobileMenuOpen && (
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Tutup Menu"
                  className="lg:hidden p-1 text-slate-400"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>

            <nav aria-label="Navigasi Velo Hub" className="space-y-1">
              {navItems.map((item) => {
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                      setAddMenuOpen(false);
                      setNotificationsOpen(false);
                    }}
                    className={`relative w-full flex items-center justify-between gap-2 px-4 py-2.5 text-[13px] transition-all text-left whitespace-nowrap ${
                      isActive
                        ? 'bg-gradient-to-r from-[#EFF2FF] to-[#E2E7FF] text-[#4E65FF] font-semibold'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50 font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className={isActive ? 'text-[#4E65FF] shrink-0' : 'text-slate-400 shrink-0'}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        data-testid={`hub-badge-${item.id}`}
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                          item.badgeUrgent
                            ? isActive
                              ? 'bg-[#4E65FF] text-white'
                              : 'bg-amber-100 text-amber-800'
                            : isActive
                              ? 'bg-white text-[#4E65FF]'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute right-0 top-1 bottom-1 w-[3.5px] rounded-l-full bg-[#4E65FF]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="px-4 pt-4 space-y-2 border-t border-slate-100 mt-4">
            <button
              type="button"
              onClick={onSwitchToSubs}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#EFF2FF] hover:bg-[#E0E7FF] text-[#4E65FF] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Portal Velo Subs
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar (Logout)</span>
            </button>
          </div>
        </aside>

        {/* COLUMN 2: CENTER MAIN WORKSPACE */}
        <main className="flex-1 min-w-0 p-5 sm:p-6 lg:p-7 space-y-6 overflow-y-auto velo-scrollbar">
          {/* Top Search & Add New Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Cari cabang, akun, atau approval..."
                aria-label="Cari di Velo Hub"
                className="w-full bg-white rounded-xl pl-4 pr-10 py-2.5 text-xs sm:text-sm text-slate-700 placeholder:text-slate-400 border border-slate-100 shadow-[0_2px_10px_rgba(15,23,42,0.03)] focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30 [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => handleSearchChange('')}
                  aria-label="Bersihkan pencarian"
                  className="p-1 rounded-md text-slate-400 hover:text-slate-700 absolute right-2.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
            </div>

            <div className="flex items-center gap-2.5 relative">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAddMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-[0_6px_16px_rgba(78,101,255,0.28)] transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Tambah Baru</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {addMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white shadow-xl border border-slate-100 py-1.5 z-30">
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        openNewBranchModal();
                      }}
                      className="w-full text-left px-4 py-2 text-xs font-medium text-slate-700 hover:bg-[#EFF2FF] hover:text-[#4E65FF]"
                    >
                      + Cabang / Gudang Custom
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        openNewAccountModal();
                      }}
                      className="w-full text-left px-4 py-2 text-xs font-medium text-slate-700 hover:bg-[#EFF2FF] hover:text-[#4E65FF]"
                    >
                      + Provisioning Akun Role
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        handleExportExcel();
                      }}
                      className="w-full text-left px-4 py-2 text-xs font-medium text-slate-700 hover:bg-[#EFF2FF] hover:text-[#4E65FF]"
                    >
                      Export Laporan Excel (.xlsx)
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {snapshot.isDemo && (
            <div
              role="status"
              aria-label="Status Mode Demo Lokal"
              className="rounded-2xl bg-gradient-to-r from-indigo-50 via-[#EFF2FF] to-emerald-50 border border-indigo-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#3F56F0] min-w-0">
                <span>Mode Akun Demo Lokal Aktif</span>
                <span className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-[11px] font-bold text-emerald-700 tabular-nums">
                  Sisa {snapshot.demoDaysRemaining ?? 14} / 14 Hari
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onResetDemoData && (
                  <button
                    type="button"
                    onClick={() => {
                      onResetDemoData();
                      notify('Data simulasi demo dikembalikan ke kondisi awal.');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-indigo-200 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
                  >
                    Reset Data Simulasi
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-3 py-1.5 rounded-lg bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Daftar / Login Google
                </button>
              </div>
            </div>
          )}

          {searchQuery.trim() && (
            <div
              role="region"
              aria-label="Ringkasan hasil pencarian Velo Hub"
              className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl px-4 py-2.5 border border-slate-100 shadow-xs text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 font-medium mr-1">
                  Hasil untuk &ldquo;{searchQuery.trim()}&rdquo;:
                </span>
                {(
                  [
                    { id: 'approvals', label: 'Approval', count: filteredApprovals.length },
                    { id: 'branches', label: 'Cabang', count: filteredBranches.length },
                    { id: 'accounts', label: 'Akun', count: filteredAccounts.length },
                    { id: 'audit', label: 'Audit', count: filteredAuditLogs.length },
                    { id: 'analytics', label: 'Laporan', count: filteredReportRows.length },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveNav(tab.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold tabular-nums transition-colors ${
                      activeNav === tab.id
                        ? 'bg-[#4E65FF] text-white'
                        : 'bg-[#EFF2FF] text-[#4E65FF] hover:bg-[#E0E7FF]'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                className="text-slate-500 hover:text-slate-900 font-semibold"
              >
                Reset
              </button>
            </div>
          )}

          {activeNav === 'dashboard' && (
            <>
              {/* Hero Banner */}
              <section className="relative rounded-2xl bg-gradient-to-r from-[#4E65FF] to-[#6278FF] text-white px-7 py-6 flex items-center justify-between overflow-hidden shadow-[0_14px_32px_rgba(78,101,255,0.24)] min-h-[152px]">
                <div className="max-w-md z-10 space-y-2.5">
                  <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight leading-tight">
                    Selamat Pagi, {snapshot.owner.name.split(' ')[0]}
                  </h1>
                  <p className="text-xs sm:text-[13px] text-indigo-100 leading-relaxed">
                    Anda memiliki {pendingApprovals.length} batch approval menunggu tinjauan dan paket{' '}
                    <span className="font-semibold text-white">{effectivePlan.name}</span>{' '}
                    {snapshot.isDemo
                      ? `(Akun Demo · ${snapshot.demoDaysRemaining ?? trialDaysLeft} hari tersisa)`
                      : snapshot.license.isTrial
                        ? `(Trial ${trialDaysLeft} hari tersisa)`
                        : '(Aktif)'}.
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveNav('approvals')}
                      className="px-4 py-2 rounded-lg bg-white text-[#4E65FF] text-xs font-bold shadow-xs hover:bg-indigo-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      Tinjau Sekarang
                    </button>
                    {!snapshot.owner.otpVerifiedForTrial ? (
                      <button
                        type="button"
                        onClick={() => setOtpModalOpen(true)}
                        className="px-3.5 py-2 rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                      >
                        Verifikasi OTP Trial 14 Hari
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveNav('subscription')}
                        className="px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        Kelola Paket &amp; QRIS
                      </button>
                    )}
                  </div>
                </div>

                <div className="hidden sm:flex shrink-0 w-40 h-40 -my-4 -mr-2 items-center justify-center relative">
                  <img
                    src={BUNDLED_AVATARS.heroOwner}
                    alt="Ilustrasi Owner Velo Hub"
                    className="w-full h-full object-cover object-top rounded-2xl [mask-image:radial-gradient(ellipse_at_center,black_58%,transparent_96%)]"
                  />
                </div>
              </section>

              {/* 4-App Launcher Row (Opens Role, Employee & App Installer Portal) */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Aplikasi Ekosistem Velo (Kelola Role &amp; Pasang)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveNav('subscription')}
                    className="px-3 py-1 rounded-lg bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    Lihat Paket
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  {(['pos', 'flow', 'hris', 'ess'] as const).map((modId) => {
                    const info = VELO_APP_INFO[modId];
                    const unlocked = hasModuleAccessWithPlans(
                      snapshot.license,
                      modId,
                      snapshot.pricingPlans,
                    );
                    const countEmployees = snapshot.accounts.filter(
                      (a) => a.appModule === modId,
                    ).length;

                    return (
                      <div
                        key={modId}
                        className="group relative bg-white rounded-2xl p-4 shadow-[0_4px_18px_rgba(15,23,42,0.03)] border border-slate-100 hover:border-[#4E65FF]/40 hover:shadow-[0_10px_24px_rgba(78,101,255,0.1)] transition-all flex flex-col items-center text-center"
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInfoModalModule(modId);
                          }}
                          aria-label={`Info ${info.name}`}
                          title={`${info.name} (${info.platforms})`}
                          className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-slate-100 text-slate-500 hover:bg-[#4E65FF] hover:text-white flex items-center justify-center transition-colors opacity-80 group-hover:opacity-100"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleLaunchApp(modId)}
                          className="flex flex-col items-center w-full focus:outline-none"
                        >
                          <div className="relative mb-2.5">
                            <VeloAppIcon moduleId={modId} className="w-12 h-12 drop-shadow-xs" />
                            {!unlocked && (
                              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center shadow">
                                <Lock className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-bold text-slate-900 whitespace-nowrap">
                            {info.name}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-0.5 whitespace-nowrap">
                            {unlocked
                              ? `${countEmployees} akun · Pasang & Role`
                              : 'Terkunci · OTP Trial'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Central Interactive Table with Bulk Checkboxes & Pagination */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Progres &amp; Approval Batch
                    </h2>
                    <div className="inline-flex items-center gap-1 bg-white rounded-lg p-0.5 border border-slate-100">
                      {(['all', 'pending', 'approved'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => {
                            setApprovalFilter(tab);
                            setDashPage(1);
                          }}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                            approvalFilter === tab
                              ? 'bg-[#EFF2FF] text-[#4E65FF]'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {tab === 'all' ? 'Semua' : tab === 'pending' ? 'Pending' : 'Disetujui'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 text-[11px] font-semibold"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => setPdfPreviewOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 text-[11px] font-semibold"
                    >
                      <FileText className="w-3.5 h-3.5 text-rose-600" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('approvals')}
                      className="px-3 py-1 rounded-lg bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-[11px] font-semibold transition-colors"
                    >
                      Lihat Semua
                    </button>
                  </div>
                </div>

                {selectedBatchIds.length > 0 && (
                  <div className="rounded-xl bg-[#EFF2FF] border border-indigo-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#4E65FF]">
                      {selectedBatchIds.length} batch dicentang
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleBulkApprovalDecision('approved')}
                        className="px-3 py-1 rounded-lg bg-[#4E65FF] text-white font-semibold hover:bg-[#3F56F0]"
                      >
                        Setujui Semua
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleBulkApprovalDecision('rejected')}
                        className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700"
                      >
                        Tolak Semua
                      </button>
                    </div>
                  </div>
                )}

                <div className="bg-white rounded-2xl p-4 shadow-[0_4px_20px_rgba(15,23,42,0.03)] border border-slate-100">
                  <div className="grid grid-cols-12 items-center px-3 pb-2.5 text-[11px] font-semibold text-slate-400">
                    <div className="col-span-5 flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        aria-label="Centang semua batch di halaman ini"
                        checked={
                          pagedDashApprovals.items.length > 0 &&
                          pagedDashApprovals.items.every((i) => selectedBatchIds.includes(i.id))
                        }
                        onChange={() => toggleBatchSelectAll(pagedDashApprovals.items)}
                        className="rounded border-slate-300 text-[#4E65FF]"
                      />
                      <span>Item &amp; Unit</span>
                    </div>
                    <div className="col-span-3">Modul / Nilai</div>
                    <div className="col-span-3">Status</div>
                    <div className="col-span-1 text-right">Aksi</div>
                  </div>

                  {pagedDashApprovals.items.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada item approval yang cocok dengan filter.
                    </div>
                  ) : (
                    <div
                      className="space-y-1.5"
                      onMouseLeave={() => setHoveredRowId(null)}
                    >
                      {pagedDashApprovals.items.map((item) => {
                        const isSelected = hoveredRowId === item.id;
                        const isChecked = selectedBatchIds.includes(item.id);
                        const statusColor =
                          item.status === 'approved'
                            ? 'bg-emerald-500'
                            : item.status === 'rejected'
                              ? 'bg-rose-500'
                              : 'bg-amber-400';
                        const statusLabel =
                          item.status === 'approved'
                            ? 'Disetujui'
                            : item.status === 'rejected'
                              ? 'Ditolak'
                              : 'Menunggu Review';

                        return (
                          <div
                            key={item.id}
                            onMouseEnter={() => setHoveredRowId(item.id)}
                            className={`relative grid grid-cols-12 items-center px-3 py-2.5 rounded-xl text-xs transition-all ${
                              isSelected
                                ? 'bg-[#4E65FF] text-white shadow-[0_8px_20px_rgba(78,101,255,0.28)]'
                                : 'text-slate-700'
                            }`}
                          >
                            <div className="col-span-5 flex items-center gap-2.5 pr-2 min-w-0">
                              <input
                                type="checkbox"
                                aria-label={`Pilih ${item.title}`}
                                checked={isChecked}
                                onChange={() =>
                                  setSelectedBatchIds((prev) =>
                                    prev.includes(item.id)
                                      ? prev.filter((id) => id !== item.id)
                                      : [...prev, item.id],
                                  )
                                }
                                className="rounded border-slate-300 shrink-0"
                              />
                              <button
                                type="button"
                                onClick={() => setActiveNav('approvals')}
                                className="text-left min-w-0 focus:outline-none"
                              >
                                <div className={`font-semibold truncate ${isSelected ? 'text-white' : 'text-slate-800'}`}>
                                  {item.title}
                                </div>
                                <div className={`text-[11px] truncate ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                                  {item.unitName} · {item.submittedBy}
                                </div>
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => setActiveNav('approvals')}
                              className="col-span-3 text-left focus:outline-none tabular-nums"
                            >
                              <div className="font-medium uppercase">{item.module}</div>
                              <div className={`text-[11px] ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                                {formatIdr(item.amountIdr)}
                              </div>
                            </button>

                            <div className="col-span-3 flex items-center gap-2">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  isSelected ? 'bg-white' : statusColor
                                }`}
                              />
                              <span className="truncate font-medium">{statusLabel}</span>
                            </div>

                            <div className="col-span-1 flex justify-end relative">
                              <button
                                type="button"
                                aria-label={`Aksi ${item.title}`}
                                onClick={() =>
                                  setOpenRowMenuId((curr) =>
                                    curr === item.id ? null : item.id,
                                  )
                                }
                                className={`p-1.5 rounded-lg transition-colors ${
                                  isSelected
                                    ? 'text-white hover:bg-white/20'
                                    : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                }`}
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                              {openRowMenuId === item.id && (
                                <div className="absolute right-0 top-8 w-40 rounded-xl bg-white text-slate-700 shadow-xl border border-slate-100 py-1 z-30">
                                  <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => handleApprovalDecision(item, 'approved')}
                                    className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-emerald-50 hover:text-emerald-700"
                                  >
                                    Setujui Batch
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => handleApprovalDecision(item, 'rejected')}
                                    className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-rose-50 hover:text-rose-700"
                                  >
                                    Tolak Batch
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <PaginationBar
                    currentPage={pagedDashApprovals.currentPage}
                    totalPages={pagedDashApprovals.totalPages}
                    totalItems={pagedDashApprovals.totalItems}
                    onPageChange={setDashPage}
                  />
                </div>
              </section>
            </>
          )}

          {activeNav === 'branches' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900">
                    Cabang POS &amp; Gudang Custom
                  </h1>
                  <p className="text-xs text-slate-500">
                    Kelola unit operasional FnB (Resep BOM), Retail, dan Bengkel.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openNewBranchModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Cabang / Gudang
                </button>
              </div>

              {pagedBranches.items.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-100 py-10 text-center text-xs text-slate-400">
                  Tidak ada cabang atau gudang yang cocok dengan pencarian.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pagedBranches.items.map((branch) => (
                    <div
                      key={branch.id}
                      className="bg-white rounded-2xl p-5 border border-slate-100 shadow-xs flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-slate-900">{branch.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {branch.type === 'warehouse' ? 'Gudang' : 'Cabang'} · Kategori{' '}
                            <span className="uppercase font-semibold text-[#4E65FF]">
                              {branch.category}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`Edit ${branch.name}`}
                            onClick={() => openEditBranchModal(branch)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#4E65FF] hover:bg-[#EFF2FF]"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus ${branch.name}`}
                            onClick={() => handleDeleteBranch(branch.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-500">{branch.address}</p>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                        <span className="text-slate-600 tabular-nums">
                          {branch.activeDevices} perangkat terhubung
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="bg-white rounded-2xl px-4 pb-3 border border-slate-100">
                <PaginationBar
                  currentPage={pagedBranches.currentPage}
                  totalPages={pagedBranches.totalPages}
                  totalItems={pagedBranches.totalItems}
                  onPageChange={setBranchPage}
                />
              </div>
            </section>
          )}

          {activeNav === 'approvals' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900">
                    Approval Batch Lintas Modul
                  </h1>
                </div>
                <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200">
                  {(['all', 'pending', 'approved', 'rejected'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setApprovalFilter(tab);
                        setApprovalPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        approvalFilter === tab
                          ? 'bg-[#4E65FF] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab === 'all'
                        ? 'Semua'
                        : tab === 'pending'
                          ? 'Pending'
                          : tab === 'approved'
                            ? 'Disetujui'
                            : 'Ditolak'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl p-4 border border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      pagedApprovals.items.length > 0 &&
                      pagedApprovals.items.every((i) => selectedBatchIds.includes(i.id))
                    }
                    onChange={() => toggleBatchSelectAll(pagedApprovals.items)}
                    className="rounded border-slate-300 text-[#4E65FF]"
                  />
                  <span>Centang Semua di Halaman Ini ({pagedApprovals.items.length})</span>
                </label>

                {selectedBatchIds.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#4E65FF]">
                      {selectedBatchIds.length} dipilih
                    </span>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleBulkApprovalDecision('approved')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      Setujui Terpilih
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleBulkApprovalDecision('rejected')}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                    >
                      Tolak Terpilih
                    </button>
                  </div>
                )}
              </div>

              {pagedApprovals.items.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-100 py-10 text-center text-xs text-slate-400">
                  Tidak ada item approval yang cocok dengan filter atau pencarian.
                </div>
              ) : (
                <div className="space-y-3">
                  {pagedApprovals.items.map((item) => {
                    const isChecked = selectedBatchIds.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`bg-white rounded-2xl p-5 border flex flex-wrap items-center justify-between gap-4 transition-all ${
                          isChecked
                            ? 'border-[#4E65FF] ring-2 ring-[#4E65FF]/15'
                            : 'border-slate-100 hover:border-[#4E65FF]/60 hover:shadow-xs'
                        }`}
                      >
                        <div className="flex items-start gap-3 max-w-xl">
                          <input
                            type="checkbox"
                            aria-label={`Centang ${item.title}`}
                            checked={isChecked}
                            onChange={() =>
                              setSelectedBatchIds((prev) =>
                                prev.includes(item.id)
                                  ? prev.filter((id) => id !== item.id)
                                  : [...prev, item.id],
                              )
                            }
                            className="mt-1 rounded border-slate-300 text-[#4E65FF]"
                          />
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-xs text-slate-400">
                              <span className="uppercase font-bold text-[#4E65FF]">{item.module}</span>
                              <span>·</span>
                              <span>{item.unitName}</span>
                              <span>·</span>
                              <span>{item.submittedAt}</span>
                            </div>
                            <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                            {item.notes && <p className="text-xs text-slate-500">{item.notes}</p>}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right mr-2">
                            <div className="text-sm font-bold text-slate-900 tabular-nums">
                              {formatIdr(item.amountIdr)}
                            </div>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {item.itemCount} item · {item.submittedBy}
                            </div>
                          </div>

                          {item.status === 'pending' ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleApprovalDecision(item, 'rejected')}
                                className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold"
                              >
                                Tolak
                              </button>
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleApprovalDecision(item, 'approved')}
                                className="px-3.5 py-1.5 rounded-lg bg-[#4E65FF] text-white hover:bg-[#3F56F0] text-xs font-semibold"
                              >
                                Setujui
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`text-xs font-bold capitalize ${
                                item.status === 'approved' ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {item.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="bg-white rounded-2xl px-4 pb-3 border border-slate-100">
                <PaginationBar
                  currentPage={pagedApprovals.currentPage}
                  totalPages={pagedApprovals.totalPages}
                  totalItems={pagedApprovals.totalItems}
                  onPageChange={setApprovalPage}
                />
              </div>
            </section>
          )}

          {activeNav === 'accounts' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900">
                    Manajemen Akun &amp; Role RBAC
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={openNewAccountModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
                >
                  <Plus className="w-4 h-4" />
                  Provisioning Akun Baru
                </button>
              </div>

              <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Nama &amp; Username</th>
                      <th className="px-4 py-3 font-semibold">Role RBAC</th>
                      <th className="px-4 py-3 font-semibold">Unit Kerja</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Kontrol</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedAccounts.items.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">
                          Tidak ada akun yang cocok dengan pencarian.
                        </td>
                      </tr>
                    ) : (
                      pagedAccounts.items.map((acc) => (
                        <tr key={acc.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <img
                                src={acc.avatarUrl || getPersonAvatarUrl(acc.fullName, acc.role)}
                                alt={acc.fullName}
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                              <div>
                                <div className="font-bold text-slate-900">{acc.fullName}</div>
                                <div className="text-[11px] text-slate-400">@{acc.username}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-700">{acc.role}</td>
                          <td className="px-4 py-3 text-slate-600">{acc.assignedUnitName}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`font-semibold ${
                                acc.active ? 'text-emerald-600' : 'text-rose-500'
                              }`}
                            >
                              {acc.active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                aria-label={`Edit akun ${acc.username}`}
                                title="Edit Akun"
                                onClick={() => setEditingAccount(acc)}
                                className="p-1.5 bg-transparent text-slate-400 hover:text-slate-600 inline-flex items-center justify-center transition-colors"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={
                                  acc.active
                                    ? `Nonaktifkan akun ${acc.username}`
                                    : `Aktifkan akun ${acc.username}`
                                }
                                title={acc.active ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                                onClick={() => handleToggleAccountActive(acc)}
                                className="p-1.5 bg-transparent text-slate-400 hover:text-slate-600 inline-flex items-center justify-center transition-colors"
                              >
                                <Power className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Hapus akun ${acc.username}`}
                                title="Hapus Akun"
                                onClick={() => handleDeleteAccount(acc)}
                                className="p-1.5 bg-transparent text-slate-400 hover:text-slate-600 inline-flex items-center justify-center transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>

                <PaginationBar
                  currentPage={pagedAccounts.currentPage}
                  totalPages={pagedAccounts.totalPages}
                  totalItems={pagedAccounts.totalItems}
                  onPageChange={setAccountPage}
                />
              </div>
            </section>
          )}

          {activeNav === 'audit' && (
            <section className="space-y-4">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  Audit Log Operasional
                </h1>
              </div>

              <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-2">
                {pagedAudit.items.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Tidak ada log aktivitas yang cocok dengan pencarian.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {pagedAudit.items.map((log) => (
                      <div key={log.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold text-slate-900">{log.action}</div>
                          <div className="text-slate-500 mt-0.5">
                            {log.actor} ({log.role}) · {log.unitName} · {log.target}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="uppercase font-semibold text-[#4E65FF]">
                            {log.module}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {new Date(log.timestamp).toLocaleString('id-ID')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <PaginationBar
                  currentPage={pagedAudit.currentPage}
                  totalPages={pagedAudit.totalPages}
                  totalItems={pagedAudit.totalItems}
                  onPageChange={setAuditPage}
                />
              </div>
            </section>
          )}

          {activeNav === 'analytics' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900">
                    Analitik &amp; Laporan Operasional
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter Cabang Laporan Analitik"
                    value={reportBranchFilter}
                    onChange={(e) => {
                      setReportBranchFilter(e.target.value);
                      setAnalyticsPage(1);
                    }}
                    className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                  >
                    <option value="ALL">Semua Cabang &amp; Gudang</option>
                    {summaryReport.availableUnits.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    Export Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
                  >
                    <FileText className="w-4 h-4" />
                    Unduh PDF (.pdf)
                  </button>
                </div>
              </div>

              {/* 4 Summary KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white rounded-2xl p-4 border border-slate-100">
                  <div className="text-[11px] font-medium text-slate-400">Total Omzet POS</div>
                  <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                    {formatIdr(analyticsSummary.totalRev)}
                  </div>
                  <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
                    {analyticsSummary.totalTrx} transaksi tercatat
                  </div>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-100">
                  <div className="text-[11px] font-medium text-slate-400">Beban Resep BOM Flow</div>
                  <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                    {formatIdr(analyticsSummary.totalBom)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Margin kotor {Math.round(((analyticsSummary.totalRev - analyticsSummary.totalBom) / Math.max(1, analyticsSummary.totalRev)) * 100)}%
                  </div>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-100">
                  <div className="text-[11px] font-medium text-slate-400">Rata-rata / Transaksi</div>
                  <div className="text-lg font-bold text-[#4E65FF] mt-1 tabular-nums">
                    {formatIdr(Math.round(analyticsSummary.totalRev / Math.max(1, analyticsSummary.totalTrx)))}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Seluruh cabang aktif</div>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-100">
                  <div className="text-[11px] font-medium text-slate-400">Batch Approval Selesai</div>
                  <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                    {analyticsSummary.approvedCount} / {snapshot.approvals.length}
                  </div>
                  <div className="text-[11px] text-amber-600 font-semibold mt-0.5">
                    {pendingApprovals.length} menunggu review
                  </div>
                </div>
              </div>

              <KelolaRevenueChart data={snapshot.analytics.dailySales} />

              {/* Category & Payment Split */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl p-5 border border-slate-100 space-y-3">
                  <h3 className="text-xs font-bold text-slate-900">
                    Kontribusi Omzet per Kategori Unit
                  </h3>
                  {(['fnb', 'retail', 'bengkel'] as const).map((cat) => {
                    const val = analyticsSummary.byCategory[cat];
                    const pct = Math.round((val / Math.max(1, analyticsSummary.totalRev)) * 100);
                    return (
                      <div key={cat} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="uppercase font-semibold text-slate-700">{cat}</span>
                          <span className="tabular-nums font-semibold text-slate-900">
                            {formatIdr(val)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div style={{ width: `${pct}%` }} className="h-full bg-[#4E65FF] rounded-full" />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-white rounded-2xl p-5 border border-slate-100 space-y-3">
                  <h3 className="text-xs font-bold text-slate-900">
                    Metode Pembayaran Toko
                  </h3>
                  {Object.entries(analyticsSummary.byPayment).map(([method, val]) => {
                    const pct = Math.round((val / Math.max(1, analyticsSummary.totalRev)) * 100);
                    return (
                      <div key={method} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-700">{method}</span>
                          <span className="tabular-nums font-semibold text-slate-900">
                            {formatIdr(val)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div style={{ width: `${pct}%` }} className="h-full bg-emerald-500 rounded-full" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Paginated Detailed Report Table */}
              <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-3 overflow-x-auto">
                <h3 className="text-xs font-bold text-slate-900">
                  Rincian Harian Cabang &amp; Gudang
                </h3>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Tanggal</th>
                      <th className="px-3 py-2.5 font-semibold">Unit</th>
                      <th className="px-3 py-2.5 font-semibold">Kategori</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Trx</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Omzet POS</th>
                      <th className="px-3 py-2.5 font-semibold text-right">HPP BOM</th>
                      <th className="px-3 py-2.5 font-semibold">Metode</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedReportRows.items.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-8 text-center text-xs text-slate-400">
                          Tidak ada rincian harian yang cocok dengan pencarian.
                        </td>
                      </tr>
                    ) : (
                      pagedReportRows.items.map((row) => (
                        <tr key={row.id}>
                          <td className="px-3 py-2.5 tabular-nums text-slate-500">{row.date}</td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">{row.unitName}</td>
                          <td className="px-3 py-2.5 uppercase text-[#4E65FF] font-semibold">{row.category}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{row.transactions}</td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{formatIdr(row.posRevenueIdr)}</td>
                          <td className="px-3 py-2.5 text-right text-slate-500 tabular-nums">{formatIdr(row.bomCostIdr)}</td>
                          <td className="px-3 py-2.5 text-slate-600">{row.paymentMethod}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>

                <PaginationBar
                  currentPage={pagedReportRows.currentPage}
                  totalPages={pagedReportRows.totalPages}
                  totalItems={pagedReportRows.totalItems}
                  onPageChange={setAnalyticsPage}
                />
              </div>
            </section>
          )}

          {activeNav === 'subscription' && (
            <section className="space-y-6">
              {/* SECTION A: LANGGANAN VELO HUB -> VELO SUBS (MIDTRANS + OTP TRIAL) */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-xl font-bold text-slate-900">
                      Langganan ke Velo Subs &amp; Pembayaran Toko
                    </h1>
                  </div>
                  <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200">
                    {(['monthly', 'annual'] as const).map((cycle) => (
                      <button
                        key={cycle}
                        type="button"
                        onClick={() => setBillingCycle(cycle)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                          billingCycle === cycle
                            ? 'bg-[#4E65FF] text-white'
                            : 'text-slate-600'
                        }`}
                      >
                        {cycle === 'monthly' ? 'Bulanan' : 'Tahunan (Hemat 2 Bln)'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Kartu Lisensi Digital Owner (Bukti Langganan / Paket BASIC) */}
                <div className="bg-white rounded-2xl p-5 border border-slate-100 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                  <div className="lg:col-span-5 relative rounded-2xl bg-gradient-to-br from-[#2563EB] via-[#4E65FF] to-[#1E3A8A] text-white p-5 overflow-hidden shadow-[0_14px_28px_rgba(78,101,255,0.28)] min-h-[168px] flex flex-col justify-between">
                    <div
                      aria-hidden="true"
                      className="absolute right-0 top-0 bottom-0 w-24 opacity-15 pointer-events-none flex flex-col justify-center gap-2 pr-3"
                    >
                      {[0, 1, 2].map((n) => (
                        <div key={n} className="w-12 h-8 border-r-4 border-t-4 border-white rotate-45" />
                      ))}
                    </div>
                    <div className="flex items-center justify-between z-10">
                      <div>
                        <div className="text-[11px] text-blue-100 font-medium">
                          Kartu Lisensi Digital Velo
                        </div>
                        <div className="text-sm font-bold mt-0.5">
                          {effectivePlan.name}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowFullLicenseKey((v) => !v)}
                        aria-label={showFullLicenseKey ? 'Sembunyikan Kode Lisensi' : 'Tampilkan Kode Lisensi'}
                        className="w-8 h-8 rounded-full bg-white text-[#4E65FF] flex items-center justify-center shadow hover:bg-blue-50 transition-colors"
                      >
                        {showFullLicenseKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="font-mono text-sm font-semibold tracking-wider z-10 py-2">
                      {maskedOwnerKey}
                    </div>
                    <div className="flex items-end justify-between gap-3 z-10">
                      <div className="min-w-0">
                        <div className="text-[10px] text-blue-200 tabular-nums">
                          {effectivePlanId === 'basic'
                            ? 'Berlaku: Selamanya (Paket BASIC)'
                            : `Exp ${new Date(snapshot.license.expiresAt).toLocaleDateString('id-ID')}`}
                        </div>
                        <div className="text-xs font-bold mt-0.5 truncate">
                          {snapshot.owner.name}
                        </div>
                        <div className="text-[11px] font-medium text-blue-100 truncate">
                          {snapshot.owner.businessName}
                        </div>
                      </div>
                      <div className="flex items-center -space-x-2 shrink-0">
                        <span className="w-6 h-6 rounded-full bg-rose-500/90" />
                        <span className="w-6 h-6 rounded-full bg-amber-400/90" />
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-400">
                          Bukti Lisensi Terdaftar ({snapshot.owner.email})
                        </div>
                        <div className="text-sm font-bold text-slate-900 mt-0.5">
                          Modul Aktif: {effectivePlan.modules.map((m) => m.toUpperCase()).join(' · ')}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          effectivePlanId === 'basic'
                            ? 'bg-slate-100 text-slate-700'
                            : snapshot.license.isTrial
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {effectivePlanId === 'basic'
                          ? 'Paket BASIC Gratis'
                          : snapshot.license.isTrial
                            ? `Trial ${trialDaysLeft} Hari`
                            : 'Lisensi Berbayar Aktif'}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500">
                      Kartu lisensi digital ini ditandatangani HMAC-SHA256 sebagai bukti paket aktif Anda di seluruh cabang POS &amp; gudang Flow.
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyLicenseKey}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                        Salin Key
                      </button>
                      <button
                        type="button"
                        onClick={handleVerifySignature}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ShieldCheck className="w-4 h-4 text-[#4E65FF]" />
                        {signatureValid === true ? 'HMAC Valid Offline' : 'Verifikasi HMAC'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOtpModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EFF2FF] text-[#4E65FF] text-xs font-semibold hover:bg-[#E0E7FF]"
                      >
                        <MailCheck className="w-4 h-4" />
                        Verifikasi OTP Trial 14 Hari
                      </button>
                    </div>
                  </div>
                </div>

                {activeMidtransOrder && (
                  <LiveQrisCheckoutCard
                    orderId={activeMidtransOrder.orderId}
                    snapToken={activeMidtransOrder.snapToken}
                    amountIdr={activeMidtransOrder.amount}
                    planName={getPlanById(activeMidtransOrder.planId, snapshot.pricingPlans).name}
                    billingCycle={activeMidtransOrder.billingCycle}
                    paymentMethod={snapshot.subsPayment?.activeMethod ?? 'midtrans_own'}
                    environment={snapshot.subsPayment?.midtransEnvironment ?? 'sandbox'}
                    merchantName={snapshot.subsPayment?.qrisMerchantName || 'PT Velo Digital Indonesia'}
                    nmid={snapshot.subsPayment?.qrisNmid || 'ID2026009182736'}
                    uploadedQrisImageUrl={snapshot.subsPayment?.qrisImageDataUrl}
                    busy={busyAction}
                    onConfirmSettlement={() => handleSimulateSettlement(activeMidtransOrder.orderId)}
                    onDismiss={() => setActiveMidtransOrder(null)}
                  />
                )}

                {filteredPlans.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-100 py-8 text-center text-xs text-slate-400">
                    Tidak ada paket langganan yang cocok dengan pencarian.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredPlans.map((plan) => {
                      const price =
                        billingCycle === 'annual' ? plan.annualPriceIdr : plan.monthlyPriceIdr;
                      const isCurrent = effectivePlanId === plan.id;
                      return (
                        <div
                          key={plan.id}
                          className={`rounded-2xl p-5 bg-white border flex flex-col justify-between gap-4 ${
                            isCurrent ? 'border-[#4E65FF] ring-2 ring-[#4E65FF]/15' : 'border-slate-100'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                              {isCurrent && (
                                <span className="text-xs font-bold text-[#4E65FF]">Paket Aktif</span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">{plan.policy}</p>
                            <div className="text-2xl font-bold text-slate-900 mt-3 tabular-nums">
                              {price === 0 ? 'Rp 0' : formatIdr(price)}
                              <span className="text-xs font-normal text-slate-400">
                                {price === 0 ? ' / selamanya' : billingCycle === 'annual' ? ' / tahun' : ' / bulan'}
                              </span>
                            </div>
                            <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
                              {plan.features.map((feat) => (
                                <li key={feat} className="flex items-start gap-2">
                                  <Check className="w-3.5 h-3.5 text-[#4E65FF] shrink-0 mt-0.5" />
                                  <span>{feat}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction || plan.id === 'basic'}
                            onClick={() => handleMidtransCheckout(plan.id)}
                            className={`w-full py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                              plan.id === 'basic'
                                ? 'bg-slate-100 text-slate-500 cursor-default'
                                : 'bg-[#4E65FF] text-white hover:bg-[#3F56F0]'
                            }`}
                          >
                            {plan.id === 'basic'
                              ? 'Gratis Selamanya'
                              : 'Bayar ke Velo Subs via Midtrans'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SECTION B: PENGATURAN PEMBAYARAN TOKO SENDIRI (MIDTRANS SENDIRI / QRIS STATIS + UPLOAD FOTO) */}
              <form
                onSubmit={handleSaveStorePayment}
                className="bg-white rounded-2xl p-6 border border-slate-100 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                      <Store className="w-4 h-4 text-[#4E65FF]" />
                      <span>Pengaturan Pembayaran Toko Sendiri (Kasir POS &amp; Flow)</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pilih metode penerimaan pembayaran pelanggan di outlet Anda: akun Midtrans Merchant sendiri atau QRIS Statis dengan upload foto.
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setPayMethod('qris_static')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        payMethod === 'qris_static'
                          ? 'bg-white text-[#4E65FF] shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      QRIS Statis (Upload Foto)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayMethod('midtrans_own')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        payMethod === 'midtrans_own'
                          ? 'bg-white text-[#4E65FF] shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Midtrans Sendiri
                    </button>
                  </div>
                </div>

                {payMethod === 'qris_static' ? (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                    <div className="md:col-span-7 space-y-3">
                      <div>
                        <label htmlFor="qris-name" className="block text-xs font-semibold text-slate-600 mb-1">
                          Nama Merchant QRIS
                        </label>
                        <input
                          id="qris-name"
                          value={qrisName}
                          onChange={(e) => setQrisName(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="qris-nmid" className="block text-xs font-semibold text-slate-600 mb-1">
                          NMID QRIS
                        </label>
                        <input
                          id="qris-nmid"
                          value={qrisNmid}
                          onChange={(e) => setQrisNmid(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="qris-upload" className="block text-xs font-semibold text-slate-600 mb-1">
                          Upload Foto QRIS Statis Toko
                        </label>
                        <label
                          htmlFor="qris-upload"
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-[#4E65FF] bg-[#EFF2FF] text-[#4E65FF] text-xs font-semibold cursor-pointer hover:bg-[#E0E7FF]"
                        >
                          <Upload className="w-4 h-4" />
                          <span>{qrisPhoto ? 'Ganti Foto QRIS' : 'Pilih Gambar QRIS (.png / .jpg)'}</span>
                        </label>
                        <input
                          id="qris-upload"
                          type="file"
                          accept="image/*"
                          onChange={handleQrisPhotoUpload}
                          className="hidden"
                        />
                      </div>
                    </div>

                    <div className="md:col-span-5 rounded-2xl bg-[#F8F9FD] border border-slate-200 p-4 flex flex-col items-center justify-center text-center min-h-[180px]">
                      {qrisPhoto ? (
                        <img
                          src={qrisPhoto}
                          alt="Preview QRIS Statis Toko"
                          className="max-h-40 rounded-xl object-contain border border-slate-200 bg-white p-1"
                        />
                      ) : (
                        <div className="space-y-2 text-slate-400">
                          <QrCode className="w-12 h-12 mx-auto text-slate-300" />
                          <div className="text-xs">Belum ada foto QRIS diunggah</div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="own-mid-id" className="block text-xs font-semibold text-slate-600 mb-1">
                        Merchant ID Midtrans Toko
                      </label>
                      <input
                        id="own-mid-id"
                        value={ownMerchantId}
                        onChange={(e) => setOwnMerchantId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="own-mid-env" className="block text-xs font-semibold text-slate-600 mb-1">
                        Lingkungan API
                      </label>
                      <select
                        id="own-mid-env"
                        value={ownEnv}
                        onChange={(e) => setOwnEnv(e.target.value as 'sandbox' | 'production')}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                      >
                        <option value="sandbox">Sandbox (Uji Coba)</option>
                        <option value="production">Production (Live Outlet)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="own-client-key" className="block text-xs font-semibold text-slate-600 mb-1">
                        Client Key Midtrans Sendiri
                      </label>
                      <input
                        id="own-client-key"
                        value={ownClientKey}
                        onChange={(e) => setOwnClientKey(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="own-server-key" className="block text-xs font-semibold text-slate-600 mb-1">
                        Server Key Midtrans Sendiri
                      </label>
                      <input
                        id="own-server-key"
                        type="password"
                        value={ownServerKey}
                        onChange={(e) => setOwnServerKey(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                      />
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-5 py-2.5 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-semibold"
                  >
                    Simpan Pengaturan Pembayaran Toko
                  </button>
                </div>
              </form>
            </section>
          )}

        </main>

        {/* COLUMN 3: RIGHT CONTEXT PANEL */}
        <aside className="w-full lg:w-[310px] xl:w-[330px] bg-white shrink-0 border-t lg:border-t-0 lg:border-l border-slate-100/90 p-5 sm:p-6 space-y-6">
          {/* Top Profile Header & Working Notifications */}
          <div className="flex items-center justify-between gap-2 relative">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openOwnerProfileModal('profile')}
                aria-label="Pengaturan Owner Hub"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setNotificationsOpen((v) => !v)}
                aria-label="Notifikasi Approval"
                className="relative p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications.length > 0 && (
                  <span
                    data-testid="hub-notif-badge"
                    className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-white"
                  />
                )}
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="text-right">
                <div className="text-xs font-bold text-slate-900 leading-tight">
                  {snapshot.owner.name}
                </div>
                <button
                  type="button"
                  onClick={() => openOwnerProfileModal('profile')}
                  className="text-[11px] text-slate-400 hover:text-[#4E65FF] transition-colors"
                >
                  Lihat profil
                </button>
              </div>
              <img
                src={BUNDLED_AVATARS.owner}
                alt={snapshot.owner.name}
                className="w-9 h-9 rounded-full object-cover border border-slate-200"
              />
            </div>

            {notificationsOpen && (
              <div
                role="region"
                aria-label="Daftar Notifikasi Velo Hub"
                className="absolute left-0 top-12 w-full rounded-2xl bg-white shadow-2xl border border-slate-100 p-3.5 z-30 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                  <span>Notifikasi ({unreadNotifications.length} belum dibaca)</span>
                  <div className="flex items-center gap-2">
                    {unreadNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllNotificationsRead}
                        className="text-[11px] font-semibold text-[#4E65FF] hover:underline"
                      >
                        Tandai dibaca
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      aria-label="Tutup Notifikasi"
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {snapshot.notifications.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">Tidak ada notifikasi.</p>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto velo-scrollbar">
                    {snapshot.notifications.map((notif) => (
                      <button
                        key={notif.id}
                        type="button"
                        onClick={() => handleNotificationClick(notif)}
                        className={`w-full text-left p-2.5 rounded-xl text-xs transition-colors border ${
                          notif.read
                            ? 'bg-white border-slate-100 text-slate-500 hover:bg-slate-50'
                            : 'bg-[#EFF2FF] border-indigo-100 text-slate-900 hover:bg-[#E0E7FF]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate">{notif.title}</span>
                          {!notif.read && (
                            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {notif.message}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Kartu Lisensi Digital Owner (Proof of Active Plan / Paket BASIC) */}
          <section
            aria-label="Kartu Lisensi Digital Velo Hub"
            className="space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold text-slate-900">
                Kartu Lisensi Digital
              </h2>
              <button
                type="button"
                onClick={() => setActiveNav('subscription')}
                className="text-[11px] font-semibold text-[#4E65FF] hover:underline"
              >
                {effectivePlanId === 'basic' ? 'Upgrade' : 'Kelola Paket'}
              </button>
            </div>

            <div className="relative rounded-2xl bg-gradient-to-br from-[#2563EB] via-[#4E65FF] to-[#1E3A8A] text-white p-4 overflow-hidden shadow-[0_12px_24px_rgba(78,101,255,0.26)] space-y-2.5">
              <div
                aria-hidden="true"
                className="absolute right-0 top-0 bottom-0 w-20 opacity-15 pointer-events-none flex flex-col justify-center gap-1.5 pr-2"
              >
                {[0, 1, 2].map((n) => (
                  <div key={n} className="w-10 h-6 border-r-4 border-t-4 border-white rotate-45" />
                ))}
              </div>

              <div className="flex items-start justify-between gap-2 relative z-10">
                <div className="min-w-0">
                  <div className="text-[10px] text-blue-100 font-medium">
                    Velo Digital License
                  </div>
                  <div className="text-xs font-bold truncate mt-0.5">
                    {effectivePlan.name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFullLicenseKey((v) => !v)}
                  aria-label={showFullLicenseKey ? 'Sembunyikan License Key' : 'Tampilkan License Key'}
                  className="w-7 h-7 rounded-full bg-white text-[#4E65FF] flex items-center justify-center shadow shrink-0 hover:bg-blue-50"
                >
                  {showFullLicenseKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="font-mono text-xs font-semibold tracking-wider relative z-10">
                {maskedOwnerKey}
              </div>

              <div className="flex items-end justify-between relative z-10">
                <div>
                  <div className="text-[10px] text-blue-200 tabular-nums">
                    {effectivePlanId === 'basic'
                      ? 'Aktif Selamanya · BASIC'
                      : snapshot.license.isTrial
                        ? `Trial ${trialDaysLeft}h · Exp ${new Date(snapshot.license.expiresAt).toLocaleDateString('id-ID')}`
                        : `Exp ${new Date(snapshot.license.expiresAt).toLocaleDateString('id-ID')}`}
                  </div>
                  <div className="text-[11px] font-bold mt-0.5 truncate">
                    {snapshot.owner.name}
                  </div>
                </div>
                <div className="flex items-center -space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-rose-500/90" />
                  <span className="w-5 h-5 rounded-full bg-amber-400/90" />
                </div>
              </div>
            </div>
          </section>

          {/* Schedule & Reminder Strip (Global Real Calendar) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-xs font-bold text-slate-900">
                  Jadwal &amp; Pengingat
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const nextOffset = weekOffset - 1;
                    setWeekOffset(nextOffset);
                    const nextWeek = getGlobalWeekSchedule(nextOffset);
                    setSelectedDayIso(nextWeek.days[0].iso);
                  }}
                  aria-label="Minggu Sebelumnya"
                  className="p-0.5 text-slate-400 hover:text-slate-800"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextOffset = weekOffset + 1;
                    setWeekOffset(nextOffset);
                    const nextWeek = getGlobalWeekSchedule(nextOffset);
                    setSelectedDayIso(nextWeek.days[0].iso);
                  }}
                  aria-label="Minggu Berikutnya"
                  className="p-0.5 text-slate-400 hover:text-slate-800"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWeekOffset(0);
                  const current = getGlobalWeekSchedule(0);
                  setSelectedDayIso(current.days.find((d) => d.isToday)?.iso ?? current.days[0].iso);
                }}
                data-testid="calendar-month-badge"
                className="px-2.5 py-1 rounded-lg bg-[#EFF2FF] hover:bg-[#E0E7FF] text-[#4E65FF] text-[11px] font-semibold transition-colors"
              >
                {weekSchedule.rangeMonthLabel}
              </button>
            </div>

            <div
              className="grid grid-cols-5 gap-1.5"
              data-testid="calendar-weekdays"
              onMouseLeave={() => setHoveredDayIso(null)}
            >
              {weekSchedule.days.map((d) => {
                const active = d.iso === activeDayObj.iso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    data-iso={d.iso}
                    onMouseEnter={() => setHoveredDayIso(d.iso)}
                    onFocus={() => setHoveredDayIso(d.iso)}
                    onBlur={() => setHoveredDayIso(null)}
                    onClick={() => setSelectedDayIso(d.iso)}
                    className={`py-2.5 rounded-xl flex flex-col items-center gap-0.5 transition-all ${
                      active
                        ? 'bg-[#4E65FF] text-white shadow-[0_8px_18px_rgba(78,101,255,0.28)]'
                        : d.isToday
                          ? 'bg-[#EFF2FF] text-[#4E65FF] ring-1 ring-[#4E65FF]/30'
                          : 'bg-[#F8F9FD] text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className={`text-[10px] font-medium ${active ? 'text-indigo-100' : 'text-slate-400'}`}>
                      {d.day}
                    </span>
                    <span className="text-xs font-bold tabular-nums">{d.dateNum}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500 px-1">
              <strong className="text-slate-700">{activeDayObj.fullDateLabel}:</strong> {activeDayObj.note}
            </p>
          </section>

          {/* Akun Per Role List */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold text-slate-900">
                Akun &amp; Role Aktif
              </h2>
              <button
                type="button"
                onClick={() => setActiveNav('accounts')}
                className="px-2.5 py-1 rounded-lg bg-[#EFF2FF] hover:bg-[#E0E7FF] text-[#4E65FF] text-[11px] font-semibold transition-colors"
              >
                Lihat Semua
              </button>
            </div>

            <div className="bg-[#F8F9FD] rounded-2xl p-2.5 space-y-2">
              {filteredAccounts.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  Tidak ada akun yang cocok dengan pencarian.
                </p>
              ) : (
                filteredAccounts.slice(0, 5).map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between gap-2 bg-white rounded-xl px-2.5 py-2 border border-slate-100/80"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        <img
                          src={acc.avatarUrl || getPersonAvatarUrl(acc.fullName, acc.role)}
                          alt={acc.fullName}
                          className={`w-8 h-8 rounded-full object-cover border border-slate-200 ${
                            acc.active ? '' : 'grayscale opacity-65'
                          }`}
                        />
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                            acc.active ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">
                          {acc.fullName}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {acc.role} · {acc.assignedUnitName}
                        </div>
                      </div>
                    </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingAccount(acc)}
                          aria-label={`Edit PIN ${acc.username}`}
                          className="w-6 h-6 rounded-full bg-[#4E65FF] hover:bg-[#3F56F0] text-white flex items-center justify-center transition-colors"
                        >
                          <KeyRound className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleAccountActive(acc)}
                          aria-label={
                            acc.active
                              ? `Nonaktifkan ${acc.username}`
                              : `Aktifkan ${acc.username}`
                          }
                          className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                            acc.active
                              ? 'bg-[#4E65FF] hover:bg-rose-600 text-white'
                              : 'bg-slate-200 hover:bg-emerald-600 text-slate-600 hover:text-white'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                ))
              )}
            </div>
          </section>

          {/* Bottom 3-Card Row */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold text-slate-900">
                Aplikasi Ekosistem
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-2 items-stretch">
              <div className="bg-[#F8F9FD] rounded-xl p-2.5 flex flex-col items-center justify-between text-center border border-slate-100 h-full">
                <div className="flex flex-col items-center w-full">
                  <VeloAppIcon moduleId="pos" className="w-8 h-8 mb-1.5" />
                  <div className="text-[11px] font-bold text-slate-800 truncate w-full">
                    Velo POS
                  </div>
                  <div className="text-[10px] text-slate-400 whitespace-nowrap mb-2">
                    Kasir Toko
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleLaunchApp('pos')}
                  className="w-full py-1 rounded-md bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-[10px] font-semibold mt-auto"
                >
                  Kelola
                </button>
              </div>

              <div className="bg-[#F8F9FD] rounded-xl p-2.5 flex flex-col items-center justify-between text-center border border-slate-100 h-full">
                <div className="flex flex-col items-center w-full">
                  <VeloAppIcon moduleId="flow" className="w-8 h-8 mb-1.5" />
                  <div className="text-[11px] font-bold text-slate-800 truncate w-full">
                    Flow BOM
                  </div>
                  <div className="text-[10px] text-slate-400 whitespace-nowrap mb-2">
                    {snapshot.branches.length} unit
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleLaunchApp('flow')}
                  className="w-full py-1 rounded-md bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-[10px] font-semibold mt-auto"
                >
                  Kelola
                </button>
              </div>

              <div className="bg-[#F8F9FD] rounded-xl p-2.5 flex flex-col items-center justify-between text-center border border-slate-100 h-full">
                <div className="flex flex-col items-center w-full">
                  <VeloAppIcon moduleId="hris" className="w-8 h-8 mb-1.5" />
                  <div className="text-[11px] font-bold text-slate-800 truncate w-full">
                    Velo HRIS
                  </div>
                  <div className="text-[10px] text-slate-400 whitespace-nowrap mb-2">
                    Shift &amp; Payroll
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleLaunchApp('hris')}
                  className="w-full py-1 rounded-md bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-[10px] font-semibold mt-auto"
                >
                  Kelola
                </button>
              </div>
            </div>
          </section>
        </aside>
      </div>

      {/* ===================================================================== */}
      {/* MODALS & OVERLAYS                                                     */}
      {/* ===================================================================== */}
      {infoModalModule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Informasi ${VELO_APP_INFO[infoModalModule].name}`}
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <VeloAppIcon moduleId={infoModalModule} className="w-12 h-12" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {VELO_APP_INFO[infoModalModule].name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {VELO_APP_INFO[infoModalModule].legacyName} · {VELO_APP_INFO[infoModalModule].platforms}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInfoModalModule(null)}
                aria-label="Tutup Info Aplikasi"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {VELO_APP_INFO[infoModalModule].summary}
            </p>
            <div className="space-y-1.5 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">Fitur &amp; Role:</div>
              {VELO_APP_INFO[infoModalModule].highlights.map((h) => (
                <div key={h} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#4E65FF] shrink-0 mt-0.5" />
                  <span>{h}</span>
                </div>
              ))}
              <div className="pt-1 text-[11px] text-slate-500">
                Role: {VELO_APP_INFO[infoModalModule].roles.join(', ')}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInfoModalModule(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = infoModalModule;
                  setInfoModalModule(null);
                  handleLaunchApp(target);
                }}
                className="px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
              >
                Kelola Role &amp; Pasang Aplikasi
              </button>
            </div>
          </div>
        </div>
      )}

      {liveModule && (
        <LiveModuleWorkspaces
          moduleId={liveModule}
          accounts={snapshot.accounts}
          branches={snapshot.branches}
          isOfflineMode={isOfflineMode}
          onToggleOffline={onToggleOffline}
          onEnqueueOp={onEnqueueOp}
          pendingOps={pendingOps}
          onFlushQueue={onFlushQueue}
          onRefreshHub={onRefresh}
          onClose={() => {
            setLiveModule(null);
            void onRefresh();
          }}
        />
      )}

      {otpModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Verifikasi OTP Trial 14 Hari"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Aktivasi Trial 14 Hari via OTP Velo Subs
              </h3>
              <button
                type="button"
                onClick={() => setOtpModalOpen(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Velo Subs akan mengirimkan kode OTP otomatis ke email Google terdaftar:{' '}
              <strong>{snapshot.owner.email}</strong> untuk membuka modul Velo Flow, HRIS, &amp; ESS.
            </p>
            {!otpSent ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={handleSendTrialOtp}
                className="w-full py-2.5 px-4 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
              >
                Kirim OTP ke {snapshot.owner.email}
              </button>
            ) : (
              <form onSubmit={handleVerifyTrialOtp} className="space-y-3">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                  OTP dikirim otomatis oleh Velo Subs!
                  {otpPreview && (
                    <div className="mt-1">
                      Kode Sandbox: <strong className="tabular-nums">{otpPreview}</strong>
                    </div>
                  )}
                </div>
                <input
                  required
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Masukkan 6 digit OTP"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-center text-base font-bold tracking-widest tabular-nums"
                />
                <button
                  type="submit"
                  disabled={busyAction}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
                >
                  Verifikasi OTP &amp; Aktifkan Trial
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {branchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingBranch ? 'Edit Cabang atau Gudang' : 'Tambah Cabang atau Gudang'}
        >
          <form
            onSubmit={handleSaveBranch}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingBranch ? `Edit Unit: ${editingBranch.name}` : 'Tambah Cabang / Gudang Custom'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setBranchModalOpen(false);
                  setEditingBranch(null);
                }}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="branch-name" className="block text-xs font-semibold text-slate-600 mb-1">
                Nama Unit
              </label>
              <input
                id="branch-name"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="Contoh: Cabang Senopati"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="branch-type" className="block text-xs font-semibold text-slate-600 mb-1">
                  Tipe Unit
                </label>
                <select
                  id="branch-type"
                  value={branchType}
                  onChange={(e) => setBranchType(e.target.value as 'branch' | 'warehouse')}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="branch">Cabang POS</option>
                  <option value="warehouse">Gudang Flow</option>
                </select>
              </div>
              <div>
                <label htmlFor="branch-cat" className="block text-xs font-semibold text-slate-600 mb-1">
                  Kategori
                </label>
                <select
                  id="branch-cat"
                  value={branchCat}
                  onChange={(e) => setBranchCat(e.target.value as WarehouseCategory)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="fnb">FnB (+ Resep BOM)</option>
                  <option value="retail">Retail</option>
                  <option value="bengkel">Bengkel</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="branch-addr" className="block text-xs font-semibold text-slate-600 mb-1">
                Alamat
              </label>
              <input
                id="branch-addr"
                value={branchAddr}
                onChange={(e) => setBranchAddr(e.target.value)}
                placeholder="Jl. Senopati No. 10, Jakarta"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setBranchModalOpen(false);
                  setEditingBranch(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
              >
                {editingBranch ? 'Simpan Perubahan' : 'Simpan Unit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {accountModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Provisioning Akun Baru"
        >
          <form
            onSubmit={handleCreateAccount}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Provisioning Akun Karyawan
              </h3>
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="acc-full" className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="acc-full"
                  required
                  value={accFullName}
                  onChange={(e) => setAccFullName(e.target.value)}
                  placeholder="Rizky Ramadhan"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="acc-user" className="block text-xs font-semibold text-slate-600 mb-1">
                  Username
                </label>
                <input
                  id="acc-user"
                  required
                  value={accUsername}
                  onChange={(e) => setAccUsername(e.target.value)}
                  placeholder="rizky_kasir"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="acc-role" className="block text-xs font-semibold text-slate-600 mb-1">
                Role &amp; Aplikasi ({effectivePlan.name})
              </label>
              <select
                id="acc-role"
                value={accRole}
                onChange={(e) => setAccRole(e.target.value as UserRole)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {allowedRoleOptions.map((opt) => (
                  <option key={opt.role} value={opt.role}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                Modul aktif: {allowedModules.map((m) => VELO_APP_INFO[m].name).join(', ')}.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="acc-unit" className="block text-xs font-semibold text-slate-600 mb-1">
                  Unit Penempatan
                </label>
                <select
                  id="acc-unit"
                  value={accUnitId}
                  onChange={(e) => setAccUnitId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  {snapshot.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="acc-pin" className="block text-xs font-semibold text-slate-600 mb-1">
                  PIN Akses
                </label>
                <input
                  id="acc-pin"
                  value={accPin}
                  onChange={(e) => setAccPin(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold hover:bg-[#3F56F0]"
              >
                Buat Akun
              </button>
            </div>
          </form>
        </div>
      )}

      {editingAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Akun Karyawan"
        >
          <form
            onSubmit={handleSaveAccountEdit}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Edit Akun: @{editingAccount.username}
              </h3>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="edit-fullname" className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="edit-fullname"
                  required
                  value={editingAccount.fullName}
                  onChange={(e) =>
                    setEditingAccount({ ...editingAccount, fullName: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="edit-username" className="block text-xs font-semibold text-slate-600 mb-1">
                  Username
                </label>
                <input
                  id="edit-username"
                  required
                  value={editingAccount.username}
                  onChange={(e) =>
                    setEditingAccount({ ...editingAccount, username: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="edit-role" className="block text-xs font-semibold text-slate-600 mb-1">
                Role RBAC ({effectivePlan.name})
              </label>
              <select
                id="edit-role"
                value={editingAccount.role}
                onChange={(e) =>
                  setEditingAccount({ ...editingAccount, role: e.target.value as UserRole })
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {!allowedRoleOptions.some((o) => o.role === editingAccount.role) && (
                  <option value={editingAccount.role} disabled>
                    {editingAccount.role} (Terkunci — tidak termasuk paket aktif)
                  </option>
                )}
                {allowedRoleOptions.map((opt) => (
                  <option key={opt.role} value={opt.role}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="edit-unit" className="block text-xs font-semibold text-slate-600 mb-1">
                  Unit Penempatan
                </label>
                <select
                  id="edit-unit"
                  value={editingAccount.assignedUnitId}
                  onChange={(e) =>
                    setEditingAccount({ ...editingAccount, assignedUnitId: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  {snapshot.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-pin" className="block text-xs font-semibold text-slate-600 mb-1">
                  PIN Kasir / Login
                </label>
                <input
                  id="edit-pin"
                  value={editingAccount.pinCode ?? '1234'}
                  onChange={(e) =>
                    setEditingAccount({ ...editingAccount, pinCode: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {profileModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Profil Google Owner"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Profil &amp; Keamanan Akun Owner
              </h3>
              <button
                type="button"
                aria-label="Tutup Modal Profil"
                onClick={() => setProfileModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-[#F8F9FD] p-1 rounded-xl border border-slate-100 text-[11px] font-semibold">
              {(
                [
                  { id: 'profile', label: 'Profil Usaha' },
                  { id: 'change_password', label: 'Ganti Password' },
                  { id: 'change_email', label: 'Ganti Email' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setProfileTab(t.id)}
                  className={`py-2 px-1 rounded-lg transition-colors ${
                    profileTab === t.id
                      ? 'bg-white text-[#4E65FF] shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {profileTab === 'profile' ? (
              <form onSubmit={handleSaveOwnerProfile} className="space-y-3.5">
                <div>
                  <label htmlFor="owner-name" className="block text-xs font-semibold text-slate-600 mb-1">
                    Nama Owner
                  </label>
                  <input
                    id="owner-name"
                    required
                    value={ownerNameInput}
                    onChange={(e) => setOwnerNameInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="owner-phone" className="block text-xs font-semibold text-slate-600 mb-1">
                    Nomor WhatsApp / SMS Terdaftar
                  </label>
                  <input
                    id="owner-phone"
                    type="tel"
                    required
                    value={ownerPhoneInput}
                    onChange={(e) => setOwnerPhoneInput(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="owner-email" className="block text-xs font-semibold text-slate-600 mb-1">
                    Email Google Terdaftar
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="owner-email"
                      type="email"
                      readOnly
                      value={snapshot.owner.email}
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-slate-50 text-slate-600"
                    />
                    {!snapshot.isDemo && (
                      <button
                        type="button"
                        onClick={() => setProfileTab('change_email')}
                        className="px-3 py-2 rounded-xl bg-[#EFF2FF] text-[#4E65FF] text-xs font-semibold shrink-0 hover:bg-indigo-100"
                      >
                        Ubah
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label htmlFor="owner-biz" className="block text-xs font-semibold text-slate-600 mb-1">
                    Nama Usaha
                  </label>
                  <input
                    id="owner-biz"
                    required
                    value={ownerBizInput}
                    onChange={(e) => setOwnerBizInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-4 py-2 rounded-xl bg-[#4E65FF] text-white text-xs font-semibold"
                  >
                    Simpan Profil
                  </button>
                </div>
              </form>
            ) : snapshot.isDemo ? (
              <div className="rounded-2xl bg-[#F8F9FD] border border-slate-200 p-4 text-xs text-slate-600 space-y-2">
                <div className="font-bold text-slate-900">Mode Akun Demo Lokal</div>
                <p className="leading-relaxed">
                  Pengaturan Ganti Password dan Ganti Email dengan OTP + CAPTCHA hanya berlaku untuk akun Google terdaftar (bukan akun simulasi lokal).
                </p>
              </div>
            ) : (
              <ProfileSecurityPanel
                key={profileTab}
                accent="hub"
                action={profileTab}
                registeredEmail={snapshot.owner.email}
                registeredPhone={snapshot.owner.phone}
                sendOtpUrl="/api/hub/profile/security/send-otp"
                confirmUrl="/api/hub/profile/security/confirm"
                idPrefix={`hub-sec-${profileTab}`}
                onSuccess={(resData, message) => {
                  if (resData.snapshot) {
                    onSetSnapshot(resData.snapshot as HubStateSnapshot);
                  }
                  setProfileTab('profile');
                  setProfileModalOpen(false);
                  notify(message);
                }}
              />
            )}
          </div>
        </div>
      )}

      {pdfPreviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Laporan Ringkasan"
        >
          <div className="w-full max-w-6xl rounded-3xl bg-white p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto velo-scrollbar">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Laporan Ringkasan {snapshot.owner.businessName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Owner: <strong className="text-slate-700">{snapshot.owner.name}</strong> ({snapshot.owner.email}) · Paket {summaryReport.planName}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Pilih Cabang Laporan Ringkasan"
                  value={reportBranchFilter}
                  onChange={(e) => setReportBranchFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">Semua Cabang &amp; Gudang</option>
                  {summaryReport.availableUnits.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label="Tutup Pratinjau Laporan"
                  onClick={() => setPdfPreviewOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-[#F8F9FD] border border-slate-100 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Total Omzet POS</div>
                <div className="text-sm sm:text-base font-bold text-slate-900 mt-1 tabular-nums">
                  {formatIdr(summaryReport.kpis.totalRevenueIdr)}
                </div>
                <div className="text-[10px] text-emerald-600 font-semibold mt-0.5">
                  {summaryReport.kpis.totalTransactions} transaksi
                </div>
              </div>
              <div className="rounded-2xl bg-[#F8F9FD] border border-slate-100 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">HPP / Mutasi BOM</div>
                <div className="text-sm sm:text-base font-bold text-slate-900 mt-1 tabular-nums">
                  {formatIdr(summaryReport.kpis.totalBomCostIdr)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Rata-rata {formatIdr(summaryReport.kpis.avgTransactionIdr)}/trx
                </div>
              </div>
              <div className="rounded-2xl bg-[#EFF2FF] border border-indigo-100 p-3.5">
                <div className="text-[11px] font-medium text-[#4E65FF]">Estimasi Laba Kotor</div>
                <div className="text-sm sm:text-base font-bold text-[#1E3A8A] mt-1 tabular-nums">
                  {formatIdr(summaryReport.kpis.grossProfitIdr)}
                </div>
                <div className="text-[10px] text-[#4E65FF] font-semibold mt-0.5">
                  Margin {summaryReport.kpis.grossMarginPct}%
                </div>
              </div>
              <div className="rounded-2xl bg-[#F8F9FD] border border-slate-100 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Cakupan &amp; Approval</div>
                <div className="text-sm sm:text-base font-bold text-slate-900 mt-1 tabular-nums">
                  {summaryReport.kpis.unitCount} Unit
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  {summaryReport.kpis.approvalApproved} Disetujui · {summaryReport.kpis.approvalPending} Pending
                </div>
              </div>
            </div>

            {/* Category, Payment Method & Approval Details */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl border border-slate-100 p-4 space-y-2">
                <div className="font-bold text-slate-900">Rincian Kategori Usaha</div>
                {summaryReport.byCategory.length === 0 ? (
                  <p className="text-slate-400">Belum ada data kategori pada filter ini.</p>
                ) : (
                  summaryReport.byCategory.map((cat) => (
                    <div key={cat.category} className="flex items-center justify-between">
                      <span className="uppercase font-semibold text-slate-700">{cat.category}</span>
                      <span className="tabular-nums font-semibold text-slate-900">
                        {formatIdr(cat.revenueIdr)} ({cat.pct}%)
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="rounded-2xl border border-slate-100 p-4 space-y-2">
                <div className="font-bold text-slate-900">Metode Pembayaran Outlet</div>
                {summaryReport.byPayment.length === 0 ? (
                  <p className="text-slate-400">Belum ada transaksi metode pembayaran pada filter ini.</p>
                ) : (
                  summaryReport.byPayment.map((pay) => (
                    <div key={pay.method} className="flex items-center justify-between">
                      <span className="font-semibold text-slate-700">{pay.method}</span>
                      <span className="tabular-nums font-semibold text-slate-900">
                        {formatIdr(pay.revenueIdr)} ({pay.pct}%)
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Full Itemized Report Table */}
            <div className="rounded-2xl border border-slate-100 overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {summaryReport.tableHeaders.map((h) => (
                      <th key={h} className="px-2 py-2.5 font-semibold whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summaryReport.tableRows.length === 0 ? (
                    <tr>
                      <td colSpan={summaryReport.tableHeaders.length} className="px-4 py-6 text-center text-slate-400">
                        Tidak ada rincian operasional untuk cabang yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    summaryReport.tableRows.map((row, idx) => {
                      const isTotal = row[0] === 'TOTAL';
                      return (
                        <tr
                          key={`${row[0]}-${row[1]}-${idx}`}
                          className={isTotal ? 'bg-[#EFF2FF] font-bold text-[#1E3A8A]' : 'hover:bg-slate-50/70'}
                        >
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-2 py-2 whitespace-nowrap tabular-nums">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <span className="text-[11px] text-slate-400">
                Menampilkan rincian {summaryReport.scopeLabel}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPdfPreviewOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs font-semibold"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Unduh PDF (.pdf)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-2xl bg-slate-900 text-white px-4 py-3 text-xs font-medium shadow-xl flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
