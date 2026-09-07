const { encryptJson, decryptJson, encryptString, decryptString } = require('../lib/crypto');

describe('encryptJson / decryptJson (backup encryption)', () => {
  test('decrypting the output of encryptJson returns the original object', () => {
    const original = { members: [{ full_name: 'Test Member', member_id: 'GYM-0001' }], payments: [] };
    const encrypted = encryptJson(original);
    expect(decryptJson(encrypted)).toEqual(original);
  });

  test('the encrypted output does not contain any readable plaintext fields', () => {
    const original = { secret_field: 'ThisShouldNeverAppearInPlaintext' };
    const encrypted = encryptJson(original);
    expect(encrypted).not.toContain('ThisShouldNeverAppearInPlaintext');
  });

  test('encrypting the same data twice produces different ciphertext (random IV per call)', () => {
    const data = { a: 1 };
    expect(encryptJson(data)).not.toBe(encryptJson(data));
  });

  test('tampering with the encrypted string is detected and rejected, not silently decrypted wrong', () => {
    const encrypted = encryptJson({ a: 1 });
    const tampered = encrypted.slice(0, -4) + 'abcd'; // corrupt the last few base64 chars
    expect(() => decryptJson(tampered)).toThrow();
  });
});

describe('encryptString / decryptString (Google Drive refresh token storage)', () => {
  test('decrypting the output of encryptString returns the original string', () => {
    const fakeRefreshToken = '1//fake-google-refresh-token-value';
    const encrypted = encryptString(fakeRefreshToken);
    expect(decryptString(encrypted)).toBe(fakeRefreshToken);
  });
});
