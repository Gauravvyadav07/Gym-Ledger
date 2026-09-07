// Bypasses the auth wrapper so we can unit-test the handler's own validation logic
// directly, without needing a real session cookie. Auth itself is covered separately
// in auth.test.js (password hashing) — this file is about what happens *after*
// authentication succeeds.
jest.mock('../lib/auth', () => ({
  withAuth: (handler) => handler,
}));

const handler = require('../api/members/index.js');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('POST /api/members validation (real handler logic, auth bypassed)', () => {
  test('rejects a registration with no full name', async () => {
    const req = { method: 'POST', body: { mobile: '9876543210' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Full name is required.' });
  });

  test('rejects a registration with an invalid mobile number', async () => {
    const req = { method: 'POST', body: { full_name: 'Test User', mobile: '12345' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Enter a valid 10-digit Indian mobile number.' });
  });

  test('rejects a membership end date that is before the start date', async () => {
    const req = {
      method: 'POST',
      body: {
        full_name: 'Test User',
        mobile: '9876543210',
        membership_start_date: '2026-06-01',
        membership_end_date: '2026-05-01',
      },
    };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'End date cannot be before start date.' });
  });

  test('rejects an unsupported HTTP method', async () => {
    const req = { method: 'DELETE', body: {} };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(405);
  });
});
