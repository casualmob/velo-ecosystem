import type { OfflineSyncOp, ModuleOpsState } from '../packages/shared/src/types.ts';

export interface FirebaseBridgeStatus {
  configured: boolean;
  projectId: string | null;
  mode: 'firestore_rest' | 'local_db_only';
}

export function getFirebaseBridgeStatus(): FirebaseBridgeStatus {
  const projectId = (process.env.FIREBASE_PROJECT_ID ?? '').trim();
  const apiKey = (process.env.FIREBASE_API_KEY ?? '').trim();
  if (!projectId || !apiKey) {
    return { configured: false, projectId: null, mode: 'local_db_only' };
  }
  return { configured: true, projectId, mode: 'firestore_rest' };
}

/**
 * Mirrors an idempotent op and latest moduleOps snapshot to Firebase Firestore
 * via Firestore REST API when FIREBASE_PROJECT_ID and FIREBASE_API_KEY are set.
 */
export async function syncOpToFirestore(
  op: OfflineSyncOp,
  moduleOps: ModuleOpsState,
): Promise<{ synced: boolean; reason?: string }> {
  const status = getFirebaseBridgeStatus();
  if (!status.configured || !status.projectId) {
    return { synced: false, reason: 'Firebase env not configured (running on local .velo-data/db_v2.json)' };
  }

  const apiKey = process.env.FIREBASE_API_KEY!.trim();
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    status.projectId,
  )}/databases/(default)/documents`;

  try {
    const opDocUrl = `${baseUrl}/processed_ops/${encodeURIComponent(op.opId)}?key=${encodeURIComponent(apiKey)}`;
    const opRes = await fetch(opDocUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          opId: { stringValue: op.opId },
          module: { stringValue: op.module },
          action: { stringValue: op.action },
          processedAt: { stringValue: new Date().toISOString() },
        },
      }),
    });

    const stateDocUrl = `${baseUrl}/velo_state/module_ops?key=${encodeURIComponent(apiKey)}`;
    await fetch(stateDocUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          updatedAt: { stringValue: new Date().toISOString() },
          snapshotJson: { stringValue: JSON.stringify(moduleOps) },
        },
      }),
    });

    return { synced: opRes.ok };
  } catch (err) {
    return { synced: false, reason: err instanceof Error ? err.message : 'Firestore sync error' };
  }
}
