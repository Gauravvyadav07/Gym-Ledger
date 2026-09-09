const { renewalPrediction } = require('../lib/prediction');

test('renewal prediction stays bounded and rewards healthy payment behaviour', () => {
  const r = renewalPrediction({ payments: 5, renewalCount: 4, outstanding: 0, daysSincePayment: 2, expired: false });
  expect(r.score).toBeGreaterThanOrEqual(75);
  expect(r.score).toBeLessThanOrEqual(99);
  expect(r.band).toBe('High likelihood');
});

test('renewal prediction identifies an at-risk member', () => {
  const r = renewalPrediction({ payments: 1, renewalCount: 0, outstanding: 1000, daysSincePayment: 180, expired: true });
  expect(r.score).toBeLessThan(50);
  expect(r.band).toBe('At risk');
});

test('prediction handles missing values without NaN', () => {
  const r = renewalPrediction({});
  expect(Number.isFinite(r.score)).toBe(true);
  expect(r.score).toBeGreaterThanOrEqual(1);
  expect(r.score).toBeLessThanOrEqual(99);
});
