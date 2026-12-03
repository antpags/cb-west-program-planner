// CB West recursive prerequisite validator - rule schema 1.0.0
const LETTER_POINTS = new Map([
  ['A+', 13], ['A', 12], ['A-', 11],
  ['B+', 10], ['B', 9], ['B-', 8],
  ['C+', 7], ['C', 6], ['C-', 5],
  ['D+', 4], ['D', 3], ['D-', 2], ['F', 1],
  ['P', 100],
]);
const LETTER_PERCENT_FLOORS = new Map([
  ['A+',97],['A',93],['A-',90],['B+',87],['B',83],['B-',80],
  ['C+',77],['C',73],['C-',70],['D+',67],['D',63],['D-',60],['F',0],
]);

function asSet(values = []) { return new Set(values); }
function normalizeGrade(value) {
  if (value == null) return {};
  if (typeof value === 'number') return { percent: value };
  if (typeof value === 'string') return { letter: value.trim().toUpperCase() };
  return { letter: value.letter?.trim().toUpperCase(), percent: value.percent };
}
function gradeMeets(actualRaw, minimumRaw) {
  if (!minimumRaw) return true;
  const actual = normalizeGrade(actualRaw);
  const minimum = normalizeGrade(minimumRaw);
  if (minimum.percent != null && actual.percent != null) return actual.percent >= minimum.percent;
  if (minimum.letter === 'P') return actual.letter === 'P' || (actual.percent != null && actual.percent >= 60) || (actual.letter && actual.letter !== 'F');
  if (actual.percent != null && minimum.letter && LETTER_PERCENT_FLOORS.has(minimum.letter)) return actual.percent >= LETTER_PERCENT_FLOORS.get(minimum.letter);
  if (actual.letter && minimum.letter && LETTER_POINTS.has(actual.letter) && LETTER_POINTS.has(minimum.letter)) {
    return LETTER_POINTS.get(actual.letter) >= LETTER_POINTS.get(minimum.letter);
  }
  if (minimum.percent != null && actual.letter && LETTER_POINTS.has(actual.letter)) {
    // The catalog's explicit percent controls only when an actual percent is available.
    // Otherwise the corresponding letter threshold remains usable.
    return minimum.letter ? LETTER_POINTS.get(actual.letter) >= LETTER_POINTS.get(minimum.letter) : false;
  }
  return false;
}
function courseRows(student, timing) {
  const completed = student.completedCourses ?? [];
  if (timing === 'completed_or_concurrent') return completed.concat(student.currentCourses ?? []);
  return completed;
}
function missing(condition, label, category = 'academic') {
  return { condition, label, category, evidenceKey: condition.evidence_key ?? null };
}
function result(satisfied, missingItems = []) { return { satisfied, missing: missingItems }; }

function evaluateCondition(condition, student) {
  switch (condition.type) {
    case 'course': {
      const rows = courseRows(student, condition.timing);
      const row = rows.find(r => condition.course_codes.includes(String(r.courseCode ?? r.course_code)) && gradeMeets(r.grade ?? {letter:r.finalLetter,percent:r.finalPercent ?? r.expectedPercent}, condition.minimum_grade));
      return row ? result(true) : result(false, [missing(condition, condition.label ?? `Complete one of ${condition.course_codes.join(', ')}${condition.minimum_grade ? ` with ${condition.minimum_grade.letter} or better` : ''}`)]);
    }
    case 'external_course': {
      const rows = (student.externalCourses ?? []).concat(student.completedCourses ?? []);
      const row = rows.find(r => String(r.externalCourseKey ?? r.courseCode ?? r.course_code) === String(condition.external_course_key) && gradeMeets(r.grade ?? {letter:r.finalLetter,percent:r.finalPercent}, condition.minimum_grade));
      return row ? result(true) : result(false, [missing(condition, condition.label ?? `Complete external course ${condition.external_course_key}${condition.minimum_grade ? ` with ${condition.minimum_grade.letter} or better` : ''}`)]);
    }
    case 'evidence': {
      const ok = asSet(student.evidence).has(condition.evidence_key);
      return ok ? result(true) : result(false, [missing(condition, condition.label, condition.category)]);
    }
    case 'grade_level': {
      const ok = condition.allowed_grades.includes(Number(student.targetGrade));
      return ok ? result(true) : result(false, [missing(condition, `Target grade must be one of ${condition.allowed_grades.join(', ')}`)]);
    }
    case 'subject_record': {
      if (condition.evidence_key && asSet(student.evidence).has(condition.evidence_key)) return result(true);
      const row = (student.completedCourses ?? []).find(r => String(r.subject ?? '').toLowerCase() === String(condition.subject).toLowerCase() && gradeMeets(r.grade ?? {letter:r.finalLetter,percent:r.finalPercent}, condition.minimum_grade));
      return row ? result(true) : result(false, [missing(condition, `Required ${condition.subject} record${condition.minimum_grade ? ` with ${condition.minimum_grade.letter} or better` : ''}`)]);
    }
    case 'language_level': {
      const rows = condition.timing === 'completed_or_concurrent' ? (student.languageRecords ?? []).concat(student.currentLanguageRecords ?? []) : (student.languageRecords ?? []);
      const row = rows.find(r => String(r.language).toLowerCase() === String(condition.language).toLowerCase() && String(r.level).toLowerCase() === String(condition.level).toLowerCase() && (condition.variant === 'any' || String(r.variant ?? 'regular').toLowerCase() === String(condition.variant).toLowerCase()) && gradeMeets(r.grade ?? {letter:r.finalLetter,percent:r.finalPercent}, condition.minimum_grade));
      return row ? result(true) : result(false, [missing(condition, `Complete ${condition.language} level ${condition.level}${condition.variant !== 'any' ? ` (${condition.variant})` : ''}${condition.minimum_grade ? ` with ${condition.minimum_grade.letter} or better` : ''}`)]);
    }
    case 'prior_department_course_grade': {
      const rows = (student.completedCourses ?? []).filter(r => r.isImmediatelyPrecedingCore === true && String(r.department) === String(condition.department) && condition.levels.includes(r.level));
      const row = rows.find(r => gradeMeets(r.grade ?? {letter:r.finalLetter,percent:r.finalPercent}, condition.minimum_grade));
      return row ? result(true) : result(false, [missing(condition, `Immediately preceding ${condition.department} course at ${condition.levels.join('/')} level with ${condition.minimum_grade.letter} or better`)]);
    }
    default:
      return result(false, [missing(condition, `Unsupported condition type: ${condition.type}`, 'review')]);
  }
}

function evaluateExpression(expr, student) {
  if (!expr || expr.op === 'true') return result(true);
  if (expr.op === 'condition') return evaluateCondition(expr.condition, student);
  if (expr.op === 'all_of') {
    const parts = expr.items.map(item => evaluateExpression(item, student));
    return result(parts.every(p => p.satisfied), parts.flatMap(p => p.missing));
  }
  if (expr.op === 'any_of') {
    const parts = expr.items.map(item => evaluateExpression(item, student));
    const passed = parts.find(p => p.satisfied);
    if (passed) return result(true);
    const acknowledgments = asSet(student.acknowledgments);
    const approvalKinds = new Set(['approval','recommendation','audition','application','interview']);
    const branchScore = p => {
      const acknowledgedApproval = p.missing.length > 0 && p.missing.every(m => approvalKinds.has(m.category)) && p.missing.some(m => m.evidenceKey && acknowledgments.has(m.evidenceKey));
      return p.missing.length - (acknowledgedApproval ? 1000 : 0);
    };
    parts.sort((a,b) => branchScore(a) - branchScore(b));
    return result(false, parts[0]?.missing ?? []);
  }
  return result(false, [missing({type:'expression'}, `Unsupported expression operator: ${expr.op}`, 'review')]);
}

export function validatePrerequisite(rule, student = {}) {
  if (!rule || rule.conversion_status !== 'verified') {
    return { status: 'review_required', eligible: false, missing: [{label:'Prerequisite rule is not in the verified 136-rule set.'}] };
  }
  const evaluated = evaluateExpression(rule.expression, student);
  if (evaluated.satisfied) return { status: 'eligible', eligible: true, missing: [] };
  if (evaluated.missing.some(m => m.category === 'review')) return { status: 'review_required', eligible: false, missing: evaluated.missing };
  const approvalKinds = new Set(['approval','recommendation','audition','application','interview']);
  const acknowledgments = asSet(student.acknowledgments);
  const onlyApprovalEvidence = evaluated.missing.length > 0 && evaluated.missing.every(m => approvalKinds.has(m.category));
  const acknowledged = evaluated.missing.some(m => m.evidenceKey && acknowledgments.has(m.evidenceKey));
  if (onlyApprovalEvidence && acknowledged) return { status: 'approval_required', eligible: false, missing: evaluated.missing };
  return { status: 'blocked', eligible: false, missing: evaluated.missing };
}

export function validateCourseByCode(rulesDocument, courseCode, student = {}) {
  const rule = rulesDocument.rules.find(r => r.course_number === String(courseCode));
  return validatePrerequisite(rule, student);
}
