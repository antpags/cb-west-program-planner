import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCreditSummary } from '../engine/credit-summary.mjs';

function graduation(courseCredits, sp9 = 0, sp11 = 0, minimum = 27.25) {
  return {
    credits: { courseCreditsCounted: courseCredits, totalRequired: minimum },
    conditions: {
      successPlan: {
        components: {
          SP9: { creditsCounted: sp9 },
          SP11: { creditsCounted: sp11 },
        },
      },
    },
  };
}

test('under-minimum credit arithmetic', () => {
  assert.deepEqual(buildCreditSummary(graduation(26.5, 0.25, 0.25)), {
    scheduledCourseCredits: 26.5,
    sp9Credits: 0.25,
    sp11Credits: 0.25,
    successPlanCredits: 0.5,
    projectedCredits: 27,
    minimumCredits: 27.25,
    additionalCredits: 0,
    remainingCredits: 0.25,
    status: 'under',
  });
});

test('exactly-at-minimum credit arithmetic', () => {
  const summary = buildCreditSummary(graduation(26.75, 0.25, 0.25));
  assert.equal(summary.projectedCredits, 27.25);
  assert.equal(summary.additionalCredits, 0);
  assert.equal(summary.remainingCredits, 0);
  assert.equal(summary.status, 'exact');
});

test('provided over-minimum example is transparent', () => {
  const summary = buildCreditSummary(graduation(27, 0.25, 0.25));
  assert.equal(summary.scheduledCourseCredits, 27);
  assert.equal(summary.sp9Credits, 0.25);
  assert.equal(summary.sp11Credits, 0.25);
  assert.equal(summary.projectedCredits, 27.5);
  assert.equal(summary.minimumCredits, 27.25);
  assert.equal(summary.additionalCredits, 0.25);
  assert.equal(summary.remainingCredits, 0);
  assert.equal(summary.status, 'over');
});

test('checkbox-equivalent component changes recalculate independently', () => {
  const none = buildCreditSummary(graduation(27, 0, 0));
  const sp9Only = buildCreditSummary(graduation(27, 0.25, 0));
  const both = buildCreditSummary(graduation(27, 0.25, 0.25));
  assert.equal(none.projectedCredits, 27);
  assert.equal(sp9Only.projectedCredits, 27.25);
  assert.equal(both.projectedCredits, 27.5);
});
