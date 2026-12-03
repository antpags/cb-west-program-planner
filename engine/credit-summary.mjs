const roundCredit = value => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

/**
 * Convert the graduation validator's credit result into the transparent totals
 * shown in the dashboard and PDF. Category allocations are deliberately not
 * used here because category bars cap credits at each graduation minimum.
 */
export function buildCreditSummary(graduation) {
  const credits = graduation?.credits || {};
  const successPlan = graduation?.conditions?.successPlan || {};
  const scheduledCourseCredits = roundCredit(credits.courseCreditsCounted);
  const sp9Credits = roundCredit(successPlan.components?.SP9?.creditsCounted);
  const sp11Credits = roundCredit(successPlan.components?.SP11?.creditsCounted);
  const successPlanCredits = roundCredit(sp9Credits + sp11Credits);
  const projectedCredits = roundCredit(scheduledCourseCredits + successPlanCredits);
  const minimumCredits = roundCredit(credits.totalRequired);
  const difference = roundCredit(projectedCredits - minimumCredits);
  const additionalCredits = roundCredit(Math.max(0, difference));
  const remainingCredits = roundCredit(Math.max(0, -difference));
  const status = remainingCredits > 0 ? 'under' : additionalCredits > 0 ? 'over' : 'exact';

  return {
    scheduledCourseCredits,
    sp9Credits,
    sp11Credits,
    successPlanCredits,
    projectedCredits,
    minimumCredits,
    additionalCredits,
    remainingCredits,
    status,
  };
}
