import type { OfflineSyncOp, ModuleOpsState, UserAccountRecord } from '../packages/shared/src/types.ts';

export function normalizeFirebasePassword(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (trimmed.length >= 6) return trimmed;
  return `${trimmed || '1234'}#velo`;
}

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

/**
 * Registers/updates a Velo Hub employee account into Firebase Auth (Email/Password)
 * and Firestore `hub_accounts/{id}` so Velo POS / Flow / HRIS / ESS can log in directly.
 */
export async function syncHubAccountToFirebase(
  account: UserAccountRecord,
): Promise<{ synced: boolean; uid?: string; reason?: string }> {
  const status = getFirebaseBridgeStatus();
  if (!status.configured || !status.projectId) {
    return { synced: false, reason: 'Firebase env not configured' };
  }

  const apiKey = process.env.FIREBASE_API_KEY!.trim();
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    status.projectId,
  )}/databases/(default)/documents`;

  try {
    let uid = account.id;
    let idToken: string | undefined;
    const password = normalizeFirebasePassword(account.pinCode || '1234');

    const signUpRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: account.email,
          password,
          returnSecureToken: true,
        }),
      },
    );
    const signUpData = (await signUpRes.json().catch(() => ({}))) as {
      idToken?: string;
      localId?: string;
      error?: { message?: string };
    };
    if (signUpRes.ok && signUpData.localId) {
      uid = signUpData.localId;
      idToken = signUpData.idToken;
    }

    const docUrl = `${baseUrl}/hub_accounts/${encodeURIComponent(account.id)}?key=${encodeURIComponent(apiKey)}`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;

    const docRes = await fetch(docUrl, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        fields: {
          id: { stringValue: account.id },
          firebaseUid: { stringValue: uid },
          username: { stringValue: account.username },
          email: { stringValue: account.email.toLowerCase() },
          fullName: { stringValue: account.fullName },
          role: { stringValue: account.role },
          appModule: { stringValue: account.appModule },
          assignedUnitId: { stringValue: account.assignedUnitId },
          assignedUnitName: { stringValue: account.assignedUnitName },
          active: { booleanValue: account.active },
          updatedAt: { stringValue: new Date().toISOString() },
        },
      }),
    });

    if (!docRes.ok) {
      const errTxt = await docRes.text().catch(() => '');
      console.warn('[FirebaseBridge] Firestore hub_accounts write failed:', docRes.status, errTxt);
    } else {
      console.log(`[FirebaseBridge] Synced Hub account ${account.username} (${account.email}) -> Firebase Auth + Firestore`);
    }

    return {
      synced: docRes.ok,
      uid,
      reason: signUpData.error?.message,
    };
  } catch (err) {
    return {
      synced: false,
      reason: err instanceof Error ? err.message : 'Firebase account sync error',
    };
  }
}
