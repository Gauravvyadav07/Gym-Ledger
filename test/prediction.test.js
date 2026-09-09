const { renewalPrediction } = require('../lib/prediction');

test('renewal prediction stays bounded and rewards healthy behaviour', () => {
  const r = renewalPrediction({ attendanceRate: 0.9, renewalCount: 4, outstanding: 0, daysSinceVisit: 2, expired: false });
  expect(r.score).toBeGreaterThanOrEqual(75);
  expect(r.score).toBeLessThanOrEqual(99);
  expect(r.band).toBe('High likelihood');
});

test('renewal prediction identifies an at-risk member', () => {
  const r = renewalPrediction({ attendanceRate: 0.1, renewalCount: 0, outstanding: 1000, daysSinceVisit: 60, expired: true });
  expect(r.score).toBeLessThan(50);
  expect(r.band).toBe('At risk');
});

test('prediction handles missing values without NaN', () => {
  const r = renewalPrediction({});
  expect(Number.isFinite(r.score)).toBe(true);
  expect(r.score).toBeGreaterThanOrEqual(1);
  expect(r.score).toBeLessThanOrEqual(99);
});
