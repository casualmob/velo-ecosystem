import type { AuditLogEntry, AuditModuleId, OfflineSyncOp, UserRole, VeloModuleId } from './types';

export interface SyncDispatchResult {
  ok: boolean;
  duplicate?: boolean;
  error?: string;
}

export class FifoOfflineSyncQueue {
  private queue: OfflineSyncOp[] = [];
  private sequenceCounter = 0;
  private isFlushing = false;

  constructor(initialOps: OfflineSyncOp[] = []) {
    this.queue = [...initialOps].sort((a, b) => a.sequence - b.sequence);
    this.sequenceCounter = this.queue.reduce((max, item) => Math.max(max, item.sequence), 0);
  }

  enqueue(
    module: VeloModuleId | 'hub',
    action: string,
    payload: Record<string, unknown>,
    opId?: string,
  ): OfflineSyncOp {
    this.sequenceCounter += 1;
    const generatedId =
      opId ??
      (typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `op-${Date.now()}-${this.sequenceCounter}`);

    const entry: OfflineSyncOp = {
      opId: generatedId,
      sequence: this.sequenceCounter,
      module,
      action,
      payload,
      attempts: 0,
      createdAt: new Date().toISOString(),
      status: 'queued',
    };
    this.queue.push(entry);
    return entry;
  }

  getAll(): OfflineSyncOp[] {
    return [...this.queue];
  }

  getPendingCount(): number {
    return this.queue.filter((op) => op.status !== 'synced').length;
  }

  clearSynced(): void {
    this.queue = this.queue.filter((op) => op.status !== 'synced');
  }

  async flush(
    dispatcher: (op: OfflineSyncOp) => Promise<SyncDispatchResult>,
  ): Promise<{ processed: number; duplicates: number; remaining: number }> {
    if (this.isFlushing) {
      return { processed: 0, duplicates: 0, remaining: this.getPendingCount() };
    }
    this.isFlushing = true;
    let processed = 0;
    let duplicates = 0;

    try {
      const ordered = this.queue
        .filter((item) => item.status !== 'synced')
        .sort((a, b) => a.sequence - b.sequence);

      for (const op of ordered) {
        op.attempts += 1;
        try {
          const result = await dispatcher(op);
          if (result.ok) {
            op.status = 'synced';
            processed += 1;
            if (result.duplicate) {
              duplicates += 1;
            }
          } else {
            op.status = 'failed';
            break;
          }
        } catch {
          op.status = 'failed';
          break;
        }
      }
    } finally {
      this.isFlushing = false;
    }

    return {
      processed,
      duplicates,
      remaining: this.getPendingCount(),
    };
  }
}

export function createAuditLogEntry(params: {
  id?: string;
  module: VeloModuleId | 'hub';
  actor: string;
  role: UserRole;
  action: string;
  target: string;
  unitName: string;
  timestamp?: string;
}): AuditLogEntry | null {
  if (params.module === 'ess') {
    return null;
  }

  return {
    id: params.id ?? `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    module: params.module as AuditModuleId,
    actor: params.actor,
    role: params.role,
    action: params.action,
    target: params.target,
    unitName: params.unitName,
    timestamp: params.timestamp ?? new Date().toISOString(),
  };
}

export function filterAuditLogs(
  logs: Array<Omit<AuditLogEntry, 'module'> & { module: VeloModuleId | 'hub' }>,
): AuditLogEntry[] {
  return logs.filter((entry): entry is AuditLogEntry => entry.module !== 'ess');
}
