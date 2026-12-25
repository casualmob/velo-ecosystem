import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { formatIdr, getPlanById, paginateItems } from '../../packages/shared/src/pricing';
import type {
  LicensePayload,
  MidtransOrderRecord,
  PlanId,
  PricingPlan,
  SubsActionType,
  SubsDashboardData,
  VeloModuleId,
} from '../../packages/shared/src/types';
import { BUNDLED_AVATARS, getPersonAvatarUrl } from '../utils/avatars';
import { buildVeloSubsLicenseReport } from '../utils/reportBuilders';
import {
  downloadExcelReport,
  downloadPdfReport,
  SubsDonutGauges,
  SubsSplineChart,
  type DonutGaugeItem,
} from './KelolaCharts';
import {
  filterPricingPlans,
  filterSubsEmails,
  filterSubsLicenses,
  filterSubsMonthlySeries,
  filterSubsOrders,
} from '../utils/searchFilters';
import { PaginationBar } from './PaginationBar';
import { ProfileSecurityPanel } from './ProfileSecurityPanel';
import { VeloSubsLogo } from './VeloAppIcons';

type SubsNavId =
  | 'explore'
  | 'traffic'
  | 'licenses'
  | 'monthly'
  | 'orders'
  | 'plans'
  | 'emails'
  | 'schedule'
  | 'settings';

interface VeloSubsViewProps {
  data: SubsDashboardData;
  onRefresh: () => Promise<void>;
  onSwitchToHub: () => void;
  onLogout: () => void;
  onSetSubsData: (next: SubsDashboardData) => void;
  onSyncHub: () => Promise<void>;
}

export function VeloSubsView({
  data,
  onRefresh,
  onSwitchToHub,
  onLogout,
  onSetSubsData,
  onSyncHub,
}: VeloSubsViewProps) {
  const [activeNav, setActiveNav] = useState<SubsNavId>('explore');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'this_month'>('this_month');
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [adminProfileModalOpen, setAdminProfileModalOpen] = useState(false);
  const [adminProfileTab, setAdminProfileTab] = useState<'profile' | 'change_password' | 'change_email'>('profile');
  const [adminNameInput, setAdminNameInput] = useState(data.developerProfile?.name ?? 'Developer Admin');
  const [adminPhoneInput, setAdminPhoneInput] = useState(data.developerProfile?.phone ?? '081190002026');
  const [busy, setBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Pagination states
  const [licensePage, setLicensePage] = useState(1);
  const [ordersPage, setOrdersPage] = useState(1);
  const [emailsPage, setEmailsPage] = useState(1);
  const [schedulePage, setSchedulePage] = useState(1);

  // Bundle Plan CRUD state
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planName, setPlanName] = useState('');
  const [planTagline, setPlanTagline] = useState('');
  const [planModules, setPlanModules] = useState<VeloModuleId[]>(['pos', 'flow']);
  const [planMonthlyPrice, setPlanMonthlyPrice] = useState(49_000);
  const [planAnnualPrice, setPlanAnnualPrice] = useState(490_000);
  const [planPolicy, setPlanPolicy] = useState('');
  const [planFeaturesText, setPlanFeaturesText] = useState('');
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(null);

  // Issue manual modal state
  const [manualName, setManualName] = useState('');
  const [manualBusinessName, setManualBusinessName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualPlan, setManualPlan] = useState<PlanId>('pro_bundle');
  const [manualDays, setManualDays] = useState(30);
  const [manualIsTrial, setManualIsTrial] = useState(false);

  // Velo Subs Payment / Midtrans settings state
  const initialPay = data.paymentConfig;
  const [subsPayMethod, setSubsPayMethod] = useState<'midtrans_own' | 'qris_static'>(
    initialPay?.activeMethod ?? 'midtrans_own',
  );
  const [subsMerchantId, setSubsMerchantId] = useState(
    initialPay?.midtransMerchantId ?? 'G990128300',
  );
  const [subsEnv, setSubsEnv] = useState<'sandbox' | 'production'>(
    initialPay?.midtransEnvironment ?? 'sandbox',
  );
  const [subsClientKey, setSubsClientKey] = useState(
    initialPay?.midtransClientKey ?? 'SB-Mid-client-VeloSubsWorker',
  );
  const [subsServerKey, setSubsServerKey] = useState(
    initialPay?.midtransServerKeyMasked ?? 'SB-Mid-server-••••••••subs',
  );
  const [subsQrisName, setSubsQrisName] = useState(
    initialPay?.qrisMerchantName ?? 'PT Velo Digital Indonesia',
  );
  const [subsQrisNmid, setSubsQrisNmid] = useState(
    initialPay?.qrisNmid ?? 'ID2026009182736',
  );
  const [subsQrisPhoto, setSubsQrisPhoto] = useState(initialPay?.qrisImageDataUrl ?? '');

  useEffect(() => {
    if (!data.paymentConfig) return;
    setSubsPayMethod(data.paymentConfig.activeMethod);
    setSubsMerchantId(data.paymentConfig.midtransMerchantId);
    setSubsEnv(data.paymentConfig.midtransEnvironment);
    setSubsClientKey(data.paymentConfig.midtransClientKey);
    setSubsServerKey(data.paymentConfig.midtransServerKeyMasked);
    setSubsQrisName(data.paymentConfig.qrisMerchantName);
    setSubsQrisNmid(data.paymentConfig.qrisNmid);
    setSubsQrisPhoto(data.paymentConfig.qrisImageDataUrl);
  }, [data.paymentConfig]);

  useEffect(() => {
    if (!data.developerProfile) return;
    setAdminNameInput(data.developerProfile.name);
    setAdminPhoneInput(data.developerProfile.phone);
  }, [data.developerProfile]);

  function openAdminProfileModal(tab: 'profile' | 'change_password' | 'change_email' = 'profile') {
    setAdminNameInput(data.developerProfile?.name ?? 'Developer Admin');
    setAdminPhoneInput(data.developerProfile?.phone ?? '081190002026');
    setAdminProfileTab(tab);
    setAdminProfileModalOpen(true);
  }

  async function handleSaveAdminProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/subs/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: adminNameInput,
          phone: adminPhoneInput,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        dashboard?: SubsDashboardData;
        error?: string;
      };
      if (!res.ok) {
        notify(payload.error || 'Gagal menyimpan profil Admin Developer.');
        return;
      }
      if (payload.dashboard) {
        onSetSubsData(payload.dashboard);
      }
      setAdminProfileModalOpen(false);
      notify('Profil & nomor kontak Admin Developer diperbarui.');
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  function notify(msg: string) {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3600);
  }

  function handleSearchChange(next: string) {
    setSearchQuery(next);
    setLicensePage(1);
    setOrdersPage(1);
    setEmailsPage(1);
    setSchedulePage(1);
  }

  const filteredLicenses = useMemo(
    () => filterSubsLicenses(data.licenses, data.pricingPlans, searchQuery),
    [data.licenses, data.pricingPlans, searchQuery],
  );

  const filteredOrders = useMemo(
    () => filterSubsOrders(data.orders, data.pricingPlans, searchQuery),
    [data.orders, data.pricingPlans, searchQuery],
  );

  const filteredEmails = useMemo(
    () => filterSubsEmails(data.emailLogs, searchQuery),
    [data.emailLogs, searchQuery],
  );

  const sortedSchedule = useMemo(
    () =>
      [...data.licenses].sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt)),
    [data.licenses],
  );

  const filteredSchedule = useMemo(
    () => filterSubsLicenses(sortedSchedule, data.pricingPlans, searchQuery),
    [sortedSchedule, data.pricingPlans, searchQuery],
  );

  const filteredPlans = useMemo(
    () => filterPricingPlans(data.pricingPlans, searchQuery),
    [data.pricingPlans, searchQuery],
  );

  const filteredMonthlySeries = useMemo(
    () => filterSubsMonthlySeries(data.metrics.monthlySeries, searchQuery),
    [data.metrics.monthlySeries, searchQuery],
  );

  const expiringSoonCount = useMemo(
    () =>
      data.licenses.filter(
        (l) => !l.revoked && Date.parse(l.expiresAt) - Date.now() <= 21 * 86400_000,
      ).length,
    [data.licenses],
  );

  const donutItems: DonutGaugeItem[] = useMemo(() => {
    const totalLic = Math.max(1, data.licenses.length);
    const countPlan = (id: PlanId) =>
      data.licenses.filter((l) => l.planId === id && !l.revoked).length;
    const sentEmails = data.emailLogs.filter((e) => e.status === 'sent').length;
    const emailPct =
      data.emailLogs.length > 0
        ? Math.round((sentEmails / data.emailLogs.length) * 100)
        : 100;
    const activePct = Math.round(
      ((data.metrics.activePaid + data.metrics.activeTrials) / totalLic) * 100,
    );

    return [
      {
        label: 'Konversi Paid',
        pct: data.metrics.conversionRatePct,
        sublabel: `${data.metrics.activePaid} berbayar`,
      },
      {
        label: 'Velo PRO',
        pct: Math.round((countPlan('pro_bundle') / totalLic) * 100),
        sublabel: `${countPlan('pro_bundle')} tenant`,
      },
      {
        label: 'Add-on Flow',
        pct: Math.round((countPlan('flow_addon') / totalLic) * 100),
        sublabel: `${countPlan('flow_addon')} tenant`,
      },
      {
        label: 'HRIS + ESS',
        pct: Math.round((countPlan('hris_addon') / totalLic) * 100),
        sublabel: `${countPlan('hris_addon')} tenant`,
      },
      {
        label: 'Lisensi Aktif',
        pct: activePct,
        sublabel: `${data.metrics.activeTrials} trial`,
      },
      {
        label: 'Email Terkirim',
        pct: Math.max(85, emailPct),
        sublabel: `${data.emailLogs.length} log`,
      },
    ];
  }, [data]);

  async function runSubsAction(
    action: SubsActionType,
    licenseKey?: string,
    extra?: Record<string, unknown>,
  ) {
    setBusy(true);
    try {
      const res = await fetch('/api/subs/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, licenseKey, ...extra }),
      });
      if (res.ok) {
        const next = (await res.json()) as SubsDashboardData;
        onSetSubsData(next);
        await onSyncHub();
        const labelMap: Record<SubsActionType, string> = {
          revoke: `Lisensi ${licenseKey} dicabut (revoked).`,
          restore: `Lisensi ${licenseKey} dipulihkan aktif.`,
          extend_7d: `Lisensi ${licenseKey} diperpanjang +7 hari.`,
          resend_email: `Email lisensi dikirim ulang ke pemilik ${licenseKey}.`,
          issue_manual: 'Lisensi manual berhasil diterbitkan & email terkirim.',
        };
        notify(labelMap[action]);
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePollMidtrans(order: MidtransOrderRecord) {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/midtrans/status?orderId=${encodeURIComponent(order.orderId)}&simulate=settlement`,
      );
      if (res.ok) {
        await onRefresh();
        await onSyncHub();
        notify(`Order ${order.orderId} dikonfirmasi Settlement & lisensi diterbitkan.`);
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleIssueManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!manualEmail.trim()) return;
    await runSubsAction('issue_manual', undefined, {
      ownerName: manualName.trim() || manualEmail.split('@')[0],
      businessName: manualBusinessName.trim() || undefined,
      ownerEmail: manualEmail.trim(),
      planId: manualPlan,
      durationDays: manualDays,
      isTrial: manualIsTrial,
    });
    setManualName('');
    setManualBusinessName('');
    setManualEmail('');
    setIssueModalOpen(false);
  }

  function handleSubsQrisPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSubsQrisPhoto(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveSubsPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/subs/payment-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activeMethod: subsPayMethod,
          midtransMerchantId: subsMerchantId,
          midtransClientKey: subsClientKey,
          midtransServerKeyMasked: subsServerKey,
          midtransEnvironment: subsEnv,
          qrisMerchantName: subsQrisName,
          qrisNmid: subsQrisNmid,
          qrisImageDataUrl: subsQrisPhoto,
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as SubsDashboardData;
        onSetSubsData(next);
        await onSyncHub();
        notify(
          subsPayMethod === 'qris_static'
            ? 'Pengaturan QRIS Statis Velo Subs disimpan & disinkronkan ke Velo Hub.'
            : `Pengaturan Midtrans (${subsEnv.toUpperCase()}) Velo Subs disimpan & disinkronkan.`,
        );
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  function openCreatePlanModal() {
    setEditingPlanId(null);
    setPlanName('');
    setPlanTagline('Paket bundle fleksibel untuk UMKM');
    setPlanModules(['pos', 'flow']);
    setPlanMonthlyPrice(59_000);
    setPlanAnnualPrice(590_000);
    setPlanPolicy('Multi-modul + sinkronisasi cloud');
    setPlanFeaturesText('Velo POS Offline-First\nVelo Flow Multi-Gudang\nDukungan Prioritas');
    setPlanModalOpen(true);
  }

  function openEditPlanModal(plan: PricingPlan) {
    setEditingPlanId(plan.id);
    setPlanName(plan.name);
    setPlanTagline(plan.tagline);
    setPlanModules([...plan.modules]);
    setPlanMonthlyPrice(plan.monthlyPriceIdr);
    setPlanAnnualPrice(plan.annualPriceIdr);
    setPlanPolicy(plan.policy);
    setPlanFeaturesText(plan.features.join('\n'));
    setPlanModalOpen(true);
  }

  function togglePlanModule(mod: VeloModuleId) {
    if (mod === 'pos') return;
    setPlanModules((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod],
    );
  }

  async function handleSavePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!planName.trim()) return;
    setBusy(true);
    try {
      const features = planFeaturesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const modules: VeloModuleId[] = planModules.includes('pos')
        ? planModules
        : ['pos', ...planModules];
      const url = editingPlanId
        ? `/api/subs/plans/${encodeURIComponent(editingPlanId)}`
        : '/api/subs/plans';
      const method = editingPlanId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: planName.trim(),
          tagline: planTagline.trim(),
          modules,
          monthlyPriceIdr: Number(planMonthlyPrice) || 0,
          annualPriceIdr: Number(planAnnualPrice) || 0,
          policy: planPolicy.trim(),
          features,
        }),
      });
      if (res.ok) {
        const next = (await res.json()) as SubsDashboardData;
        onSetSubsData(next);
        await onSyncHub();
        setPlanModalOpen(false);
        notify(
          editingPlanId
            ? `Paket bundle "${planName.trim()}" berhasil diperbarui.`
            : `Paket bundle baru "${planName.trim()}" ditambahkan & sinkron ke Velo Hub.`,
        );
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePlan(planId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/subs/plans/${encodeURIComponent(planId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const next = (await res.json()) as SubsDashboardData;
        onSetSubsData(next);
        await onSyncHub();
        setConfirmDeletePlanId(null);
        notify('Paket bundle berhasil dihapus.');
      }
    } catch {
      notify('Koneksi ke server terganggu. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  function handleExportExcel() {
    const report = buildVeloSubsLicenseReport(
      data.licenses,
      data.pricingPlans,
      data.orders,
    );
    downloadExcelReport(
      `velo-subs-lisensi-${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Lisensi Velo Subs',
      report.headers,
      report.rows,
      {
        cellStyles: report.cellStyles,
        accentHex: '3E53A0',
        summaryRows: [
          ['Laporan', 'Laporan Lisensi & Konversi Velo Subs'],
          ['Ringkasan', report.summarySubtitle],
        ],
      },
    );
    notify('Data lengkap lisensi & konversi (berwarna) diunduh sebagai Excel (.xlsx).');
  }

  function handleExportPdf() {
    const report = buildVeloSubsLicenseReport(
      data.licenses,
      data.pricingPlans,
      data.orders,
    );
    downloadPdfReport(
      `velo-subs-laporan-${new Date().toISOString().slice(0, 10)}.pdf`,
      'Laporan Lisensi & Konversi Velo Subs',
      report.summarySubtitle,
      report.headers,
      report.rows,
      [62, 83, 160],
      {
        cellStyles: report.cellStyles,
        extraPdfLines: [
          'Keterangan Warna: Tipe (Kuning = Trial 14 Hari · Hijau = Berbayar · Biru = Basic) | Pengguna (Biru = Pengguna Baru · Ungu = Pengguna Lama)',
        ],
      },
    );
    notify('Laporan lengkap lisensi & konversi (berwarna) diunduh sebagai PDF (.pdf).');
  }

  const navItems: Array<{
    id: SubsNavId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    badgeAlert?: boolean;
  }> = [
    { id: 'explore', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      id: 'traffic',
      label: 'Konversi & Edge',
      icon: <TrendingUp className="w-4 h-4" />,
      badge: data.metrics.activeTrials,
    },
    {
      id: 'licenses',
      label: 'Lisensi Aktif',
      icon: <KeyRound className="w-4 h-4" />,
      badge: data.licenses.length,
    },
    {
      id: 'plans',
      label: 'Paket UMKM',
      icon: <CreditCard className="w-4 h-4" />,
      badge: data.pricingPlans.length,
    },
    {
      id: 'orders',
      label: 'Order Midtrans',
      icon: <RefreshCw className="w-4 h-4" />,
      badge: data.orders.length,
    },
    {
      id: 'emails',
      label: 'Email Resend',
      icon: <Mail className="w-4 h-4" />,
      badge: data.emailLogs.length,
    },
    {
      id: 'schedule',
      label: 'Jadwal Expired',
      icon: <CalendarClock className="w-4 h-4" />,
      badge: expiringSoonCount,
      badgeAlert: expiringSoonCount > 0,
    },
    {
      id: 'monthly',
      label: 'Laporan Bulanan',
      icon: <FileText className="w-4 h-4" />,
      badge: data.metrics.monthlySeries.length,
    },
    { id: 'settings', label: 'Midtrans & Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const pagedLicenses = useMemo(
    () => paginateItems(filteredLicenses, licensePage, 5),
    [filteredLicenses, licensePage],
  );

  const pagedOrders = useMemo(
    () => paginateItems(filteredOrders, ordersPage, 5),
    [filteredOrders, ordersPage],
  );

  const pagedEmails = useMemo(
    () => paginateItems(filteredEmails, emailsPage, 6),
    [filteredEmails, emailsPage],
  );

  const pagedSchedule = useMemo(
    () => paginateItems(filteredSchedule, schedulePage, 5),
    [filteredSchedule, schedulePage],
  );

  return (
    <div className="min-h-screen bg-[#DCE2F2] p-2 sm:p-4 lg:p-5 flex items-stretch justify-center">
      <div className="w-full max-w-[1440px] bg-[#F4F6FB] rounded-[28px] shadow-[0_24px_60px_rgba(30,41,59,0.14)] overflow-hidden flex flex-col lg:flex-row relative">
        {/* Mobile Header */}
        <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-[#3E53A0] text-white">
          <div className="flex items-center gap-2.5">
            <VeloSubsLogo className="w-8 h-8" />
            <span className="font-display font-bold text-base">Velo Subs</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSwitchToHub}
              className="px-3 py-1.5 rounded-lg bg-white/15 text-white text-xs font-semibold"
            >
              Velo Hub
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu Velo Subs"
              className="p-2 rounded-lg text-white/90 hover:bg-white/10"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* COLUMN 1: ROYAL-BLUE SIDEBAR (Matching velo subs (1).jpg) */}
        <aside
          className={`${
            mobileMenuOpen ? 'flex fixed inset-y-0 left-0 z-40 shadow-2xl' : 'hidden lg:flex'
          } w-[232px] bg-gradient-to-b from-[#3E53A0] via-[#4258A8] to-[#3A4D96] text-white shrink-0 flex-col justify-between py-6 pl-4 select-none`}
        >
          <div className="space-y-6">
            <div className="pr-4 pl-2 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <VeloSubsLogo className="w-8 h-8 drop-shadow" />
                <div>
                  <div className="font-display text-base font-bold tracking-tight leading-tight">
                    Velo Subs
                  </div>
                  <div className="text-[10px] text-indigo-200 font-medium">
                    Developer Console
                  </div>
                </div>
              </div>
              {mobileMenuOpen && (
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="lg:hidden p-1 text-indigo-100"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <nav aria-label="Navigasi Velo Subs" className="space-y-1">
              {navItems.map((item) => {
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 pl-4 pr-4 py-2.5 rounded-l-full text-xs transition-all text-left whitespace-nowrap ${
                      active
                        ? 'bg-[#F4F6FB] text-[#3E53A0] font-bold shadow-xs'
                        : 'text-indigo-100/90 hover:text-white hover:bg-white/10 font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className={active ? 'text-[#3E53A0] shrink-0' : 'text-indigo-200 shrink-0'}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        data-testid={`subs-badge-${item.id}`}
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
                          active
                            ? item.badgeAlert
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-[#3E53A0] text-white'
                            : item.badgeAlert
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-white/18 text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pr-4 pl-1 pt-4 border-t border-white/15 space-y-1.5 mt-4">
            <button
              type="button"
              onClick={onSwitchToHub}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/15 hover:bg-white/25 text-white transition-colors"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>Buka Velo Hub</span>
            </button>
            <button
              type="button"
              onClick={() => setHelpModalOpen(true)}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-xs text-indigo-100 hover:bg-white/10"
            >
              <HelpCircle className="w-4 h-4 text-indigo-200" />
              <span>Help &amp; API</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-xs text-rose-200 hover:bg-rose-500/25 font-semibold"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar (Logout)</span>
            </button>
          </div>
        </aside>

        {/* COLUMN 2 + 3: MAIN CONTENT AREA */}
        <div className="flex-1 min-w-0 p-5 sm:p-6 space-y-5 overflow-y-auto velo-scrollbar">
          {/* Top Utility Bar (Matching velo subs (1) & (2)) */}
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Cari lisensi, tenant, email, atau order..."
                aria-label="Cari di Velo Subs"
                className="w-full bg-white rounded-xl pl-4 pr-10 py-2.5 text-xs sm:text-sm text-slate-700 placeholder:text-slate-400 border border-slate-100 shadow-xs focus:outline-none focus:ring-2 focus:ring-[#3E53A0]/25 [&::-webkit-search-cancel-button]:hidden"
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

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveNav('settings')}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                {data.paymentConfig?.activeMethod === 'qris_static'
                  ? 'IDR · QRIS Statis'
                  : data.paymentConfig?.midtransEnvironment === 'production'
                    ? 'IDR · Midtrans Live'
                    : 'IDR · Sandbox'}
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                aria-label="Export Laporan Excel"
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 text-xs font-semibold"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                aria-label="Unduh Laporan PDF"
                className="px-3 py-2 rounded-xl bg-[#3E53A0] text-white hover:bg-[#34468B] inline-flex items-center gap-1.5 text-xs font-semibold shadow-xs"
              >
                <FileText className="w-4 h-4" />
                <span>PDF</span>
              </button>

              <button
                type="button"
                onClick={() => openAdminProfileModal('profile')}
                aria-label="Buka Profil & Keamanan Admin Developer"
                className="hidden sm:flex items-center gap-2.5 pl-2 border-l border-slate-200 hover:opacity-85 transition-opacity text-left"
              >
                <img
                  src={BUNDLED_AVATARS.developer}
                  alt={data.developerProfile?.name ?? 'Developer Admin'}
                  className="w-9 h-9 rounded-full object-cover border border-slate-200"
                />
                <div className="leading-tight">
                  <div className="text-xs font-bold text-slate-900">
                    {data.developerProfile?.name ?? 'Developer Admin'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {data.developerProfile?.email ?? 'dev@velo-ecosystem.id'}
                  </div>
                </div>
              </button>
            </div>
          </header>

          {searchQuery.trim() && (
            <div
              role="region"
              aria-label="Ringkasan hasil pencarian Velo Subs"
              className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl px-4 py-2.5 border border-slate-100 shadow-xs text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 font-medium mr-1">
                  Hasil untuk &ldquo;{searchQuery.trim()}&rdquo;:
                </span>
                {(
                  [
                    { id: 'licenses', label: 'Lisensi', count: filteredLicenses.length },
                    { id: 'orders', label: 'Order', count: filteredOrders.length },
                    { id: 'plans', label: 'Paket', count: filteredPlans.length },
                    { id: 'emails', label: 'Email', count: filteredEmails.length },
                    { id: 'schedule', label: 'Jadwal', count: filteredSchedule.length },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveNav(tab.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold tabular-nums transition-colors ${
                      activeNav === tab.id
                        ? 'bg-[#3E53A0] text-white'
                        : 'bg-[#EFF2FF] text-[#3E53A0] hover:bg-[#E0E7FF]'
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

          {/* Main Grid: Center (8 cols) + Right Context Panel (4 cols) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* CENTER WORKSPACE */}
            <div className="xl:col-span-8 space-y-5">
              {activeNav !== 'explore' && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl px-4 py-3 border border-slate-100 shadow-xs">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveNav('explore')}
                      className="px-3 py-1.5 rounded-xl bg-[#EFF2FF] text-[#3E53A0] hover:bg-[#E0E7FF] text-xs font-semibold transition-colors"
                    >
                      &larr; Dashboard
                    </button>
                    <span className="text-xs font-bold text-slate-900">
                      {navItems.find((n) => n.id === activeNav)?.label ?? 'Konsol Velo Subs'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIssueModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#3E53A0] hover:bg-[#334689] text-white text-xs font-semibold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Terbitkan Lisensi</span>
                  </button>
                </div>
              )}

              {activeNav === 'explore' && (
                <>
                  {/* Greeting Hero Card (Matching velo subs (1).jpg) */}
                  <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-100 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
                    <div className="space-y-2 max-w-2xl">
                      <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                        Halo, Developer Velo!
                      </h1>
                      <p className="text-xs sm:text-[13px] text-slate-500 leading-relaxed">
                        Ada <strong className="text-[#3E53A0]">{data.metrics.activeTrials} trial 14 hari</strong> aktif
                        dan <strong className="text-slate-800">{data.metrics.activePaid} lisensi berbayar</strong> dengan
                        rasio konversi {data.metrics.conversionRatePct}%. Kelola paket UMKM dan settlement Midtrans dari sini.
                      </p>
                      <div className="pt-1 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setIssueModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3E53A0] hover:bg-[#334689] text-white text-xs font-semibold transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Terbitkan Lisensi Manual</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveNav('plans')}
                          className="px-3.5 py-2 rounded-xl bg-[#EFF2FF] hover:bg-[#E0E7FF] text-[#3E53A0] text-xs font-semibold transition-colors"
                        >
                          Kelola Paket Bundle
                        </button>
                      </div>
                    </div>
                  </section>

                  {/* Top Tenant Strip + Total Revenue Account Card (Matching velo subs (2).jpg) */}
                  <section className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                    <div className="md:col-span-8 bg-white rounded-2xl p-4 border border-slate-100 shadow-xs space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-xs font-bold text-slate-900">
                          Tenant &amp; Owner Terbaru
                        </h2>
                        <button
                          type="button"
                          onClick={() => setActiveNav('licenses')}
                          className="text-[11px] font-semibold text-[#3E53A0] hover:underline"
                        >
                          Lihat Semua
                        </button>
                      </div>
                      {filteredLicenses.length === 0 ? (
                        <div className="py-5 text-center text-xs text-slate-400">
                          Tidak ada tenant yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {filteredLicenses.slice(0, 3).map((lic: LicensePayload) => (
                            <button
                              key={lic.licenseKey}
                              type="button"
                              onClick={() => {
                                handleSearchChange(lic.ownerEmail);
                                setActiveNav('licenses');
                              }}
                              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#F8F9FD] hover:bg-[#EEF2FF] border border-slate-100 text-left transition-colors"
                            >
                              <img
                                src={getPersonAvatarUrl(lic.ownerName, lic.ownerEmail)}
                                alt={lic.ownerName}
                                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 truncate">
                                  {lic.ownerName}
                                </div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  {lic.isDemo
                                    ? 'Akun Demo (14 Hari)'
                                    : getPlanById(lic.planId, data.pricingPlans).name}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="md:col-span-4 bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">Pendapatan Midtrans</span>
                        <button
                          type="button"
                          onClick={() => setActiveNav('orders')}
                          className="text-[11px] font-semibold text-[#3E53A0] hover:underline"
                        >
                          Order
                        </button>
                      </div>
                      <div className="font-display text-xl font-bold text-slate-900 tabular-nums mt-2">
                        {formatIdr(data.metrics.totalRevenueIdr)}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                        <span>{data.metrics.activePaid} Paid · {data.metrics.activeTrials} Trial</span>
                        <span className="font-semibold text-emerald-600">Settlement</span>
                      </div>
                    </div>
                  </section>
                </>
              )}

              {(activeNav === 'explore' || activeNav === 'traffic') && (
                /* Performance Spline Chart + Circular Donut Gauges (Matching velo subs (1).jpg) */
                <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-7 bg-white rounded-2xl p-5 border border-slate-100 shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-bold text-slate-900">
                        Performa Traffic Trial &amp; Paid
                      </h2>
                      <span className="px-2.5 py-1 rounded-lg bg-[#EFF2FF] text-[#3E53A0] text-[11px] font-semibold">
                        Jul – Des 2026
                      </span>
                    </div>
                    <SubsSplineChart series={data.metrics.monthlySeries} />
                  </div>

                  <div className="lg:col-span-5 bg-white rounded-2xl p-5 border border-slate-100 shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-sm font-bold text-slate-900">
                        Statistik Adopsi Modul
                      </h2>
                      <span className="text-[11px] text-slate-400 font-medium">Live</span>
                    </div>
                    <SubsDonutGauges items={donutItems} />
                  </div>
                </section>
              )}

              {/* Dynamic Operations Panel per Active Nav */}
              {activeNav === 'orders' ? (
                <section className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Monitor Order Midtrans Sandbox
                    </h2>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {filteredOrders.length} transaksi
                    </span>
                  </div>
                  {pagedOrders.items.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada order Midtrans yang cocok dengan pencarian.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {pagedOrders.items.map((ord) => (
                        <div key={ord.orderId} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-mono font-bold text-slate-900">{ord.orderId}</div>
                            <div className="text-slate-500">
                              {ord.ownerName} ({ord.ownerEmail}) · {getPlanById(ord.planId, data.pricingPlans).name} ({ord.billingCycle})
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-bold text-slate-900 tabular-nums">
                              {formatIdr(ord.grossAmount)}
                            </span>
                            <span
                              className={`font-semibold uppercase text-[11px] ${
                                ord.status === 'settlement' ? 'text-emerald-600' : 'text-amber-600'
                              }`}
                            >
                              {ord.status}
                            </span>
                            {ord.status !== 'settlement' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handlePollMidtrans(ord)}
                                className="px-3 py-1.5 rounded-lg bg-[#3E53A0] text-white text-[11px] font-semibold hover:bg-[#334689]"
                              >
                                Poll &amp; Settle
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <PaginationBar
                    accent="subs"
                    currentPage={pagedOrders.currentPage}
                    totalPages={pagedOrders.totalPages}
                    totalItems={pagedOrders.totalItems}
                    onPageChange={setOrdersPage}
                  />
                </section>
              ) : activeNav === 'plans' ? (
                <section className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Kelola Paket Bundle UMKM &amp; Aturan Subscription
                    </h2>
                    <button
                      type="button"
                      onClick={openCreatePlanModal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3E53A0] text-white text-xs font-semibold hover:bg-[#334689]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Paket Bundle</span>
                    </button>
                  </div>
                  {filteredPlans.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada paket bundle yang cocok dengan pencarian.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {filteredPlans.map((plan) => (
                        <div key={plan.id} className="rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-3 bg-slate-50/40">
                          <div className="space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="text-sm font-bold text-slate-900">{plan.name}</span>
                                <div className="text-[11px] text-slate-500">{plan.tagline}</div>
                              </div>
                              <div className="text-right">
                                <div className="text-xs font-bold text-[#3E53A0] tabular-nums">
                                  {formatIdr(plan.monthlyPriceIdr)}/bln
                                </div>
                                <div className="text-[10px] text-slate-400 tabular-nums">
                                  {formatIdr(plan.annualPriceIdr)}/thn
                                </div>
                              </div>
                            </div>
                            <div className="text-xs text-slate-600">{plan.policy}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              Modul: [{plan.modules.join(', ')}]
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-2.5 border-t border-slate-200/70">
                            <span className="text-[11px] text-slate-400 font-mono">ID: {plan.id}</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`Edit ${plan.name}`}
                                title="Edit Paket"
                                onClick={() => openEditPlanModal(plan)}
                                className="w-8 h-8 rounded-lg bg-[#3E53A0] hover:bg-[#334689] text-white inline-flex items-center justify-center transition-colors shadow-xs"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {plan.id !== 'basic' &&
                                (confirmDeletePlanId === plan.id ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      aria-label={`Konfirmasi hapus ${plan.name}`}
                                      title="Konfirmasi Hapus"
                                      onClick={() => handleDeletePlan(plan.id)}
                                      className="w-8 h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center transition-colors shadow-xs"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Batal hapus ${plan.name}`}
                                      title="Batal"
                                      onClick={() => setConfirmDeletePlanId(null)}
                                      className="w-8 h-8 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 inline-flex items-center justify-center transition-colors"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label={`Hapus ${plan.name}`}
                                    title="Hapus Paket"
                                    onClick={() => setConfirmDeletePlanId(plan.id)}
                                    className="w-8 h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center transition-colors shadow-xs"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ))}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ) : activeNav === 'emails' ? (
                <section className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Log Pengiriman Email Otomatis (Resend &amp; OTP)
                    </h2>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {filteredEmails.length} email tercatat
                    </span>
                  </div>
                  {pagedEmails.items.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada log email yang cocok dengan pencarian.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {pagedEmails.items.map((eml) => (
                        <div key={eml.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-bold text-slate-900">{eml.subject}</div>
                            <div className="text-slate-500">
                              {eml.recipient} · Key <span className="font-mono">{eml.licenseKey}</span> ·{' '}
                              {new Date(eml.sentAt).toLocaleString('id-ID')}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runSubsAction('resend_email', eml.licenseKey)}
                            className="px-3 py-1.5 rounded-lg bg-[#EFF2FF] text-[#3E53A0] font-semibold hover:bg-[#E0E7FF]"
                          >
                            Kirim Ulang
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <PaginationBar
                    accent="subs"
                    currentPage={pagedEmails.currentPage}
                    totalPages={pagedEmails.totalPages}
                    totalItems={pagedEmails.totalItems}
                    onPageChange={setEmailsPage}
                  />
                </section>
              ) : activeNav === 'schedule' ? (
                <section className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Jadwal Kedaluwarsa Trial &amp; Lisensi
                    </h2>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {filteredSchedule.length} jadwal
                    </span>
                  </div>
                  {pagedSchedule.items.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada jadwal kedaluwarsa yang cocok dengan pencarian.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {pagedSchedule.items.map((lic) => {
                        const daysLeft = Math.max(
                          0,
                          Math.ceil((Date.parse(lic.expiresAt) - Date.now()) / 86400_000),
                        );
                        return (
                          <div key={lic.licenseKey} className="py-3 flex items-center justify-between gap-3 text-xs">
                            <div>
                              <div className="font-bold text-slate-900">
                                {lic.ownerName} ({getPlanById(lic.planId, data.pricingPlans).name})
                              </div>
                              <div className="text-slate-500 tabular-nums">
                                Sisa {daysLeft} hari · Berakhir {new Date(lic.expiresAt).toLocaleDateString('id-ID')}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => runSubsAction('extend_7d', lic.licenseKey)}
                              className="px-3 py-1.5 rounded-lg bg-[#3E53A0] text-white font-semibold hover:bg-[#334689]"
                            >
                              Perpanjang +7 Hari
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <PaginationBar
                    accent="subs"
                    currentPage={pagedSchedule.currentPage}
                    totalPages={pagedSchedule.totalPages}
                    totalItems={pagedSchedule.totalItems}
                    onPageChange={setSchedulePage}
                  />
                </section>
              ) : activeNav === 'monthly' || activeNav === 'traffic' ? (
                <section className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      {activeNav === 'traffic'
                        ? 'Rincian Traffic Demo/Trial vs Konversi'
                        : 'Laporan Pendapatan Bulanan'}
                    </h2>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportExcel}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Unduh Excel
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPdf}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EFF2FF] text-[#3E53A0] text-xs font-semibold hover:bg-[#E0E7FF]"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Unduh PDF
                      </button>
                    </div>
                  </div>
                  {filteredMonthlySeries.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada laporan bulan yang cocok dengan pencarian.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {filteredMonthlySeries.map((m) => (
                        <div key={m.month} className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs">
                          <div className="font-bold text-slate-900">{m.month} 2026</div>
                          <div className="text-slate-500 mt-1 tabular-nums">
                            {m.trials} Trial → {m.paid} Paid ({Math.round((m.paid / Math.max(1, m.trials)) * 100)}%)
                          </div>
                          <div className="font-bold text-[#3E53A0] mt-1 tabular-nums">
                            Rp {(m.revenueMillions * 1_000_000).toLocaleString('id-ID')}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ) : activeNav === 'settings' ? (
                <section className="space-y-4">
                  <form
                    onSubmit={handleSaveSubsPayment}
                    className="bg-white rounded-2xl p-6 shadow-xs border border-slate-100 space-y-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                          <CreditCard className="w-4 h-4 text-[#3E53A0]" />
                          <span>Pengaturan Gateway Pembayaran Velo Subs (Midtrans / QRIS)</span>
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Konfigurasi gateway pembayaran langganan UMKM yang diterima Velo Subs dari Velo Hub.
                        </p>
                      </div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1">
                        <button
                          type="button"
                          onClick={() => setSubsPayMethod('midtrans_own')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                            subsPayMethod === 'midtrans_own'
                              ? 'bg-white text-[#3E53A0] shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          Midtrans Gateway
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubsPayMethod('qris_static')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                            subsPayMethod === 'qris_static'
                              ? 'bg-white text-[#3E53A0] shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          QRIS Statis (Upload Foto)
                        </button>
                      </div>
                    </div>

                    {subsPayMethod === 'midtrans_own' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label htmlFor="subs-mid-id" className="block text-xs font-semibold text-slate-600 mb-1">
                            Merchant ID Midtrans Velo Subs
                          </label>
                          <input
                            id="subs-mid-id"
                            value={subsMerchantId}
                            onChange={(e) => setSubsMerchantId(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="subs-mid-env" className="block text-xs font-semibold text-slate-600 mb-1">
                            Lingkungan API Midtrans
                          </label>
                          <select
                            id="subs-mid-env"
                            value={subsEnv}
                            onChange={(e) => setSubsEnv(e.target.value as 'sandbox' | 'production')}
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                          >
                            <option value="sandbox">Sandbox (Uji Coba)</option>
                            <option value="production">Production (Live Settlement)</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="subs-client-key" className="block text-xs font-semibold text-slate-600 mb-1">
                            Client Key Midtrans
                          </label>
                          <input
                            id="subs-client-key"
                            value={subsClientKey}
                            onChange={(e) => setSubsClientKey(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="subs-server-key" className="block text-xs font-semibold text-slate-600 mb-1">
                            Server Key Midtrans
                          </label>
                          <input
                            id="subs-server-key"
                            type="password"
                            value={subsServerKey}
                            onChange={(e) => setSubsServerKey(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                        <div className="md:col-span-7 space-y-3">
                          <div>
                            <label htmlFor="subs-qris-name" className="block text-xs font-semibold text-slate-600 mb-1">
                              Nama Merchant QRIS Velo Subs
                            </label>
                            <input
                              id="subs-qris-name"
                              value={subsQrisName}
                              onChange={(e) => setSubsQrisName(e.target.value)}
                              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label htmlFor="subs-qris-nmid" className="block text-xs font-semibold text-slate-600 mb-1">
                              NMID QRIS
                            </label>
                            <input
                              id="subs-qris-nmid"
                              value={subsQrisNmid}
                              onChange={(e) => setSubsQrisNmid(e.target.value)}
                              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums"
                            />
                          </div>
                          <div>
                            <label htmlFor="subs-qris-upload" className="block text-xs font-semibold text-slate-600 mb-1">
                              Upload Foto QRIS Velo Subs
                            </label>
                            <label
                              htmlFor="subs-qris-upload"
                              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-[#3E53A0] bg-[#EFF2FF] text-[#3E53A0] text-xs font-semibold cursor-pointer hover:bg-[#E0E7FF]"
                            >
                              <Upload className="w-4 h-4" />
                              <span>{subsQrisPhoto ? 'Ganti Foto QRIS' : 'Pilih Gambar QRIS (.png / .jpg)'}</span>
                            </label>
                            <input
                              id="subs-qris-upload"
                              type="file"
                              accept="image/*"
                              onChange={handleSubsQrisPhotoUpload}
                              className="hidden"
                            />
                          </div>
                        </div>

                        <div className="md:col-span-5 rounded-2xl bg-[#F8F9FD] border border-slate-200 p-4 flex flex-col items-center justify-center text-center min-h-[172px]">
                          {subsQrisPhoto ? (
                            <img
                              src={subsQrisPhoto}
                              alt="Preview QRIS Velo Subs"
                              className="max-h-36 rounded-xl object-contain border border-slate-200 bg-white p-1"
                            />
                          ) : (
                            <div className="space-y-2 text-slate-400">
                              <QrCode className="w-11 h-11 mx-auto text-slate-300" />
                              <div className="text-xs">Belum ada foto QRIS diunggah</div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <ShieldCheck className="w-4 h-4 text-[#3E53A0]" />
                        <span>Penandatanganan Lisensi: <strong className="font-mono text-slate-700">HMAC-SHA256 Offline Verify</strong></span>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-5 py-2.5 rounded-xl bg-[#3E53A0] hover:bg-[#334689] text-white text-xs font-semibold shadow-xs"
                      >
                        Simpan Pengaturan Midtrans &amp; Pembayaran
                      </button>
                    </div>
                  </form>

                  <div className="bg-white rounded-2xl p-6 shadow-xs border border-slate-100 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        Keamanan Akun Admin Developer
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Ubah nama, nomor WhatsApp/SMS terdaftar, email Admin, atau passcode dengan OTP + CAPTCHA.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openAdminProfileModal('change_password')}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                      >
                        Ganti Passcode
                      </button>
                      <button
                        type="button"
                        onClick={() => openAdminProfileModal('change_email')}
                        className="px-3.5 py-2 rounded-xl bg-[#EFF2FF] text-[#3E53A0] hover:bg-[#E0E7FF] text-xs font-semibold"
                      >
                        Ganti Email Admin
                      </button>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Daftar Lisensi &amp; Kontrol Status Tenant
                    </h2>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {filteredLicenses.length} lisensi terdaftar
                    </span>
                  </div>

                  {pagedLicenses.items.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Tidak ada lisensi yang cocok dengan pencarian.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {pagedLicenses.items.map((lic) => (
                        <div
                          key={lic.licenseKey}
                          className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={getPersonAvatarUrl(lic.ownerName, lic.ownerEmail)}
                              alt={lic.ownerName}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">
                                {lic.ownerName} ·{' '}
                                <span className="font-mono text-[#3E53A0]">{lic.licenseKey}</span>
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {lic.ownerEmail} · {getPlanById(lic.planId, data.pricingPlans).name} · Exp{' '}
                                {new Date(lic.expiresAt).toLocaleDateString('id-ID')}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[11px] font-bold mr-1 ${
                                lic.revoked
                                  ? 'text-rose-600'
                                  : lic.isDemo
                                    ? 'text-cyan-700'
                                    : lic.isTrial
                                      ? 'text-amber-600'
                                      : 'text-emerald-600'
                              }`}
                            >
                              {lic.revoked
                                ? 'Revoked'
                                : lic.isDemo
                                  ? 'Demo 14h'
                                  : lic.isTrial
                                    ? 'Trial 14h'
                                    : 'Aktif'}
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => runSubsAction('extend_7d', lic.licenseKey)}
                              className="px-2 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-[11px] font-semibold"
                            >
                              +7 Hari
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runSubsAction(
                                  lic.revoked ? 'restore' : 'revoke',
                                  lic.licenseKey,
                                )
                              }
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                                lic.revoked
                                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                              }`}
                            >
                              {lic.revoked ? (
                                <>
                                  <RotateCcw className="w-3 h-3" />
                                  Restore
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3 h-3" />
                                  Revoke
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => runSubsAction('resend_email', lic.licenseKey)}
                              aria-label={`Kirim ulang email ${lic.licenseKey}`}
                              className="p-1.5 rounded-lg bg-[#EFF2FF] text-[#3E53A0] hover:bg-[#E0E7FF]"
                            >
                              <Send className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <PaginationBar
                    accent="subs"
                    currentPage={pagedLicenses.currentPage}
                    totalPages={pagedLicenses.totalPages}
                    totalItems={pagedLicenses.totalItems}
                    onPageChange={setLicensePage}
                  />
                </section>
              )}
            </div>

            {/* RIGHT PANEL (Timeline Jadwal Expired + Pembayaran Masuk + Upcoming Emails — Matching velo subs (1) & (2)) */}
            <aside className="xl:col-span-4 space-y-5">
              {/* Vertical Renewal / Expiry Timeline (Matching velo subs (1).jpg right Calendar card) */}
              <section className="bg-white rounded-2xl p-5 border border-slate-100 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Jadwal Expired &amp; Renewal
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveNav('schedule')}
                    className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Semua
                  </button>
                </div>

                {filteredSchedule.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center">
                    Tidak ada jadwal yang cocok.
                  </p>
                ) : (
                  <div className="space-y-3 border-l-2 border-dashed border-indigo-100 pl-3.5 ml-1">
                    {filteredSchedule.slice(0, 4).map((lic, idx) => {
                      const daysLeft = Math.max(
                        0,
                        Math.ceil((Date.parse(lic.expiresAt) - Date.now()) / 86400_000),
                      );
                      const isFirst = idx === 0;
                      return (
                        <div
                          key={lic.licenseKey}
                          className={`relative rounded-xl p-3 flex items-center justify-between gap-2 text-xs ${
                            isFirst
                              ? 'bg-[#4E65FF] text-white shadow-[0_8px_18px_rgba(78,101,255,0.24)]'
                              : 'bg-[#F8F9FD] text-slate-800 border border-slate-100'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`absolute -left-[21px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full ring-4 ring-white ${
                              isFirst ? 'bg-[#4E65FF]' : 'bg-indigo-300'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="font-bold truncate">{lic.ownerName}</div>
                            <div
                              className={`text-[10px] truncate tabular-nums ${
                                isFirst ? 'text-indigo-100' : 'text-slate-400'
                              }`}
                            >
                              {getPlanById(lic.planId, data.pricingPlans).name} · sisa {daysLeft} hari
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runSubsAction('extend_7d', lic.licenseKey)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 ${
                              isFirst
                                ? 'bg-white text-[#4E65FF] hover:bg-indigo-50'
                                : 'bg-white border border-slate-200 text-[#3E53A0] hover:bg-indigo-50'
                            }`}
                          >
                            +7 Hari
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Payments Incoming Feed (Matching velo subs (2).jpg Payments widget) */}
              <section className="bg-white rounded-2xl p-5 border border-slate-100 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Pembayaran Midtrans Masuk
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveNav('orders')}
                    className="text-[11px] font-semibold text-[#3E53A0] hover:underline"
                  >
                    Lihat Semua
                  </button>
                </div>

                {filteredOrders.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center">
                    Tidak ada pembayaran yang cocok.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredOrders.slice(0, 3).map((ord) => (
                      <div
                        key={ord.orderId}
                        className="flex items-center justify-between gap-2.5 text-xs py-1"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={getPersonAvatarUrl(ord.ownerName, ord.ownerEmail)}
                            alt={ord.ownerName}
                            className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{ord.ownerName}</div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {getPlanById(ord.planId, data.pricingPlans).name} · {ord.status}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-emerald-600 tabular-nums shrink-0">
                          +{formatIdr(ord.grossAmount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Automatic Email Feed (Matching velo subs (1).jpg Upcoming Events widget) */}
              <section className="bg-white rounded-2xl p-5 border border-slate-100 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Email Feed Otomatis (Resend)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveNav('emails')}
                    className="text-[11px] font-semibold text-[#3E53A0] hover:underline"
                  >
                    Semua
                  </button>
                </div>

                {filteredEmails.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center">
                    Tidak ada email yang cocok.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto velo-scrollbar">
                    {filteredEmails.slice(0, 4).map((eml) => (
                      <div
                        key={eml.id}
                        className="p-2.5 rounded-xl bg-[#F8F9FD] border border-slate-100 flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 truncate">{eml.subject}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {eml.recipient} · {eml.status}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runSubsAction('resend_email', eml.licenseKey)}
                          className="shrink-0 text-[11px] font-semibold text-[#3E53A0] hover:underline"
                        >
                          Kirim Ulang
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>
        </div>
      </div>

      {/* Issue Manual Modal */}
      {issueModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Issue Lisensi Manual"
        >
          <form
            onSubmit={handleIssueManualSubmit}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Terbitkan Lisensi Manual (Developer)
              </h3>
              <button
                type="button"
                onClick={() => setIssueModalOpen(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="manual-name" className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama Owner
                </label>
                <input
                  id="manual-name"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Contoh: Adi Surya"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="manual-biz" className="block text-xs font-semibold text-slate-600 mb-1">
                  Unit Usaha
                </label>
                <input
                  id="manual-biz"
                  value={manualBusinessName}
                  onChange={(e) => setManualBusinessName(e.target.value)}
                  placeholder="Contoh: Toko Kopi Maju"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="manual-email" className="block text-xs font-semibold text-slate-600 mb-1">
                Email Owner
              </label>
              <input
                id="manual-email"
                type="email"
                required
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                placeholder="owner@tokomaju.id"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="manual-plan" className="block text-xs font-semibold text-slate-600 mb-1">
                  Paket Lisensi
                </label>
                <select
                  id="manual-plan"
                  value={manualPlan}
                  onChange={(e) => setManualPlan(e.target.value as PlanId)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  {data.pricingPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="manual-days" className="block text-xs font-semibold text-slate-600 mb-1">
                  Durasi (Hari)
                </label>
                <input
                  id="manual-days"
                  type="number"
                  min={1}
                  value={manualDays}
                  onChange={(e) => setManualDays(Number(e.target.value) || 14)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={manualIsTrial}
                onChange={(e) => setManualIsTrial(e.target.checked)}
                className="rounded border-slate-300"
              />
              Tandai sebagai Lisensi Trial (VELO-TRIAL-...)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIssueModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[#3E53A0] text-white text-xs font-semibold hover:bg-[#334689]"
              >
                Terbitkan &amp; Kirim Email
              </button>
            </div>
          </form>
        </div>
      )}

      {planModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Form Kelola Paket Bundle"
        >
          <form
            onSubmit={handleSavePlan}
            className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingPlanId ? 'Edit Paket Bundle UMKM' : 'Tambah Paket Bundle Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bundle-name" className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama Paket
                </label>
                <input
                  id="bundle-name"
                  required
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="Contoh: Paket FnB Hemat"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="bundle-tagline" className="block text-xs font-semibold text-slate-600 mb-1">
                  Tagline Singkat
                </label>
                <input
                  id="bundle-tagline"
                  value={planTagline}
                  onChange={(e) => setPlanTagline(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-600 mb-1.5">
                Modul Termasuk dalam Bundle
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['pos', 'flow', 'hris', 'ess'] as VeloModuleId[]).map((mod) => {
                  const checked = planModules.includes(mod);
                  return (
                    <label
                      key={mod}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                        checked
                          ? 'border-[#3E53A0] bg-[#EFF2FF] text-[#3E53A0]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={mod === 'pos'}
                        onChange={() => togglePlanModule(mod)}
                        className="rounded border-slate-300"
                      />
                      <span className="uppercase">{mod}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bundle-monthly" className="block text-xs font-semibold text-slate-600 mb-1">
                  Harga Bulanan (IDR)
                </label>
                <input
                  id="bundle-monthly"
                  type="number"
                  min={0}
                  value={planMonthlyPrice}
                  onChange={(e) => setPlanMonthlyPrice(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="bundle-annual" className="block text-xs font-semibold text-slate-600 mb-1">
                  Harga Tahunan (IDR)
                </label>
                <input
                  id="bundle-annual"
                  type="number"
                  min={0}
                  value={planAnnualPrice}
                  onChange={(e) => setPlanAnnualPrice(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="bundle-policy" className="block text-xs font-semibold text-slate-600 mb-1">
                Kebijakan / Deskripsi Singkat
              </label>
              <input
                id="bundle-policy"
                value={planPolicy}
                onChange={(e) => setPlanPolicy(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="bundle-features" className="block text-xs font-semibold text-slate-600 mb-1">
                Daftar Fitur (1 baris per fitur)
              </label>
              <textarea
                id="bundle-features"
                rows={3}
                value={planFeaturesText}
                onChange={(e) => setPlanFeaturesText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[#3E53A0] text-white text-xs font-semibold hover:bg-[#334689]"
              >
                Simpan Paket Bundle
              </button>
            </div>
          </form>
        </div>
      )}

      {adminProfileModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Profil & Keamanan Admin Developer"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Profil &amp; Keamanan Admin Developer
              </h3>
              <button
                type="button"
                aria-label="Tutup Profil Admin Developer"
                onClick={() => setAdminProfileModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-slate-50 p-1 rounded-xl border border-slate-100 text-[11px] font-semibold">
              {(
                [
                  { id: 'profile', label: 'Profil Admin' },
                  { id: 'change_password', label: 'Ganti Passcode' },
                  { id: 'change_email', label: 'Ganti Email' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAdminProfileTab(t.id)}
                  className={`py-2 px-1 rounded-lg transition-colors ${
                    adminProfileTab === t.id
                      ? 'bg-white text-[#1D4ED8] shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {adminProfileTab === 'profile' ? (
              <form onSubmit={handleSaveAdminProfile} className="space-y-3.5">
                <div>
                  <label htmlFor="subs-admin-name" className="block text-xs font-semibold text-slate-600 mb-1">
                    Nama Admin Developer
                  </label>
                  <input
                    id="subs-admin-name"
                    required
                    value={adminNameInput}
                    onChange={(e) => setAdminNameInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="subs-admin-phone" className="block text-xs font-semibold text-slate-600 mb-1">
                    Nomor WhatsApp / SMS Terdaftar
                  </label>
                  <input
                    id="subs-admin-phone"
                    type="tel"
                    required
                    value={adminPhoneInput}
                    onChange={(e) => setAdminPhoneInput(e.target.value)}
                    placeholder="081190002026"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="subs-admin-email" className="block text-xs font-semibold text-slate-600 mb-1">
                    Email Developer Terdaftar
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="subs-admin-email"
                      type="email"
                      readOnly
                      value={data.developerProfile?.email ?? 'dev@velo-ecosystem.id'}
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-slate-50 text-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() => setAdminProfileTab('change_email')}
                      className="px-3 py-2 rounded-xl bg-blue-50 text-[#1D4ED8] text-xs font-semibold shrink-0 hover:bg-blue-100"
                    >
                      Ubah
                    </button>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAdminProfileModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-[#1D4ED8] text-white text-xs font-semibold"
                  >
                    Simpan Profil
                  </button>
                </div>
              </form>
            ) : (
              <ProfileSecurityPanel
                key={adminProfileTab}
                accent="subs"
                action={adminProfileTab}
                registeredEmail={data.developerProfile?.email ?? 'dev@velo-ecosystem.id'}
                registeredPhone={data.developerProfile?.phone ?? '081190002026'}
                sendOtpUrl="/api/subs/profile/security/send-otp"
                confirmUrl="/api/subs/profile/security/confirm"
                idPrefix={`subs-sec-${adminProfileTab}`}
                onSuccess={(resData, message) => {
                  if (resData.dashboard) {
                    onSetSubsData(resData.dashboard as SubsDashboardData);
                  }
                  setAdminProfileTab('profile');
                  setAdminProfileModalOpen(false);
                  notify(message);
                }}
              />
            )}
          </div>
        </div>
      )}

      {helpModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Referensi Endpoint Worker Velo Subs"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Endpoint Worker &amp; Midtrans
              </h3>
              <button
                type="button"
                onClick={() => setHelpModalOpen(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 font-mono text-[11px] bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>POST /api/trial/send-otp &amp; /api/trial/verify-otp</div>
              <div>POST /api/midtrans/checkout</div>
              <div>GET /api/midtrans/status?orderId=...</div>
              <div>POST /api/midtrans/webhook</div>
              <div>POST /api/sync/op</div>
              <div>GET /api/subs/dashboard &amp; POST/PUT/DELETE /api/subs/plans</div>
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
