const { isValidMobile, normalizeMobile, paymentStatusFor, isValidEmail } = require('../lib/validators');

describe('isValidMobile', () => {
  test('accepts a valid 10-digit Indian mobile number', () => {
    expect(isValidMobile('9876543210')).toBe(true);
  });
  test('accepts a number with a +91 country code prefix', () => {
    expect(isValidMobile('+919876543210')).toBe(true);
  });
  test('accepts a number with spaces or dashes', () => {
    expect(isValidMobile('98765-43210')).toBe(true);
  });
  test('rejects a number starting with 0-5 (invalid Indian mobile prefix)', () => {
    expect(isValidMobile('5876543210')).toBe(false);
  });
  test('rejects a number that is too short', () => {
    expect(isValidMobile('98765')).toBe(false);
  });
  test('rejects empty or missing input', () => {
    expect(isValidMobile('')).toBe(false);
    expect(isValidMobile(undefined)).toBe(false);
    expect(isValidMobile(null)).toBe(false);
  });
});

describe('normalizeMobile', () => {
  test('strips a +91 country code down to 10 digits', () => {
    expect(normalizeMobile('+91 98765 43210')).toBe('9876543210');
  });
  test('strips non-digit characters', () => {
    expect(normalizeMobile('(987) 654-3210')).toBe('9876543210');
  });
  test('returns empty string for missing input', () => {
    expect(normalizeMobile(undefined)).toBe('');
  });
});

describe('paymentStatusFor', () => {
  test('returns "Pending" when nothing has been paid', () => {
    expect(paymentStatusFor(1000, 0)).toBe('Pending');
  });
  test('returns "Partially Paid" when paid is less than fee', () => {
    expect(paymentStatusFor(1000, 400)).toBe('Partially Paid');
  });
  test('returns "Paid" when the full fee is paid', () => {
    expect(paymentStatusFor(1000, 1000)).toBe('Paid');
  });
  test('returns "Paid" if overpaid (should not happen, but should not crash)', () => {
    expect(paymentStatusFor(1000, 1200)).toBe('Paid');
  });
  test('treats missing/non-numeric fee or amount as zero', () => {
    expect(paymentStatusFor(undefined, undefined)).toBe('Pending');
    expect(paymentStatusFor('abc', 'xyz')).toBe('Pending');
  });
});

describe('isValidEmail', () => {
  test('accepts a normal email address', () => {
    expect(isValidEmail('member@example.com')).toBe(true);
  });
  test('treats empty/missing email as valid, since the field is optional', () => {
    expect(isValidEmail('')).toBe(true);
    expect(isValidEmail(undefined)).toBe(true);
    expect(isValidEmail(null)).toBe(true);
  });
  test('rejects an email with no @ symbol', () => {
    expect(isValidEmail('not-an-email')).toBe(false);
  });
  test('rejects an email with no domain', () => {
    expect(isValidEmail('member@')).toBe(false);
  });
  test('rejects an email containing spaces', () => {
    expect(isValidEmail('member @example.com')).toBe(false);
  });
});
