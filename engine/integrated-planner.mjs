import { validatePrerequisite } from './prerequisite-validator.mjs';
import { assessPlacement, availablePlacements, findConflicts, isOffGridCourse, normalizePlacement } from './placement-engine.mjs';
import { getCourse } from './catalog-adapter.mjs';
import { makeOffGridRecord, validateOffGridPrerequisite } from './off-grid.mjs';

export function createEmptyPlan() { return { schemaVersion: '1.0.0', placements: [], offGrid: [] }; }

function levelFromName(name = '') {
  if (/advanced placement|\bAP\b/i.test(name)) return 'AP';
  if (/honors/i.test(name)) return 'Honors';
  if (/academic/i.test(name)) return 'Academic';
  if (/accelerated/i.test(name)) return 'Accelerated';
  return 'Other';
}
function expectedGradeRow(placement, course) {
  const raw = placement.expectedGrade;
  const row = {
    courseCode: String(placement.courseCode), course_code: String(placement.courseCode), courseName: placement.courseName,
    gradeLevel: placement.grade, department: course?.department, level: levelFromName(course?.course_name),
  };
  if (typeof raw === 'number') row.expectedPercent = raw;
  else if (typeof raw === 'string') row.finalLetter = raw;
  else if (raw && typeof raw === 'object') row.grade = { ...raw };
  return row;
}
function maxPeriod(placement) { return Math.max(...placement.periods); }
function minPeriod(placement) { return Math.min(...placement.periods); }
function overlaps(a, b) { return a.some(value => b.includes(value)); }
function cloneRows(rows = []) { return rows.map(row => ({ ...row, grade: row.grade ? { ...row.grade } : row.grade })); }

export function buildStudentContext(plan, catalog, baseStudent = {}, candidate, excludedPlacementId = null) {
  const completedCourses = cloneRows(baseStudent.completedCourses);
  const currentCourses = cloneRows(baseStudent.currentCourses);
  for (const placement of plan.placements ?? []) {
    if (placement.id === excludedPlacementId) continue;
    const course = catalog.byCode.get(String(placement.courseCode));
    const row = expectedGradeRow(placement, course);
    if (placement.grade < candidate.grade) completedCourses.push(row);
    else if (placement.grade === candidate.grade && candidate.format === 'off-grid') currentCourses.push(row);
    else if (placement.grade === candidate.grade && maxPeriod(placement) < minPeriod(candidate)) completedCourses.push(row);
    else if (placement.grade === candidate.grade && overlaps(placement.periods, candidate.periods)) currentCourses.push(row);
  }
  for (const record of plan.offGrid ?? []) {
    if (record.id === excludedPlacementId || record.status !== 'completed') continue;
    const course = catalog.byCode.get(String(record.courseCode));
    completedCourses.push(expectedGradeRow({ ...record, expectedGrade: record.finalGrade ?? null }, course));
  }

  // Mark the latest planned record in each department as the immediately preceding course.
  const latestByDepartment = new Map();
  completedCourses.forEach((row, index) => {
    if (!row.department || row.isImmediatelyPrecedingCore === true) return;
    const key = String(row.department);
    const prior = latestByDepartment.get(key);
    const grade = Number(row.gradeLevel ?? -1);
    if (!prior || grade >= prior.grade) latestByDepartment.set(key, { index, grade });
  });
  for (const { index } of latestByDepartment.values()) completedCourses[index].isImmediatelyPrecedingCore = true;

  return {
    ...baseStudent,
    targetGrade: candidate.grade,
    completedCourses,
    currentCourses,
    externalCourses: cloneRows(baseStudent.externalCourses),
    languageRecords: cloneRows(baseStudent.languageRecords),
    currentLanguageRecords: cloneRows(baseStudent.currentLanguageRecords),
    evidence: [...(baseStudent.evidence ?? [])],
    acknowledgments: [...(baseStudent.acknowledgments ?? [])],
  };
}

export function assessPrerequisite(course, student) {
  const rule = course.prerequisite_rule;
  if (!rule) return { status: 'review_required', eligible: false, missing: [{ label: 'Course has no prerequisite_rule object.', category: 'review' }] };
  if (rule.conversion_status === 'no_published_prerequisite') return { status: 'eligible', eligible: true, missing: [] };
  if (rule.conversion_status === 'handled_separately') return validateOffGridPrerequisite(course, student);
  return validatePrerequisite(rule, student);
}

function warningsFor(course) {
  const warnings = [];
  if (course.catalog_intended_to_run_if_sufficient_requests === true || /not guaranteed/i.test(String(course.cb_west_availability))) warnings.push('Course is intended to run if sufficient requests are received; a section is not guaranteed.');
  return warnings;
}

export function assessCourse(plan, catalog, courseCode, baseStudent = {}, request = {}, options = {}) {
  const course = getCourse(catalog, courseCode);
  const placements = (plan.placements ?? []).filter(item => item.id !== options.excludedPlacementId);
  const placement = assessPlacement(placements, course, request);
  if (!placement.ok) {
    return { ok: false, status: placement.status, course, placement, prerequisite: null, warnings: warningsFor(course), errors: placement.errors };
  }
  const student = buildStudentContext(plan, catalog, baseStudent, placement.candidate, options.excludedPlacementId);
  const prerequisite = assessPrerequisite(course, student);
  return {
    ok: prerequisite.eligible,
    status: prerequisite.eligible ? 'eligible_and_placeable' : prerequisite.status,
    course,
    placement,
    prerequisite,
    studentContext: student,
    warnings: warningsFor(course),
    errors: prerequisite.eligible ? [] : prerequisite.missing.map(item => item.label),
  };
}

export function addCourse(plan, catalog, courseCode, baseStudent = {}, request = {}) {
  const assessed = assessCourse(plan, catalog, courseCode, baseStudent, request);
  if (!assessed.ok) return { ...assessed, plan };
  if (assessed.placement.candidate.format === 'off-grid') {
    const record = makeOffGridRecord(assessed.course, request);
    return { ...assessed, status: 'added_off_grid', record, plan: { ...plan, placements: [...(plan.placements ?? [])], offGrid: [...(plan.offGrid ?? []), record] } };
  }
  return { ...assessed, status: 'added', record: assessed.placement.candidate, plan: { ...plan, placements: [...(plan.placements ?? []), assessed.placement.candidate], offGrid: [...(plan.offGrid ?? [])] } };
}

export function moveCourse(plan, catalog, placementId, baseStudent = {}, request = {}) {
  const existing = (plan.placements ?? []).find(item => item.id === placementId);
  if (!existing) return { ok: false, status: 'not_found', plan, errors: [`Placement ${placementId} was not found.`] };
  const assessed = assessCourse(plan, catalog, existing.courseCode, baseStudent, { ...existing, ...request, id: placementId }, { excludedPlacementId: placementId });
  if (!assessed.ok) return { ...assessed, plan };
  const placements = (plan.placements ?? []).map(item => item.id === placementId ? assessed.placement.candidate : item);
  return { ...assessed, status: 'moved', record: assessed.placement.candidate, plan: { ...plan, placements, offGrid: [...(plan.offGrid ?? [])] } };
}

export function removeCourse(plan, recordId) {
  return { ...plan, placements: (plan.placements ?? []).filter(item => item.id !== recordId), offGrid: (plan.offGrid ?? []).filter(item => item.id !== recordId) };
}

export function findEligiblePlacements(plan, catalog, courseCode, baseStudent = {}, request = {}) {
  const course = getCourse(catalog, courseCode);
  if (isOffGridCourse(course)) {
    const assessed = assessCourse(plan, catalog, courseCode, baseStudent, request);
    return assessed.ok ? [assessed] : [];
  }
  return availablePlacements(plan.placements ?? [], course, request)
    .map(candidate => assessCourse(plan, catalog, courseCode, baseStudent, candidate))
    .filter(result => result.ok);
}

// Return a deterministic, prerequisite-safe default instead of making the UI
// ask a student to choose a block and semester for every course.  The ranking
// deliberately packs compatible partial courses into an already-used block
// before opening a new block (for example, fall/spring or A/B partners).
export function findAutoPlacement(plan, catalog, courseCode, baseStudent = {}, request = {}) {
  const options = findEligiblePlacements(plan, catalog, courseCode, baseStudent, request);
  if (options.length <= 1) return options[0] ?? null;
  const placements = plan.placements ?? [];
  const cellsInSameBlock = candidate => placements.reduce((total, existing) => {
    if (existing.format === 'off-grid' || existing.grade !== candidate.grade || existing.block !== candidate.block) return total;
    return total + (existing.periods?.length ?? 0) * (existing.cycles?.length ?? 0);
  }, 0);
  const cycleRank = candidate => candidate.cycles?.[0] === 'B' ? 1 : 0;
  return [...options].sort((left, right) => {
    const a = left.placement.candidate;
    const b = right.placement.candidate;
    return cellsInSameBlock(b) - cellsInSameBlock(a)
      || a.block - b.block
      || Math.min(...a.periods) - Math.min(...b.periods)
      || cycleRank(a) - cycleRank(b)
      || a.periods.length - b.periods.length;
  })[0];
}

export function validatePlan(plan, catalog, baseStudent = {}) {
  const results = [];
  for (const placement of plan.placements ?? []) {
    const course = getCourse(catalog, placement.courseCode);
    const conflicts = findConflicts((plan.placements ?? []).filter(item => item.id !== placement.id), placement);
    if (conflicts.length) {
      results.push({ id: placement.id, courseCode: placement.courseCode, ok: false, status: 'placement_conflict', errors: conflicts.map(item => `Conflicts with ${item.courseCode}.`) });
      continue;
    }
    results.push({ id: placement.id, courseCode: placement.courseCode, ...assessCourse(plan, catalog, course.course_number, baseStudent, placement, { excludedPlacementId: placement.id }) });
  }
  for (const record of plan.offGrid ?? []) {
    const request = { id: record.id, grade: record.grade, status: record.status, creditAwarded: record.creditAwarded };
    results.push({ id: record.id, courseCode: record.courseCode, ...assessCourse(plan, catalog, record.courseCode, baseStudent, request, { excludedPlacementId: record.id }) });
  }
  return { valid: results.every(item => item.ok), total: results.length, eligibleAndPlaceable: results.filter(item => item.ok).length, results };
}
