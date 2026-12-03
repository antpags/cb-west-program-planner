import { classifyCatalogCourse, isOffGridCourse } from './catalog-mapper.mjs';

const EPS = 1e-9;
const COUNTABLE_PROJECTED = new Set(['planned', 'scheduled', 'enrolled', 'in_progress', 'confirmed', 'completed', 'earned']);
const COUNTABLE_EARNED = new Set(['completed', 'earned']);
const BLOCKED_STATUSES = new Set(['failed', 'withdrawn', 'dropped', 'cancelled', 'requested']);
const CORE_BUCKETS = [
  'English', 'Mathematics', 'Environmental Science', 'Life Science',
  'Physical Science', 'Social Studies', 'Navigate 9', 'Personal Finance'
];

function roundCredit(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function normalizeStatus(value) {
  return String(value ?? 'planned').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function issue(severity, code, message, details = undefined) {
  return details === undefined ? { severity, code, message } : { severity, code, message, details };
}

function statusCounts(status, mode, passed) {
  if (passed === false || BLOCKED_STATUSES.has(status)) return false;
  return mode === 'earned' ? COUNTABLE_EARNED.has(status) : COUNTABLE_PROJECTED.has(status);
}

function componentCounts(status, mode) {
  if (mode === 'earned') return status === 'completed' || status === 'earned';
  return ['planned', 'on_track', 'in_progress', 'completed', 'earned'].includes(status);
}

function normalizeCourseNumber(entry) {
  return String(entry.courseNumber ?? entry.course_number ?? entry.code ?? '').trim();
}

function normalizeGrade(entry) {
  return Number(entry.gradeLevel ?? entry.grade_level ?? entry.grade);
}

function makeAnnualLedger() {
  return {
    English: { 9: 0, 10: 0, 11: 0, 12: 0 },
    'Social Studies': { 9: 0, 10: 0, 11: 0, 12: 0 }
  };
}

function allocateUpTo(available, minimum) {
  const used = Math.min(available, minimum);
  return { used: roundCredit(used), overflow: roundCredit(Math.max(0, available - used)) };
}

export class GraduationRequirementsValidator {
  constructor({ catalog, requirements }) {
    if (!Array.isArray(catalog?.courses)) throw new TypeError('catalog.courses must be an array');
    if (!requirements?.tracks?.standard || !requirements?.tracks?.mbit) {
      throw new TypeError('requirements must define standard and mbit tracks');
    }
    this.catalog = catalog;
    this.requirements = requirements;
    this.courseByNumber = new Map(catalog.courses.map(course => [String(course.course_number), course]));
  }

  validate(plan, options = {}) {
    const mode = options.mode ?? plan.evaluationMode ?? 'projected';
    if (!['projected', 'earned'].includes(mode)) throw new RangeError('mode must be projected or earned');
    const track = String(plan.diplomaTrack ?? 'standard').toLowerCase();
    if (!this.requirements.tracks[track]) throw new RangeError(`Unknown diplomaTrack: ${track}`);
    const trackRule = this.requirements.tracks[track];
    const issues = [];
    const entries = Array.isArray(plan.courses) ? plan.courses : [];
    const annual = makeAnnualLedger();
    const raw = Object.fromEntries([...CORE_BUCKETS, 'CS math eligible', 'HPE 1', 'HPE 2', 'HPE elective', 'Electives'].map(k => [k, 0]));
    const allocation = [];
    const seenNonrepeatable = new Set();
    let countedCourseCredits = 0;

    for (const [index, entry] of entries.entries()) {
      const courseNumber = normalizeCourseNumber(entry);
      const grade = normalizeGrade(entry);
      const status = normalizeStatus(entry.status);
      const catalogCourse = this.courseByNumber.get(courseNumber);

      if (!catalogCourse) {
        if (entry.external === true) {
          countedCourseCredits = roundCredit(countedCourseCredits + this.#processExternal(entry, index, mode, raw, annual, allocation, issues));
          continue;
        }
        issues.push(issue('error', 'UNKNOWN_COURSE', `Course ${courseNumber || `(entry ${index})`} is not in the curriculum catalog and is not an approved external-credit record.`, { index, courseNumber }));
        continue;
      }

      const eligibleGrades = String(catalogCourse.eligible_grades).split(',').map(Number).filter(Number.isFinite);
      if (!eligibleGrades.includes(grade)) {
        issues.push(issue('error', 'GRADE_NOT_ELIGIBLE', `${courseNumber} ${catalogCourse.course_name} is not catalog-eligible for Grade ${grade}.`, { index, grade, eligibleGrades }));
      }

      let countable = statusCounts(status, mode, entry.passed);
      const offGrid = isOffGridCourse(catalogCourse);
      if (countable && offGrid && mode === 'projected' && !['completed', 'earned'].includes(status) && entry.confirmed !== true) {
        countable = false;
        issues.push(issue('review', 'OFF_GRID_CONFIRMATION_REQUIRED', `${courseNumber} ${catalogCourse.course_name} is off-grid and will not count from a planned status until participation is confirmed.`, { index, courseNumber }));
      }
      if (!countable) {
        allocation.push({ index, courseNumber, courseName: catalogCourse.course_name, grade, status, countedCredits: 0, bucket: null, reason: 'Not countable in this evaluation mode' });
        continue;
      }

      const duplicateKey = `${courseNumber}`;
      const isRepeatable = String(catalogCourse.repeatable).toLowerCase() === 'yes';
      if (seenNonrepeatable.has(duplicateKey) && !isRepeatable && entry.duplicateCreditApproved !== true) {
        issues.push(issue('warning', 'DUPLICATE_NONREPEATABLE_NOT_COUNTED', `${courseNumber} ${catalogCourse.course_name} appears more than once; the later instance was not counted.`, { index, courseNumber }));
        continue;
      }
      if (!isRepeatable) seenNonrepeatable.add(duplicateKey);

      let credits = entry.creditsAwarded ?? entry.credits ?? catalogCourse.credits;
      credits = Number(credits);
      if (!Number.isFinite(credits) || credits < 0) {
        issues.push(issue('error', 'INVALID_CREDITS', `Invalid credit value for ${courseNumber}.`, { index, credits }));
        continue;
      }
      if (credits > Number(catalogCourse.credits) + EPS && entry.creditOverrideApproved !== true) {
        issues.push(issue('review', 'CREDIT_OVERRIDE_REQUIRED', `${courseNumber} claims ${credits} credits but the catalog value is ${catalogCourse.credits}; catalog credit was used.`, { index, requestedCredits: credits, catalogCredits: catalogCourse.credits }));
        credits = Number(catalogCourse.credits);
      }
      credits = roundCredit(credits);

      let mapped = classifyCatalogCourse(catalogCourse, grade);
      if (entry.approvedCategoryOverride) {
        mapped = this.#approvedOverride(mapped, entry.approvedCategoryOverride, grade, issues, index, courseNumber);
      }
      if (mapped.reviewRequired) {
        issues.push(issue('review', 'UNMAPPED_GRADUATION_CATEGORY', mapped.note, { index, courseNumber, sourceCategory: mapped.sourceCategory }));
        continue;
      }
      if (mapped.note) issues.push(issue('warning', 'CATEGORY_PLACEMENT_NOTE', `${courseNumber}: ${mapped.note}`, { index, courseNumber, grade }));

      raw[mapped.bucket] = roundCredit((raw[mapped.bucket] ?? 0) + credits);
      countedCourseCredits = roundCredit(countedCourseCredits + credits);
      if (mapped.annualCore) {
        annual[mapped.annualCore.subject][mapped.annualCore.grade] = roundCredit(
          annual[mapped.annualCore.subject][mapped.annualCore.grade] + credits
        );
      }
      allocation.push({
        index, courseNumber, courseName: catalogCourse.course_name, grade, status,
        countedCredits: credits, bucket: mapped.bucket, annualCore: mapped.annualCore,
        offGrid, sourceCategory: mapped.sourceCategory
      });
    }

    const successPlan = this.#evaluateSuccessPlan(plan.successPlan ?? {}, mode);
    const act158 = this.#evaluateAct158(plan.act158 ?? {}, mode);
    const requirements = this.#allocateRequirements(raw, trackRule, successPlan.credits);
    const annualCore = this.#evaluateAnnualCore(annual);
    const totalCredits = roundCredit(countedCourseCredits + successPlan.credits);
    const totalRequired = Number(this.requirements.total_credits);

    for (const row of requirements.rows) {
      if (row.remaining > EPS) issues.push(issue('error', 'CREDIT_DEFICIT', `${row.category} is short by ${row.remaining} credit(s).`, { category: row.category, required: row.required, counted: row.counted }));
    }
    for (const row of annualCore.rows) {
      if (!row.satisfied) issues.push(issue('error', 'ANNUAL_CORE_DEFICIT', `${row.subject} in Grade ${row.grade} is short by ${row.remaining} credit(s).`, row));
    }
    if (totalCredits + EPS < totalRequired) {
      issues.push(issue('error', 'TOTAL_CREDIT_DEFICIT', `Total credits are short by ${roundCredit(totalRequired - totalCredits)}.`, { required: totalRequired, counted: totalCredits }));
    }
    if (!successPlan.satisfied) issues.push(issue('error', 'SUCCESS_PLAN_INCOMPLETE', 'Both SP9 and SP11 must be complete (or countable in projected mode).', successPlan));
    if (!act158.satisfied) issues.push(issue('error', 'ACT158_NOT_SATISFIED', 'An approved Act 158 graduation pathway is not complete (or on track in projected mode).', act158));

    if (track === 'mbit' && trackRule.requires_continuous_mbit_through_graduation_confirmation && plan.mbitParticipation?.continuousThroughGraduation !== true) {
      issues.push(issue('review', 'MBIT_CONTINUATION_CONFIRMATION_REQUIRED', 'The MBIT credit distribution requires confirmation that the student will continue MBIT through graduation; a student returning full-time must meet the standard HPE requirement.'));
    }

    const earlyGraduation = this.#evaluateEarlyGraduation(plan.earlyGraduation, successPlan, act158, mode);
    issues.push(...earlyGraduation.issues);

    if (entries.some(e => ['planned', 'scheduled', 'requested'].includes(normalizeStatus(e.status)))) {
      issues.push(issue('warning', 'SECTION_AVAILABILITY_NOT_GUARANTEED', 'Planned catalog courses remain subject to sufficient enrollment, staffing, scheduling, and published campus restrictions.'));
    }

    const hasErrors = issues.some(i => i.severity === 'error');
    const hasReview = issues.some(i => i.severity === 'review');
    const outcome = hasErrors ? 'NOT_SATISFIED' : hasReview ? 'REVIEW_REQUIRED' : 'SATISFIED';

    return {
      schemaVersion: '1.0.0',
      cohort: this.requirements.cohort,
      evaluationMode: mode,
      diplomaTrack: track,
      outcome,
      meetsRequirementsInMode: outcome === 'SATISFIED',
      onTrack: mode === 'projected' && outcome === 'SATISFIED',
      canGraduateNow: mode === 'earned' && outcome === 'SATISFIED',
      credits: {
        courseCreditsCounted: countedCourseCredits,
        successPlanCreditsCounted: successPlan.credits,
        totalCounted: totalCredits,
        totalRequired,
        totalRemaining: roundCredit(Math.max(0, totalRequired - totalCredits)),
        categories: requirements.rows
      },
      annualCore,
      conditions: { successPlan, act158, earlyGraduation },
      rawCreditPools: raw,
      allocation,
      issues
    };
  }

  #processExternal(entry, index, mode, raw, annual, allocation, issues) {
    const status = normalizeStatus(entry.status);
    if (!statusCounts(status, mode, entry.passed)) return 0;
    if (entry.approved !== true) {
      issues.push(issue('review', 'EXTERNAL_CREDIT_APPROVAL_REQUIRED', `External credit ${entry.courseNumber ?? entry.course_name ?? index} was not counted because approval is not documented.`, { index }));
      return 0;
    }
    const credits = roundCredit(Number(entry.creditsAwarded ?? entry.credits));
    if (!Number.isFinite(credits) || credits <= 0) {
      issues.push(issue('error', 'INVALID_EXTERNAL_CREDITS', `External credit entry ${index} has an invalid credit value.`, { index }));
      return 0;
    }
    const allowed = new Set([...CORE_BUCKETS, 'Electives', 'HPE 1', 'HPE 2', 'HPE elective', 'CS math eligible']);
    const bucket = String(entry.category ?? '');
    if (!allowed.has(bucket)) {
      issues.push(issue('review', 'EXTERNAL_CATEGORY_REVIEW_REQUIRED', `External credit entry ${index} uses unsupported category ${bucket || '(blank)'}.`, { index, bucket }));
      return 0;
    }
    raw[bucket] = roundCredit((raw[bucket] ?? 0) + credits);
    if (entry.annualCore?.subject && entry.annualCore?.grade) {
      const subject = entry.annualCore.subject;
      const grade = Number(entry.annualCore.grade);
      if (annual[subject]?.[grade] !== undefined) annual[subject][grade] = roundCredit(annual[subject][grade] + credits);
    }
    allocation.push({
      index, courseNumber: String(entry.courseNumber ?? entry.course_name ?? `external-${index}`),
      courseName: entry.courseName ?? entry.course_name ?? 'Approved external credit',
      grade: normalizeGrade(entry), status, countedCredits: credits, bucket,
      annualCore: entry.annualCore ?? null, external: true
    });
    return credits;
  }

  #approvedOverride(mapped, override, grade, issues, index, courseNumber) {
    if (override.approved !== true) {
      issues.push(issue('review', 'CATEGORY_OVERRIDE_APPROVAL_REQUIRED', `${courseNumber} has a category override without documented approval.`, { index }));
      return mapped;
    }
    const bucket = String(override.bucket ?? '');
    const allowed = new Set([...CORE_BUCKETS, 'Electives', 'HPE 1', 'HPE 2', 'HPE elective', 'CS math eligible']);
    if (!allowed.has(bucket)) {
      issues.push(issue('review', 'CATEGORY_OVERRIDE_INVALID', `${courseNumber} has an invalid approved override bucket ${bucket}.`, { index }));
      return mapped;
    }
    return {
      ...mapped,
      bucket,
      annualCore: override.annualCoreSubject ? { subject: override.annualCoreSubject, grade: Number(override.annualCoreGrade ?? grade) } : null,
      reviewRequired: false,
      note: 'Approved graduation-category override applied.'
    };
  }

  #evaluateSuccessPlan(successPlan, mode) {
    const parts = {};
    let credits = 0;
    for (const [key, rule] of Object.entries(this.requirements.success_plan.components)) {
      const status = normalizeStatus(successPlan[key] ?? successPlan[key.toLowerCase()] ?? 'unknown');
      const counted = componentCounts(status, mode);
      const componentCredits = counted ? Number(rule.credits) : 0;
      credits += componentCredits;
      parts[key] = { status, creditsCounted: componentCredits, satisfiedInMode: counted };
    }
    return { satisfied: Object.values(parts).every(p => p.satisfiedInMode), credits: roundCredit(credits), components: parts };
  }

  #evaluateAct158(act158, mode) {
    const status = normalizeStatus(act158.status ?? 'unknown');
    const pathway = String(act158.pathway ?? '');
    const approvedPathway = this.requirements.act158_pathways.includes(pathway);
    const statusSatisfied = mode === 'earned'
      ? ['completed', 'earned'].includes(status)
      : ['completed', 'earned', 'on_track', 'in_progress', 'planned'].includes(status);
    return { status, pathway, approvedPathway, satisfied: approvedPathway && statusSatisfied };
  }

  #allocateRequirements(raw, trackRule, successPlanCredits) {
    const rows = [];
    let electivePool = raw.Electives;

    for (const category of ['English', 'Environmental Science', 'Life Science', 'Physical Science', 'Social Studies', 'Navigate 9', 'Personal Finance']) {
      const required = Number(trackRule.minimums[category]);
      const { used, overflow } = allocateUpTo(raw[category], required);
      electivePool = roundCredit(electivePool + overflow);
      rows.push({ category, required, counted: used, remaining: roundCredit(Math.max(0, required - used)), overflowToElectives: overflow });
    }

    const mathRequired = Number(trackRule.minimums.Mathematics);
    const nativeMathUsed = Math.min(raw.Mathematics, mathRequired);
    const mathStillNeeded = Math.max(0, mathRequired - nativeMathUsed);
    const csUsed = Math.min(raw['CS math eligible'], Number(this.requirements.computer_science_math_credit_cap), mathStillNeeded);
    const mathCounted = roundCredit(nativeMathUsed + csUsed);
    const mathOverflow = roundCredit(Math.max(0, raw.Mathematics - nativeMathUsed) + Math.max(0, raw['CS math eligible'] - csUsed));
    electivePool = roundCredit(electivePool + mathOverflow);
    rows.push({
      category: 'Mathematics', required: mathRequired, counted: mathCounted,
      remaining: roundCredit(Math.max(0, mathRequired - mathCounted)),
      nativeMathematicsCounted: roundCredit(nativeMathUsed),
      computerScienceCountedTowardMathematics: roundCredit(csUsed),
      computerScienceMathCap: Number(this.requirements.computer_science_math_credit_cap),
      overflowToElectives: mathOverflow
    });

    let hpeCounted = 0;
    const hpeComponents = [];
    for (const bucket of ['HPE 1', 'HPE 2', 'HPE elective']) {
      const required = Number(trackRule.hpe_components[bucket]);
      const { used, overflow } = allocateUpTo(raw[bucket], required);
      hpeCounted += used;
      electivePool = roundCredit(electivePool + overflow);
      hpeComponents.push({ component: bucket, required, counted: used, remaining: roundCredit(Math.max(0, required - used)), overflowToElectives: overflow });
    }
    const hpeRequired = Number(trackRule.minimums['PE/Health']);
    rows.push({ category: 'PE/Health', required: hpeRequired, counted: roundCredit(hpeCounted), remaining: roundCredit(Math.max(0, hpeRequired - hpeCounted)), components: hpeComponents });

    const successRequired = Number(trackRule.minimums['Success Plan']);
    rows.push({ category: 'Success Plan', required: successRequired, counted: roundCredit(Math.min(successPlanCredits, successRequired)), remaining: roundCredit(Math.max(0, successRequired - successPlanCredits)), overflowToElectives: 0 });

    const electiveRequired = Number(trackRule.minimums.Electives);
    rows.push({ category: 'Electives', required: electiveRequired, counted: roundCredit(Math.min(electivePool, electiveRequired)), available: roundCredit(electivePool), remaining: roundCredit(Math.max(0, electiveRequired - electivePool)), excessBeyondRequirement: roundCredit(Math.max(0, electivePool - electiveRequired)) });

    const order = Object.keys(trackRule.minimums);
    rows.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
    return { rows };
  }

  #evaluateAnnualCore(annual) {
    const rows = [];
    for (const [subject, rule] of Object.entries(this.requirements.annual_core)) {
      for (const grade of rule.grades) {
        const counted = roundCredit(annual[subject][grade]);
        const required = Number(rule.minimum_per_grade);
        rows.push({ subject, grade, required, counted, remaining: roundCredit(Math.max(0, required - counted)), satisfied: counted + EPS >= required });
      }
    }
    return { satisfied: rows.every(row => row.satisfied), rows };
  }

  #evaluateEarlyGraduation(request, successPlan, act158, mode) {
    if (!request?.requested) return { requested: false, satisfied: null, issues: [] };
    const checks = {
      parentPermission: request.parentPermission === true,
      counselorReview: request.counselorReview === true,
      principalApproval: request.principalApproval === true,
      requestSubmittedByMayOfJuniorYear: request.requestSubmittedByMayOfJuniorYear === true,
      fullTimeFirstSemesterSeniorYear: request.fullTimeFirstSemesterSeniorYear === true,
      completionByEndOfSeniorMP2: request.completionByEndOfSeniorMP2 === true,
      successPlan: successPlan.satisfied,
      act158: act158.satisfied
    };
    const satisfied = Object.values(checks).every(Boolean);
    return {
      requested: true,
      satisfied,
      checks,
      issues: satisfied ? [] : [issue('error', 'EARLY_GRADUATION_CONDITIONS_INCOMPLETE', 'Early graduation requires every documented approval, timing, enrollment, Success Plan, and Act 158 condition.', { mode, checks })]
    };
  }
}

export function createGraduationValidator(catalog, requirements) {
  return new GraduationRequirementsValidator({ catalog, requirements });
}
