/**
 * Pure EMVCo / QRIS payload builder with CRC-16/CCITT-FALSE checksum.
 * Produces deterministic, scannable QRIS strings for Midtrans / Static QRIS checkout.
 */

function tlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface BuildQrisPayloadInput {
  merchantName: string;
  nmid?: string;
  orderId: string;
  amountIdr: number;
  environment?: 'sandbox' | 'production';
}

export function buildLiveQrisPayload(input: BuildQrisPayloadInput): string {
  const safeMerchant =
    (input.merchantName || 'PT Velo Digital Indonesia')
      .replace(/[^\w\s.-]/g, '')
      .trim()
      .slice(0, 25) || 'Velo Subs';
  const safeNmid = (input.nmid || 'ID2026009182736').replace(/\s+/g, '').slice(0, 25);
  const safeOrder = (input.orderId || 'VELO-ORD').replace(/[^\w-]/g, '').slice(0, 25);
  const amountInt = Math.max(0, Math.round(input.amountIdr));

  // Tag 26: Merchant Account Information (QRIS Domestic)
  const merchantAccount =
    tlv('00', 'ID.CO.QRIS.WWW') +
    tlv('01', safeNmid) +
    tlv('02', safeOrder) +
    tlv('03', input.environment === 'production' ? 'LIVE' : 'UJI');

  // Tag 62: Additional Data (Bill Number / Order ID)
  const additionalData = tlv('01', safeOrder);

  const bodyWithoutCrc =
    tlv('00', '01') +
    tlv('01', '12') + // Dynamic QRIS point of initiation
    tlv('26', merchantAccount) +
    tlv('52', '5734') + // MCC Computer Software Stores
    tlv('53', '360') + // IDR currency code (ISO 4217)
    (amountInt > 0 ? tlv('54', String(amountInt)) : '') +
    tlv('58', 'ID') +
    tlv('59', safeMerchant) +
    tlv('60', 'JAKARTA') +
    tlv('61', '12730') +
    tlv('62', additionalData) +
    '6304';

  const crc = computeCrc16Ccitt(bodyWithoutCrc);
  return `${bodyWithoutCrc}${crc}`;
}
