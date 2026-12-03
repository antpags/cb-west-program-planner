// Dedicated eligibility and tracking for courses outside the four-block grid.
const TRAVEL_CODES = new Set(['6262', '4521', '4522']);
const gradePoints = new Map([['A+',13],['A',12],['A-',11],['B+',10],['B',9],['B-',8],['C+',7],['C',6],['C-',5],['D+',4],['D',3],['D-',2],['F',1]]);

function codeOf(row) { return String(row.courseCode ?? row.course_code ?? ''); }
function rows(student, concurrent = false) { return [...(student.completedCourses ?? []), ...(concurrent ? student.currentCourses ?? [] : [])]; }
function evidence(student, key) { return new Set(student.evidence ?? []).has(key); }
function acknowledgments(student, key) { return new Set(student.acknowledgments ?? []).has(key); }
function gradeAtLeast(row, minimum = 'C') {
  const percent = row.finalPercent ?? row.expectedPercent ?? row.grade?.percent;
  if (percent != null) return Number(percent) >= 73;
  const letter = String(row.finalLetter ?? row.grade?.letter ?? '').toUpperCase();
  return (gradePoints.get(letter) ?? 0) >= (gradePoints.get(minimum) ?? 0);
}
function missing(condition, label, category = 'academic', evidenceKey = null) { return { condition, label, category, evidenceKey }; }
function finish(missingItems, student) {
  if (missingItems.length === 0) return { status: 'eligible', eligible: true, missing: [] };
  const approvalKinds = new Set(['approval', 'recommendation', 'application']);
  const onlyApproval = missingItems.every(item => approvalKinds.has(item.category));
  const acknowledged = missingItems.some(item => item.evidenceKey && acknowledgments(student, item.evidenceKey));
  return { status: onlyApproval && acknowledged ? 'approval_required' : 'blocked', eligible: false, missing: missingItems };
}

export function isTravelCourse(courseCode) { return TRAVEL_CODES.has(String(courseCode)); }

export function validateOffGridPrerequisite(course, student = {}) {
  const code = String(course.course_number);
  const missingItems = [];
  if (code === '6262') {
    if (!rows(student, true).some(row => ['6263', '6264', '6265'].includes(codeOf(row)))) missingItems.push(missing('course', 'Complete or concurrently enroll in Food for Life, American Cuisine, or Global Gourmet.'));
    if (!evidence(student, 'acceptance:culinary_cultural_roots')) missingItems.push(missing('evidence', 'Documented acceptance into the Culinary and Cultural Roots program.', 'application', 'acceptance:culinary_cultural_roots'));
    return finish(missingItems, student);
  }
  if (code === '4521' || code === '4522') {
    const language = code === '4521' ? 'French' : 'Spanish';
    const level2 = code === '4521' ? '4202' : '4502';
    const nextLevel = code === '4521' ? ['4203', '4213'] : ['4503', '4513'];
    const completedLevel2 = (student.completedCourses ?? []).some(row => codeOf(row) === level2 && gradeAtLeast(row, 'C')) || (student.languageRecords ?? []).some(row => String(row.language).toLowerCase() === language.toLowerCase() && String(row.level) === '2' && gradeAtLeast(row, 'C'));
    if (!completedLevel2) missingItems.push(missing('course', `Complete ${language} 2 with C or better before departure.`));
    if (!(student.currentCourses ?? []).some(row => nextLevel.includes(codeOf(row))) && !(student.currentLanguageRecords ?? []).some(row => String(row.language).toLowerCase() === language.toLowerCase() && ['3', '3 honors'].includes(String(row.level).toLowerCase()))) missingItems.push(missing('course', `Enroll in the next ${language} course in sequence.`));
    for (const [key, label, category] of [
      [`recommendation:${language.toLowerCase()}_teacher`, `Documented ${language} teacher recommendation.`, 'recommendation'],
      ['essay:study_abroad', 'Study-abroad essay completed.', 'application'],
      ['application:study_abroad_accepted', 'Study-abroad application accepted.', 'application'],
    ]) if (!evidence(student, key)) missingItems.push(missing('evidence', label, category, key));
    return finish(missingItems, student);
  }
  return { status: 'review_required', eligible: false, missing: [missing('review', `No off-grid validator is registered for ${code}.`, 'review')] };
}

export function makeOffGridRecord(course, request = {}) {
  const status = request.status ?? 'planned';
  if (!['planned', 'confirmed', 'completed'].includes(status)) throw new RangeError('Off-grid status must be planned, confirmed, or completed.');
  return {
    id: request.id ?? `${course.course_number}-${request.grade}-off-grid`, courseCode: String(course.course_number), courseName: course.course_name,
    grade: Number(request.grade), status, creditValue: Number(course.credits ?? 0), creditAwarded: status === 'completed' && request.creditAwarded === true,
    evidenceRecorded: [...(request.evidenceRecorded ?? [])],
  };
}
