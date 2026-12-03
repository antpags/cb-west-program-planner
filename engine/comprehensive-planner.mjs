import {
  addCourse as addEligibleCourse,
  createEmptyPlan,
  moveCourse as moveEligibleCourse,
  removeCourse as removePlannedCourse,
  validatePlan as validateEligibilityAndPlacement,
} from './integrated-planner.mjs';
import { createGraduationValidator } from './src/graduation-validator.mjs';
import { planFromIntegratedSnapshot } from './src/integrated-planner-adapter.mjs';

const PROGRESS_FIELDS = Object.freeze([
  'status',
  'passed',
  'creditsAwarded',
  'confirmed',
  'duplicateCreditApproved',
  'creditOverrideApproved',
  'approvedCategoryOverride',
  'external',
  'approved',
  'category',
  'annualCore',
  'credits',
]);

const VALID_STATUSES = new Set([
  'planned', 'scheduled', 'requested', 'enrolled', 'in_progress', 'on_track',
  'confirmed', 'completed', 'earned', 'failed', 'withdrawn', 'dropped', 'cancelled',
]);

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function normalizeCatalogDocument(catalog) {
  if (Array.isArray(catalog?.courses)) return { courses: catalog.courses };
  if (Array.isArray(catalog?.document?.courses)) return catalog.document;
  throw new TypeError('catalog must be a loaded catalog or a document containing courses.');
}

function normalizePlan(plan = createEmptyPlan()) {
  return {
    schemaVersion: plan.schemaVersion ?? '1.1.0',
    placements: clone(plan.placements ?? []),
    offGrid: clone(plan.offGrid ?? []),
  };
}

function normalizeProfile(profile = {}) {
  return {
    diplomaTrack: profile.diplomaTrack ?? 'standard',
    evaluationMode: profile.evaluationMode ?? 'projected',
    successPlan: clone(profile.successPlan ?? {}),
    act158: clone(profile.act158 ?? {}),
    mbitParticipation: clone(profile.mbitParticipation),
    earlyGraduation: clone(profile.earlyGraduation),
  };
}

function extractProgress(source = {}) {
  const merged = { ...(source.graduation ?? {}), ...source };
  const progress = {};
  for (const field of PROGRESS_FIELDS) {
    if (merged[field] !== undefined) progress[field] = clone(merged[field]);
  }
  if (progress.status !== undefined) {
    progress.status = String(progress.status).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!VALID_STATUSES.has(progress.status)) {
      throw new RangeError(`Unsupported course progress status: ${progress.status}`);
    }
  }
  return progress;
}

function defaultProgress(record) {
  const status = record.status ?? 'planned';
  return {
    status,
    confirmed: record.confirmed ?? ['confirmed', 'completed', 'earned'].includes(status),
  };
}

function decorateRecord(record, source = {}, existing = null) {
  const progress = extractProgress(source);
  const preserved = existing
    ? Object.fromEntries(PROGRESS_FIELDS.filter(key => existing[key] !== undefined).map(key => [key, clone(existing[key])]))
    : {};
  const decorated = { ...record, ...defaultProgress(record), ...preserved, ...progress };

  // The placement engine's legacy off-grid shape records a Boolean award flag.
  // Graduation validation needs the numeric awarded-credit value.
  if (decorated.format === 'off-grid' || decorated.block == null) {
    decorated.confirmed = decorated.confirmed ?? ['confirmed', 'completed', 'earned'].includes(decorated.status);
    if (decorated.creditAwarded === true && decorated.creditsAwarded === undefined) {
      decorated.creditsAwarded = Number(decorated.creditValue ?? decorated.credits ?? 0);
    }
  }
  return decorated;
}

function replaceRecord(plan, recordId, updater) {
  let found = false;
  const placements = plan.placements.map(record => {
    if (record.id !== recordId) return record;
    found = true;
    return updater(record);
  });
  const offGrid = plan.offGrid.map(record => {
    if (record.id !== recordId) return record;
    found = true;
    return updater(record);
  });
  return { found, plan: { ...plan, placements, offGrid } };
}

export function toGraduationPlan(plan, profile = {}) {
  return planFromIntegratedSnapshot(normalizePlan(plan), normalizeProfile(profile));
}

export function validateComprehensivePlan({
  plan,
  catalog,
  requirements,
  academicRecord = {},
  graduationProfile = {},
  graduationOptions = {},
}) {
  const normalizedPlan = normalizePlan(plan);
  const coursePlan = validateEligibilityAndPlacement(normalizedPlan, catalog, academicRecord);
  const graduationValidator = createGraduationValidator(normalizeCatalogDocument(catalog), requirements);
  const graduationPlan = toGraduationPlan(normalizedPlan, graduationProfile);
  const graduation = graduationValidator.validate(graduationPlan, graduationOptions);
  const overallOutcome = coursePlan.valid ? graduation.outcome : 'INVALID_COURSE_PLAN';
  return {
    schemaVersion: '1.0.0',
    overallOutcome,
    validCoursePlan: coursePlan.valid,
    meetsGraduationRequirementsInMode: coursePlan.valid && graduation.meetsRequirementsInMode,
    canGraduateNow: coursePlan.valid && graduation.canGraduateNow,
    coursePlan,
    graduation,
    graduationPlan,
  };
}

export class ComprehensivePlannerEngine {
  constructor({
    catalog,
    requirements,
    plan = createEmptyPlan(),
    academicRecord = {},
    graduationProfile = {},
  }) {
    if (!catalog?.byCode || !Array.isArray(catalog?.courses)) {
      throw new TypeError('catalog must be loaded with loadCatalog().');
    }
    this.catalog = catalog;
    this.requirements = requirements;
    this.plan = normalizePlan(plan);
    this.academicRecord = clone(academicRecord);
    this.graduationProfile = normalizeProfile(graduationProfile);
    this.graduationValidator = createGraduationValidator(normalizeCatalogDocument(catalog), requirements);
  }

  snapshot() {
    return {
      schemaVersion: '1.0.0',
      plan: clone(this.plan),
      student: clone(this.graduationProfile),
      academicRecord: clone(this.academicRecord),
      courseInstances: planFromIntegratedSnapshot(this.plan, this.graduationProfile).courses,
    };
  }

  validateGraduation(options = {}) {
    const normalized = planFromIntegratedSnapshot(this.plan, this.graduationProfile);
    return this.graduationValidator.validate(normalized, options);
  }

  validateCoursePlan() {
    return validateEligibilityAndPlacement(this.plan, this.catalog, this.academicRecord);
  }

  evaluate(options = {}) {
    const coursePlan = this.validateCoursePlan();
    const graduation = this.validateGraduation(options);
    const overallOutcome = coursePlan.valid ? graduation.outcome : 'INVALID_COURSE_PLAN';
    return {
      schemaVersion: '1.0.0',
      overallOutcome,
      validCoursePlan: coursePlan.valid,
      meetsGraduationRequirementsInMode: coursePlan.valid && graduation.meetsRequirementsInMode,
      canGraduateNow: coursePlan.valid && graduation.canGraduateNow,
      coursePlan,
      graduation,
    };
  }

  addCourse(courseCode, request = {}) {
    const before = this.plan;
    const result = addEligibleCourse(before, this.catalog, courseCode, this.academicRecord, request);
    if (!result.ok) {
      return { ...result, plan: clone(before), evaluation: this.evaluate() };
    }

    const decorated = decorateRecord(result.record, request);
    const target = result.status === 'added_off_grid' ? 'offGrid' : 'placements';
    this.plan = {
      ...result.plan,
      [target]: result.plan[target].map(record => record.id === result.record.id ? decorated : record),
    };
    return { ...result, record: clone(decorated), plan: clone(this.plan), evaluation: this.evaluate() };
  }

  moveCourse(recordId, request = {}) {
    const existing = this.plan.placements.find(record => record.id === recordId);
    if (!existing) {
      return { ok: false, status: 'not_found', plan: clone(this.plan), errors: [`Placement ${recordId} was not found.`], evaluation: this.evaluate() };
    }
    const before = this.plan;
    // A new startMP selects a new catalog variant. Clear the old explicit
    // period list unless the caller intentionally supplied a replacement.
    const placementRequest = request.startMP !== undefined && request.periods === undefined
      ? { ...request, periods: undefined }
      : request;
    const result = moveEligibleCourse(before, this.catalog, recordId, this.academicRecord, placementRequest);
    if (!result.ok) {
      return { ...result, plan: clone(before), evaluation: this.evaluate() };
    }

    const decorated = decorateRecord(result.record, request, existing);
    this.plan = {
      ...result.plan,
      placements: result.plan.placements.map(record => record.id === recordId ? decorated : record),
    };
    return { ...result, record: clone(decorated), plan: clone(this.plan), evaluation: this.evaluate() };
  }

  removeCourse(recordId) {
    const exists = this.plan.placements.some(record => record.id === recordId) || this.plan.offGrid.some(record => record.id === recordId);
    if (!exists) {
      return { ok: false, status: 'not_found', plan: clone(this.plan), errors: [`Course record ${recordId} was not found.`], evaluation: this.evaluate() };
    }
    this.plan = removePlannedCourse(this.plan, recordId);
    return { ok: true, status: 'removed', plan: clone(this.plan), evaluation: this.evaluate() };
  }

  updateCourseProgress(recordId, progress = {}) {
    let normalized;
    try {
      normalized = extractProgress(progress);
    } catch (error) {
      return { ok: false, status: 'invalid_progress', plan: clone(this.plan), errors: [error.message], evaluation: this.evaluate() };
    }
    const replaced = replaceRecord(this.plan, recordId, record => decorateRecord(record, normalized, record));
    if (!replaced.found) {
      return { ok: false, status: 'not_found', plan: clone(this.plan), errors: [`Course record ${recordId} was not found.`], evaluation: this.evaluate() };
    }
    this.plan = replaced.plan;
    const record = [...this.plan.placements, ...this.plan.offGrid].find(item => item.id === recordId);
    return { ok: true, status: 'progress_updated', record: clone(record), plan: clone(this.plan), evaluation: this.evaluate() };
  }

  updateAcademicRecord(patch = {}) {
    this.academicRecord = { ...this.academicRecord, ...clone(patch) };
    return this.evaluate();
  }

  updateGraduationProfile(patch = {}) {
    this.graduationProfile = normalizeProfile({ ...this.graduationProfile, ...clone(patch) });
    return this.evaluate();
  }
}

export function createComprehensivePlanner(options) {
  return new ComprehensivePlannerEngine(options);
}
