import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatOtpChannelLabel,
  maskOtpDestination,
  normalizePhoneDigits,
  resolveRegisteredOtpDestination,
  validateCaptchaInput,
  validatePasswordConfirmation,
  validateRegistrationStep,
} from './authChallenges';

test('maskOtpDestination masks emails in n*******78@gmail.com format and phone numbers cleanly', () => {
  assert.equal(maskOtpDestination('email', 'nugroho78@gmail.com'), 'n******78@gmail.com');
  assert.equal(maskOtpDestination('email', 'budi@kopinusantara.id'), 'b***i@kopinusantara.id');
  assert.equal(maskOtpDestination('whatsapp', '081234567890'), '0812••••890');
  assert.equal(maskOtpDestination('sms', '+6281234567890'), '+628••••890');
  assert.equal(formatOtpChannelLabel('whatsapp'), 'WhatsApp');
  assert.equal(formatOtpChannelLabel('sms'), 'SMS');
  assert.equal(formatOtpChannelLabel('email'), 'Email');
});

test('validatePasswordConfirmation enforces minimum length and exact match', () => {
  assert.equal(validatePasswordConfirmation('12345', '12345').ok, false);
  assert.equal(validatePasswordConfirmation('Rahasia1', 'Rahasia2').ok, false);
  assert.equal(validatePasswordConfirmation('Rahasia1', 'Rahasia1').ok, true);
});

test('validateRegistrationStep validates Step 1 and Step 2 fields accurately', () => {
  assert.equal(
    validateRegistrationStep(1, { name: 'A', phone: '08123456789', password: 'secret1' }).ok,
    false,
  );
  assert.equal(
    validateRegistrationStep(1, { name: 'Andi', phone: '123', password: 'secret1' }).ok,
    false,
  );
  assert.equal(
    validateRegistrationStep(1, { name: 'Andi', phone: '08123456789', password: '123' }).ok,
    false,
  );
  assert.equal(
    validateRegistrationStep(1, { name: 'Andi', phone: '08123456789', password: 'secret12' }).ok,
    true,
  );
  assert.equal(
    validateRegistrationStep(2, { businessName: '', businessAddress: 'Jakarta' }).ok,
    false,
  );
  assert.equal(
    validateRegistrationStep(2, {
      businessName: 'Kopi Maju',
      businessCategory: 'fnb',
      businessAddress: 'Jl. Kemang No. 1',
    }).ok,
    true,
  );
});

test('validateCaptchaInput requires checkbox and case-insensitive exact match', () => {
  assert.equal(validateCaptchaInput('A7K9M', 'a7k9m', false), false);
  assert.equal(validateCaptchaInput('A7K9M', 'wrong', true), false);
  assert.equal(validateCaptchaInput('A7K9M', 'a7k9m', true), true);
});

test('resolveRegisteredOtpDestination enforces registered WhatsApp/SMS phone strictly', () => {
  assert.equal(normalizePhoneDigits('+62 812-8000-1001'), '081280001001');

  const okWa = resolveRegisteredOtpDestination({
    channel: 'whatsapp',
    registeredEmail: 'budi@kopinusantara.id',
    registeredPhone: '081280001001',
  });
  assert.deepEqual(okWa, { ok: true, destination: '081280001001' });

  const missingPhone = resolveRegisteredOtpDestination({
    channel: 'sms',
    registeredEmail: 'baru@gmail.com',
    registeredPhone: '',
  });
  assert.equal(missingPhone.ok, false);

  const mismatchedPhone = resolveRegisteredOtpDestination({
    channel: 'whatsapp',
    registeredEmail: 'budi@kopinusantara.id',
    registeredPhone: '081280001001',
    requestedDestination: '089999999999',
  });
  assert.equal(mismatchedPhone.ok, false);

  const normalizedMatch = resolveRegisteredOtpDestination({
    channel: 'whatsapp',
    registeredEmail: 'budi@kopinusantara.id',
    registeredPhone: '081280001001',
    requestedDestination: '+6281280001001',
  });
  assert.deepEqual(normalizedMatch, { ok: true, destination: '081280001001' });
});
