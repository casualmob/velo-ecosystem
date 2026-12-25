import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLiveQrisPayload, computeCrc16Ccitt } from './qrisPayload';

test('buildLiveQrisPayload encodes dynamic EMVCo tags, IDR currency, amount, order ID, and valid CRC16', () => {
  const payload = buildLiveQrisPayload({
    merchantName: 'PT Velo Digital Indonesia',
    nmid: 'ID2026009182736',
    orderId: 'VELO-ORD-20261225-3162',
    amountIdr: 75000,
    environment: 'sandbox',
  });

  assert.ok(payload.startsWith('000201010212'));
  assert.ok(payload.includes('5303360')); // IDR 360
  assert.ok(payload.includes('540575000')); // Amount 75000
  assert.ok(payload.includes('5802ID'));
  assert.ok(payload.includes('VELO-ORD-20261225-3162'));
  assert.ok(payload.includes('ID2026009182736'));

  const withoutCrc = payload.slice(0, -4);
  const actualCrc = payload.slice(-4);
  assert.equal(actualCrc, computeCrc16Ccitt(withoutCrc));
});
