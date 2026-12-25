import { getEffectivePlanId, getPlanById } from './pricing';
import type { LicensePayload, PlanId, VeloModuleId } from './types';

export const DEFAULT_LICENSE_SECRET = 'velo-ecosystem-phase1-hmac-key-2026';

export function buildLicenseCanonicalMessage(
  payload: Omit<LicensePayload, 'signature'>,
): string {
  return [
    payload.licenseKey,
    payload.ownerId,
    payload.ownerEmail.toLowerCase(),
    payload.planId,
    [...payload.modules].sort().join(','),
    payload.isTrial ? '1' : '0',
    payload.issuedAt,
    payload.expiresAt,
    payload.revoked ? '1' : '0',
  ].join('|');
}

function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function computeHmacSha256Hex(message: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const key = await subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sig = await subtle.sign('HMAC', key, encoder.encode(message));
    return bytesToHex(sig);
  }
  const nodeCrypto = await import('node:crypto');
  return nodeCrypto.createHmac('sha256', secret).update(message).digest('hex');
}

export async function signLicensePayload(
  payload: Omit<LicensePayload, 'signature'>,
  secret: string = DEFAULT_LICENSE_SECRET,
): Promise<LicensePayload> {
  const message = buildLicenseCanonicalMessage(payload);
  const signature = await computeHmacSha256Hex(message, secret);
  return { ...payload, signature };
}

export async function verifyLicensePayload(
  license: LicensePayload,
  secret: string = DEFAULT_LICENSE_SECRET,
): Promise<boolean> {
  if (!license || !license.signature) return false;
  const { signature, ...rest } = license;
  const expected = await computeHmacSha256Hex(buildLicenseCanonicalMessage(rest), secret);
  if (expected.length !== signature.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i += 1) {
    mismatch |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return mismatch === 0;
}

export function hasModuleAccess(
  license: LicensePayload | null | undefined,
  moduleId: VeloModuleId,
  nowMs: number = Date.now(),
): boolean {
  if (moduleId === 'pos') {
    return true;
  }
  const effectivePlanId = getEffectivePlanId(license, nowMs);
  const plan = getPlanById(effectivePlanId);
  return plan.modules.includes(moduleId);
}

export function generateLicenseKeyString(planId: PlanId, isTrial: boolean, suffixSeed?: string): string {
  const prefix = isTrial
    ? 'VELO-TRIAL'
    : planId === 'pro_bundle'
      ? 'VELO-PRO'
      : planId === 'flow_addon'
        ? 'VELO-FLOW'
        : planId === 'hris_addon'
          ? 'VELO-HRIS'
          : 'VELO-BASIC';
  const rand = (suffixSeed ?? Math.random().toString(36).slice(2, 10)).toUpperCase().slice(0, 8);
  const tail = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${rand}-${tail}`;
}
