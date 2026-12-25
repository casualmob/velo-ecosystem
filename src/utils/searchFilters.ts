import { getPlanById } from '../../packages/shared/src/pricing';
import type {
  AnalyticsReportRow,
  ApprovalBatchItem,
  AuditLogEntry,
  BranchUnitRecord,
  EmailLogRecord,
  LicensePayload,
  MidtransOrderRecord,
  PricingPlan,
  UserAccountRecord,
} from '../../packages/shared/src/types';

export function matchesSearchQuery(
  query: string,
  fields: Array<string | number | null | undefined>,
): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = fields
    .filter((f) => f !== null && f !== undefined)
    .map((f) => String(f).toLowerCase())
    .join(' ');
  return tokens.every((tok) => haystack.includes(tok));
}

export function filterHubApprovals(
  approvals: ApprovalBatchItem[],
  statusFilter: 'all' | 'pending' | 'approved' | 'rejected',
  query: string,
): ApprovalBatchItem[] {
  return approvals.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    const statusLabel =
      item.status === 'approved'
        ? 'disetujui approved'
        : item.status === 'rejected'
          ? 'ditolak rejected'
          : 'menunggu review pending';
    return matchesSearchQuery(query, [
      item.title,
      item.unitName,
      item.submittedBy,
      item.module,
      item.category,
      item.notes,
      statusLabel,
    ]);
  });
}

export function filterHubBranches(
  branches: BranchUnitRecord[],
  query: string,
): BranchUnitRecord[] {
  return branches.filter((b) =>
    matchesSearchQuery(query, [
      b.name,
      b.category,
      b.type === 'warehouse' ? 'gudang warehouse' : 'cabang branch',
      b.address,
    ]),
  );
}

export function filterHubAccounts(
  accounts: UserAccountRecord[],
  query: string,
): UserAccountRecord[] {
  return accounts.filter((a) =>
    matchesSearchQuery(query, [
      a.fullName,
      a.username,
      a.email,
      a.role,
      a.appModule,
      a.assignedUnitName,
      a.active ? 'aktif active' : 'nonaktif inactive',
    ]),
  );
}

export function filterHubAuditLogs(
  logs: AuditLogEntry[],
  query: string,
): AuditLogEntry[] {
  return logs.filter((l) =>
    matchesSearchQuery(query, [
      l.action,
      l.actor,
      l.role,
      l.unitName,
      l.target,
      l.module,
    ]),
  );
}

export function filterHubReportRows(
  rows: AnalyticsReportRow[],
  query: string,
): AnalyticsReportRow[] {
  return rows.filter((r) =>
    matchesSearchQuery(query, [
      r.date,
      r.unitName,
      r.category,
      r.paymentMethod,
      r.transactions,
      r.posRevenueIdr,
    ]),
  );
}

export function filterPricingPlans(
  plans: PricingPlan[],
  query: string,
): PricingPlan[] {
  return plans.filter((p) =>
    matchesSearchQuery(query, [
      p.id,
      p.name,
      p.tagline,
      p.policy,
      p.modules.join(' '),
      p.features.join(' '),
    ]),
  );
}

export function filterSubsLicenses(
  licenses: LicensePayload[],
  plans: PricingPlan[],
  query: string,
): LicensePayload[] {
  return licenses.filter((l) => {
    const plan = getPlanById(l.planId, plans);
    const statusLabel = l.revoked ? 'revoked' : l.isTrial ? 'trial 14h' : 'aktif';
    const userSegment = l.isNewUser ? 'pengguna baru' : 'pengguna lama';
    return matchesSearchQuery(query, [
      l.licenseKey,
      l.ownerEmail,
      l.ownerName,
      l.businessName,
      l.planId,
      plan.name,
      statusLabel,
      userSegment,
    ]);
  });
}

export function filterSubsOrders(
  orders: MidtransOrderRecord[],
  plans: PricingPlan[],
  query: string,
): MidtransOrderRecord[] {
  return orders.filter((o) => {
    const plan = getPlanById(o.planId, plans);
    return matchesSearchQuery(query, [
      o.orderId,
      o.ownerName,
      o.ownerEmail,
      o.planId,
      plan.name,
      o.billingCycle,
      o.status,
    ]);
  });
}

export function filterSubsEmails(
  emails: EmailLogRecord[],
  query: string,
): EmailLogRecord[] {
  return emails.filter((e) =>
    matchesSearchQuery(query, [
      e.subject,
      e.recipient,
      e.licenseKey,
      e.template,
      e.status,
    ]),
  );
}

export function filterSubsMonthlySeries<
  T extends { month: string; trials: number; paid: number; revenueMillions: number },
>(series: T[], query: string): T[] {
  return series.filter((m) => matchesSearchQuery(query, [m.month, '2026', m.trials, m.paid]));
}
