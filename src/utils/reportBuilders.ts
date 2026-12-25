import { formatIdr, getPlanById } from '../../packages/shared/src/pricing';
import type {
  AnalyticsReportRow,
  ApprovalBatchItem,
  BranchUnitRecord,
  HubStateSnapshot,
  LicensePayload,
  MidtransOrderRecord,
  PricingPlan,
  WarehouseCategory,
} from '../../packages/shared/src/types';

export interface CellColorSpec {
  fillHex: string; // e.g. 'FEF3C7'
  textHex: string; // e.g. '92400E'
  fillRgb: [number, number, number];
  textRgb: [number, number, number];
  bold?: boolean;
}

export interface StyledReportResult {
  headers: string[];
  rows: Array<Array<string | number>>;
  cellStyles: Record<string, CellColorSpec>; // key: `${rowIdx}:${colIdx}` (0-based body row)
  summarySubtitle: string;
}

function inferUnitUsaha(license: LicensePayload): string {
  if (license.businessName && license.businessName.trim()) {
    return license.businessName.trim();
  }
  const email = license.ownerEmail.toLowerCase();
  if (email.includes('kopinusantara')) return 'Kopi Nusantara Group';
  if (email.includes('warungnusantara')) return 'Warung Nusantara';
  if (email.includes('bengkelmaju')) return 'Bengkel Maju Jaya';
  if (email.includes('rotihangat')) return 'Roti Hangat Bakery';
  if (email.includes('minimarketsegar')) return 'Minimarket Segar';
  if (email.includes('cafesenja')) return 'Cafe Senja';
  if (email.includes('salonanggun')) return 'Salon Anggun';
  const domain = email.split('@')[1]?.split('.')[0] ?? '';
  if (domain && !['gmail', 'yahoo', 'outlook', 'hotmail', 'velo'].includes(domain)) {
    return domain.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return license.ownerName ? `Usaha ${license.ownerName}` : 'Unit Usaha UMKM';
}

export function getTypeBadgeColor(typeLabel: string): CellColorSpec {
  if (typeLabel.startsWith('Demo')) {
    return {
      fillHex: 'CFFAFE',
      textHex: '0E7490',
      fillRgb: [207, 250, 254],
      textRgb: [14, 116, 144],
      bold: true,
    };
  }
  if (typeLabel.startsWith('Trial')) {
    return {
      fillHex: 'FEF3C7',
      textHex: '92400E',
      fillRgb: [254, 243, 199],
      textRgb: [146, 64, 14],
      bold: true,
    };
  }
  if (typeLabel === 'Berbayar') {
    return {
      fillHex: 'DCFCE7',
      textHex: '166534',
      fillRgb: [220, 252, 231],
      textRgb: [22, 101, 52],
      bold: true,
    };
  }
  return {
    fillHex: 'E0E7FF',
    textHex: '3730A3',
    fillRgb: [224, 231, 255],
    textRgb: [55, 48, 163],
    bold: true,
  };
}

export function getUserSegmentBadgeColor(isNewUser: boolean): CellColorSpec {
  if (isNewUser) {
    return {
      fillHex: 'DBEAFE',
      textHex: '1D4ED8',
      fillRgb: [219, 234, 254],
      textRgb: [29, 78, 216],
      bold: true,
    };
  }
  return {
    fillHex: 'F3E8FF',
    textHex: '6B21A8',
    fillRgb: [243, 232, 255],
    textRgb: [107, 33, 168],
    bold: true,
  };
}

export function getLicenseStatusColor(statusLabel: string): CellColorSpec {
  if (statusLabel === 'Aktif') {
    return {
      fillHex: 'ECFDF5',
      textHex: '047857',
      fillRgb: [236, 253, 245],
      textRgb: [4, 120, 87],
      bold: true,
    };
  }
  if (statusLabel === 'Expired') {
    return {
      fillHex: 'FFEDD5',
      textHex: '9A3412',
      fillRgb: [255, 237, 213],
      textRgb: [154, 52, 18],
      bold: true,
    };
  }
  return {
    fillHex: 'FFE4E6',
    textHex: 'BE123C',
    fillRgb: [255, 228, 230],
    textRgb: [190, 18, 60],
    bold: true,
  };
}

export function buildVeloSubsLicenseReport(
  licenses: LicensePayload[],
  pricingPlans: PricingPlan[],
  orders: MidtransOrderRecord[],
  nowMs: number = Date.now(),
): StyledReportResult {
  const settledEmails = new Set(
    orders.filter((o) => o.status === 'settlement').map((o) => o.ownerEmail.toLowerCase()),
  );

  const headers = [
    'Email',
    'Nama',
    'Unit Usaha',
    'Paket',
    'Tipe',
    'Status',
    'Pengguna Baru / Lama',
    'License Key',
    'Kedaluwarsa',
  ];

  const rows: Array<Array<string | number>> = [];
  const cellStyles: Record<string, CellColorSpec> = {};

  let trialCount = 0;
  let paidCount = 0;
  let newUserCount = 0;
  let existingUserCount = 0;

  licenses.forEach((lic, rowIdx) => {
    const plan = getPlanById(lic.planId, pricingPlans);
    const unitUsaha = inferUnitUsaha(lic);
    const typeLabel = lic.isDemo
      ? 'Demo Lokal (14H)'
      : lic.isTrial
        ? 'Trial 14 Hari'
        : lic.planId === 'basic'
          ? 'Gratis (Basic)'
          : 'Berbayar';

    const expMs = Date.parse(lic.expiresAt);
    const isExpired = Number.isFinite(expMs) && expMs < nowMs;
    const statusLabel = lic.revoked ? 'Revoked' : isExpired ? 'Expired' : 'Aktif';

    const isNewUser =
      typeof lic.isNewUser === 'boolean'
        ? lic.isNewUser
        : lic.isTrial && !settledEmails.has(lic.ownerEmail.toLowerCase());
    const userSegmentLabel = isNewUser ? 'Pengguna Baru' : 'Pengguna Lama';

    if (lic.isTrial) trialCount += 1;
    else paidCount += 1;

    if (isNewUser) newUserCount += 1;
    else existingUserCount += 1;

    rows.push([
      lic.ownerEmail,
      lic.ownerName,
      unitUsaha,
      plan.name,
      typeLabel,
      statusLabel,
      userSegmentLabel,
      lic.licenseKey,
      new Date(lic.expiresAt).toLocaleDateString('id-ID'),
    ]);

    // Col 4: Tipe, Col 5: Status, Col 6: Pengguna Baru / Lama
    cellStyles[`${rowIdx}:4`] = getTypeBadgeColor(typeLabel);
    cellStyles[`${rowIdx}:5`] = getLicenseStatusColor(statusLabel);
    cellStyles[`${rowIdx}:6`] = getUserSegmentBadgeColor(isNewUser);
  });

  const totalRevenue = orders
    .filter((o) => o.status === 'settlement')
    .reduce((sum, o) => sum + o.grossAmount, 0);

  return {
    headers,
    rows,
    cellStyles,
    summarySubtitle: `Total Revenue: ${formatIdr(totalRevenue)} · ${paidCount} Berbayar/Basic · ${trialCount} Trial · ${newUserCount} Pengguna Baru · ${existingUserCount} Pengguna Lama`,
  };
}

export interface HubSummaryReportData {
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  planName: string;
  branchFilter: string;
  scopeLabel: string;
  availableUnits: string[];
  kpis: {
    totalRevenueIdr: number;
    totalBomCostIdr: number;
    grossProfitIdr: number;
    grossMarginPct: number;
    totalTransactions: number;
    avgTransactionIdr: number;
    unitCount: number;
    approvalTotal: number;
    approvalApproved: number;
    approvalPending: number;
    approvalRejected: number;
  };
  byCategory: Array<{ category: WarehouseCategory; revenueIdr: number; pct: number }>;
  byPayment: Array<{ method: string; revenueIdr: number; pct: number }>;
  branches: BranchUnitRecord[];
  approvals: ApprovalBatchItem[];
  rows: AnalyticsReportRow[];
  tableHeaders: string[];
  tableRows: Array<Array<string | number>>;
  excelRows: Array<Array<string | number>>;
  pdfSubtitle: string;
  cellStyles: Record<string, CellColorSpec>;
}

export function buildHubSummaryReport(
  snapshot: HubStateSnapshot,
  branchFilter: string = 'ALL',
): HubSummaryReportData {
  const unitSet = new Set<string>();
  snapshot.branches.forEach((b) => unitSet.add(b.name));
  snapshot.analytics.reportRows.forEach((r) => unitSet.add(r.unitName));
  const availableUnits = Array.from(unitSet);

  const normalizedFilter =
    branchFilter && branchFilter !== 'ALL' ? branchFilter : 'ALL';

  const scopedRows =
    normalizedFilter === 'ALL'
      ? snapshot.analytics.reportRows
      : snapshot.analytics.reportRows.filter((r) => r.unitName === normalizedFilter);

  const scopedBranches =
    normalizedFilter === 'ALL'
      ? snapshot.branches
      : snapshot.branches.filter((b) => b.name === normalizedFilter);

  const scopedApprovals =
    normalizedFilter === 'ALL'
      ? snapshot.approvals
      : snapshot.approvals.filter((a) => a.unitName === normalizedFilter);

  const totalRevenueIdr = scopedRows.reduce((s, r) => s + r.posRevenueIdr, 0);
  const totalBomCostIdr = scopedRows.reduce((s, r) => s + r.bomCostIdr, 0);
  const grossProfitIdr = totalRevenueIdr - totalBomCostIdr;
  const grossMarginPct =
    totalRevenueIdr > 0 ? Math.round((grossProfitIdr / totalRevenueIdr) * 100) : 0;
  const totalTransactions = scopedRows.reduce((s, r) => s + r.transactions, 0);
  const avgTransactionIdr =
    totalTransactions > 0 ? Math.round(totalRevenueIdr / totalTransactions) : 0;

  const catTotals: Record<WarehouseCategory, number> = { fnb: 0, retail: 0, bengkel: 0 };
  const payTotals: Record<string, number> = {};
  for (const r of scopedRows) {
    catTotals[r.category] = (catTotals[r.category] ?? 0) + r.posRevenueIdr;
    payTotals[r.paymentMethod] = (payTotals[r.paymentMethod] ?? 0) + r.posRevenueIdr;
  }

  const byCategory = (['fnb', 'retail', 'bengkel'] as WarehouseCategory[])
    .filter((c) => catTotals[c] > 0 || normalizedFilter === 'ALL')
    .map((category) => ({
      category,
      revenueIdr: catTotals[category],
      pct: totalRevenueIdr > 0 ? Math.round((catTotals[category] / totalRevenueIdr) * 100) : 0,
    }));

  const byPayment = Object.entries(payTotals).map(([method, revenueIdr]) => ({
    method,
    revenueIdr,
    pct: totalRevenueIdr > 0 ? Math.round((revenueIdr / totalRevenueIdr) * 100) : 0,
  }));

  const approvalApproved = scopedApprovals.filter((a) => a.status === 'approved').length;
  const approvalPending = scopedApprovals.filter((a) => a.status === 'pending').length;
  const approvalRejected = scopedApprovals.filter((a) => a.status === 'rejected').length;

  const planName =
    snapshot.pricingPlans.find((p) => p.id === snapshot.license.planId)?.name ??
    snapshot.license.planId;

  const scopeLabel =
    normalizedFilter === 'ALL'
      ? `Semua Cabang & Gudang (${availableUnits.length} unit)`
      : `Cabang / Gudang: ${normalizedFilter}`;

  const tableHeaders = [
    'Tanggal',
    'Unit Usaha / Cabang',
    'Kategori',
    'Transaksi',
    'Omzet POS',
    'HPP / BOM',
    'Laba Kotor',
    'Margin',
    'Metode Bayar',
  ];

  const cellStyles: Record<string, CellColorSpec> = {};

  const tableRows: Array<Array<string | number>> = [];
  const excelRows: Array<Array<string | number>> = [];

  scopedRows.forEach((r, idx) => {
    const gross = r.posRevenueIdr - r.bomCostIdr;
    const margin = r.posRevenueIdr > 0 ? Math.round((gross / r.posRevenueIdr) * 100) : 0;
    tableRows.push([
      r.date,
      r.unitName,
      r.category.toUpperCase(),
      r.transactions,
      formatIdr(r.posRevenueIdr),
      formatIdr(r.bomCostIdr),
      formatIdr(gross),
      `${margin}%`,
      r.paymentMethod,
    ]);
    excelRows.push([
      r.date,
      r.unitName,
      r.category.toUpperCase(),
      r.transactions,
      r.posRevenueIdr,
      r.bomCostIdr,
      gross,
      `${margin}%`,
      r.paymentMethod,
    ]);
    cellStyles[`${idx}:7`] =
      margin >= 55
        ? {
            fillHex: 'DCFCE7',
            textHex: '166534',
            fillRgb: [220, 252, 231],
            textRgb: [22, 101, 52],
            bold: true,
          }
        : {
            fillHex: 'FEF3C7',
            textHex: '92400E',
            fillRgb: [254, 243, 199],
            textRgb: [146, 64, 14],
            bold: true,
          };
  });

  // Append total row
  const totalIdx = scopedRows.length;
  if (scopedRows.length > 0) {
    tableRows.push([
      'TOTAL',
      scopeLabel,
      '-',
      totalTransactions,
      formatIdr(totalRevenueIdr),
      formatIdr(totalBomCostIdr),
      formatIdr(grossProfitIdr),
      `${grossMarginPct}%`,
      `${byPayment.length} metode`,
    ]);
    excelRows.push([
      'TOTAL',
      scopeLabel,
      '-',
      totalTransactions,
      totalRevenueIdr,
      totalBomCostIdr,
      grossProfitIdr,
      `${grossMarginPct}%`,
      `${byPayment.length} metode`,
    ]);
    for (let c = 0; c < tableHeaders.length; c += 1) {
      cellStyles[`${totalIdx}:${c}`] = {
        fillHex: 'E0E7FF',
        textHex: '1E3A8A',
        fillRgb: [224, 231, 255],
        textRgb: [30, 58, 138],
        bold: true,
      };
    }
  }

  return {
    businessName: snapshot.owner.businessName,
    ownerName: snapshot.owner.name,
    ownerEmail: snapshot.owner.email,
    planName,
    branchFilter: normalizedFilter,
    scopeLabel,
    availableUnits,
    kpis: {
      totalRevenueIdr,
      totalBomCostIdr,
      grossProfitIdr,
      grossMarginPct,
      totalTransactions,
      avgTransactionIdr,
      unitCount: scopedBranches.length,
      approvalTotal: scopedApprovals.length,
      approvalApproved,
      approvalPending,
      approvalRejected,
    },
    byCategory,
    byPayment,
    branches: scopedBranches,
    approvals: scopedApprovals,
    rows: scopedRows,
    tableHeaders,
    tableRows,
    excelRows,
    cellStyles,
    pdfSubtitle: `Owner: ${snapshot.owner.name} (${snapshot.owner.email}) · ${scopeLabel} · Omzet: ${formatIdr(totalRevenueIdr)} · Laba Kotor: ${formatIdr(grossProfitIdr)} (${grossMarginPct}%) · ${totalTransactions} Trx`,
  };
}
