const { validatePasswordStrength, hashPassword, verifyPassword } = require('../lib/auth');

describe('validatePasswordStrength', () => {
  test('accepts a password meeting all 4 requirements at 10+ characters', () => {
    expect(validatePasswordStrength('MyGym#2026')).toBe(true);
  });
  test('rejects a password under 10 characters', () => {
    expect(validatePasswordStrength('Sh0rt!Aa')).toBe(false); // 8 chars
  });
  test('rejects a password missing an uppercase letter', () => {
    expect(validatePasswordStrength('mygym#2026')).toBe(false);
  });
  test('rejects a password missing a lowercase letter', () => {
    expect(validatePasswordStrength('MYGYM#2026')).toBe(false);
  });
  test('rejects a password missing a number', () => {
    expect(validatePasswordStrength('MyGymRocks#')).toBe(false);
  });
  test('rejects a password missing a symbol', () => {
    expect(validatePasswordStrength('MyGym2026Rocks')).toBe(false);
  });
  test('rejects non-string input without throwing', () => {
    expect(validatePasswordStrength(undefined)).toBe(false);
    expect(validatePasswordStrength(12345678901)).toBe(false);
  });
});

describe('hashPassword / verifyPassword (real bcrypt round trip)', () => {
  test('a hashed password verifies correctly against the original', async () => {
    const hash = await hashPassword('MyGym#2026');
    await expect(verifyPassword('MyGym#2026', hash)).resolves.toBe(true);
  });
  test('a hashed password does not verify against the wrong password', async () => {
    const hash = await hashPassword('MyGym#2026');
    await expect(verifyPassword('WrongPassword#1', hash)).resolves.toBe(false);
  });
  test('the stored hash never contains the plaintext password', async () => {
    const hash = await hashPassword('MyGym#2026');
    expect(hash).not.toContain('MyGym#2026');
  });
  test('hashing the same password twice produces different hashes (salted)', async () => {
    const hash1 = await hashPassword('MyGym#2026');
    const hash2 = await hashPassword('MyGym#2026');
    expect(hash1).not.toBe(hash2);
  });
});
