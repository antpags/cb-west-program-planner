import { createComprehensivePlanner } from './engine/comprehensive-planner.mjs';
import { loadCatalog } from './engine/catalog-adapter.mjs';
import { placementVariants, isAvailableAtWest, isOffGridCourse, parseEligibleGrades } from './engine/placement-engine.mjs';
import { assessPrerequisite, buildStudentContext, findAutoPlacement, findEligiblePlacements } from './engine/integrated-planner.mjs';
import { classifyCatalogCourse } from './engine/src/catalog-mapper.mjs';
import { buildCreditSummary } from './engine/credit-summary.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const STORAGE_KEY = 'cbwest-comprehensive-planner-v0.8';
const SAVED_PLANS_KEY = 'cbwest-comprehensive-planner-saved-v1';
const SHARE_VERSION = 1;
const ACTIVE_VIEW = document.body.dataset.plannerView || 'all';
const ACTIVE_GRADE = ACTIVE_VIEW === 'all' ? null : Number(ACTIVE_VIEW);
const state = { catalog: null, requirements: null, planner: null, editingId: null, activeCourse: null, profile: defaultProfile() };

function defaultProfile() {
  return {
    diplomaTrack: 'standard', evaluationMode: 'projected', startingMath: '', startingGrade: 'B',
    sp9: false, sp11: false, act158: false, mbitContinuous: false, planName: 'My four-year plan',
  };
}

function academicRecord() {
  const completedCourses = [];
  if (state.profile.startingMath) {
    completedCourses.push({
      courseCode: state.profile.startingMath,
      course_code: state.profile.startingMath,
      courseName: ({ '2825': 'Academic Math 8', '2915': 'Accelerated Algebra 1', '2800': 'Advanced Geometry' })[state.profile.startingMath],
      gradeLevel: 8,
      finalLetter: state.profile.startingGrade,
      department: 'Mathematics',
      isImmediatelyPrecedingCore: true,
    });
  }
  return { completedCourses, currentCourses: [], evidence: [], acknowledgments: [] };
}

function graduationProfile() {
  const completed = state.profile.evaluationMode === 'earned';
  return {
    diplomaTrack: state.profile.diplomaTrack,
    evaluationMode: state.profile.evaluationMode,
    successPlan: {
      SP9: state.profile.sp9 ? (completed ? 'completed' : 'planned') : 'unknown',
      SP11: state.profile.sp11 ? (completed ? 'completed' : 'planned') : 'unknown',
    },
    act158: {
      status: state.profile.act158 ? (completed ? 'completed' : 'on_track') : 'unknown',
      pathway: state.profile.act158 ? 'keystone_proficiency' : '',
    },
    mbitParticipation: { continuousThroughGraduation: state.profile.mbitContinuous },
  };
}

async function loadData() {
  const [catalogDocument, requirements] = await Promise.all([
    fetch('./data/catalog.json').then(response => {
      if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
      return response.json();
    }),
    fetch('./data/requirements.json').then(response => {
      if (!response.ok) throw new Error(`Requirements request failed (${response.status}).`);
      return response.json();
    }),
  ]);
  state.catalog = loadCatalog(catalogDocument);
  state.requirements = requirements;
}

function createPlanner(plan = undefined) {
  state.planner = createComprehensivePlanner({
    catalog: state.catalog,
    requirements: state.requirements,
    ...(plan ? { plan } : {}),
    academicRecord: academicRecord(),
    graduationProfile: graduationProfile(),
  });
}

function courseByCode(code) { return state.catalog.byCode.get(String(code)); }
function allRecords() { const snap = state.planner.snapshot(); return [...snap.plan.placements, ...snap.plan.offGrid]; }
function fmt(value) { const number = Number(value || 0); return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''); }
function fmtCredit(value) { return Number(value || 0).toFixed(2); }
function shortDescription(course) {
  const raw = String(course.source_text || '').replace(/\s+/g, ' ').trim();
  const name = String(course.course_name || '');
  const index = raw.indexOf(name);
  let text = index >= 0 ? raw.slice(index + name.length) : raw;
  text = text.replace(/^\s*\([^)]*\)\s*Grades?\s+[\d,\-–]+\s*/i, '').replace(/\s*Prerequisites?:[\s\S]*$/i, '').trim();
  return text || 'See the published course description for complete information.';
}
function truncate(text, length = 150) { const value = String(text || ''); return value.length > length ? `${value.slice(0, length).trim()}…` : value; }
function eligibleGrades(course) { return parseEligibleGrades(course.eligible_grades); }
function courseCredits(record) { return Number(courseByCode(record.courseCode)?.credits || record.credits || 0); }

function populateDepartments() {
  const departments = [...new Set(state.catalog.courses.map(course => course.department))].sort((a, b) => a.localeCompare(b));
  $('#department-filter').insertAdjacentHTML('beforeend', departments.map(department => `<option value="${esc(department)}">${esc(department)}</option>`).join(''));
}

function configurePage() {
  $$('[data-page-grade]').forEach(link => {
    const active = String(link.dataset.pageGrade) === String(ACTIVE_GRADE ?? 'all');
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
  });
  if (!ACTIVE_GRADE) {
    $('#pathway-filter').value = 'all';
    return;
  }
  document.title = `Grade ${ACTIVE_GRADE} Planner | CB West`;
  $('#page-eyebrow').textContent = `Grade ${ACTIVE_GRADE} planning page`;
  $('#page-title').innerHTML = `Plan Grade ${ACTIVE_GRADE}.<br><em>See the next step.</em>`;
  $('#page-lede').textContent = `Focus on Grade ${ACTIVE_GRADE} while the planner uses earlier choices to surface eligible continuations and keeps the complete four-year graduation audit in view.`;
  $('.panel-heading h2').textContent = `Choose Grade ${ACTIVE_GRADE} courses.`;
  $('.schedule-toolbar h2').textContent = `Your Grade ${ACTIVE_GRADE} plan`;
  $('#grade-filter').value = String(ACTIVE_GRADE);
  $('#grade-filter').disabled = true;
  $('#pathway-filter').value = 'recommended';
}

function prerequisiteCodes(course) {
  const raw = course.prerequisite_course_codes;
  if (Array.isArray(raw)) return raw.map(code => String(code).trim()).filter(Boolean);
  return String(raw || '').split(',').map(code => code.trim()).filter(Boolean);
}

function recommendationContext(grade) {
  const graduation = state.planner.evaluate().graduation;
  const gaps = new Map(graduation.credits.categories.map(row => [row.category, Number(row.remaining || 0)]));
  const annualGaps = new Set((graduation.annualCore?.rows || [])
    .filter(row => Number(row.remaining || 0) > 0)
    .map(row => `${row.subject}:${row.grade}`));
  return { grade, graduation, gaps, annualGaps };
}

function recommendationBucket(course, grade, context) {
  const mapped = classifyCatalogCourse(course, grade);
  if (mapped.bucket === 'HPE 1' || mapped.bucket === 'HPE 2' || mapped.bucket === 'HPE elective') return { ...mapped, bucket: 'PE/Health' };
  if (mapped.bucket === 'CS math eligible') {
    return { ...mapped, bucket: (context.gaps.get('Mathematics') || 0) > 0 ? 'Mathematics' : 'Electives' };
  }
  return mapped;
}

function pathwayStatus(course, grade, context = grade ? recommendationContext(grade) : null) {
  if (!grade) return { eligible: true, recommended: true, score: 0, label: 'Explore', reasons: [], placementCount: 0 };
  const snapshot = state.planner.snapshot();
  const records = [...snapshot.plan.placements, ...snapshot.plan.offGrid];
  const alreadyPlanned = records.some(record => String(record.courseCode) === String(course.course_number));
  if (alreadyPlanned) return { eligible: false, recommended: false, score: -100, label: 'Already planned', reasons: ['Already included in this plan'], placementCount: 0, alreadyPlanned: true };
  if (!isAvailableAtWest(course)) return { eligible: false, recommended: false, score: -90, label: 'Not available at West', reasons: ['Published campus restriction'], placementCount: 0, unavailable: true };

  const candidate = isOffGridCourse(course)
    ? { grade, format: 'off-grid', periods: [4] }
    : { grade, format: 'daily', periods: [4] };
  const student = buildStudentContext(snapshot.plan, state.catalog, academicRecord(), candidate);
  const prerequisite = assessPrerequisite(course, student);
  const earlier = records.filter(record => Number(record.grade) < grade || (Number(record.grade) === grade && Math.max(...(record.periods || [0])) < 4));
  const earlierCodes = new Set(earlier.map(record => String(record.courseCode)));
  const earlierDepartments = new Set(earlier.map(record => courseByCode(record.courseCode)?.department).filter(Boolean));
  if (state.profile.startingMath) {
    earlierCodes.add(String(state.profile.startingMath));
    earlierDepartments.add('Mathematics');
  }

  const directContinuation = prerequisiteCodes(course).some(code => earlierCodes.has(code));
  const departmentContinuation = earlierDepartments.has(course.department);
  const noPublishedPrerequisite = course.prerequisite_rule?.conversion_status === 'no_published_prerequisite';
  const eligible = prerequisite.eligible === true;
  const mapped = recommendationBucket(course, grade, context);
  const gap = Number(context.gaps.get(mapped.bucket) || 0);
  const annualKey = mapped.annualCore ? `${mapped.annualCore.subject}:${mapped.annualCore.grade}` : '';
  const annualPriority = Boolean(annualKey && context.annualGaps.has(annualKey));
  const essentialGradeNine = grade === 9 && ['Navigate 9', 'Environmental Science'].includes(mapped.bucket) && gap > 0;
  const graduationPriority = gap > 0 && mapped.bucket !== 'Electives';
  const mustPlan = annualPriority || essentialGradeNine;
  const placementOptions = eligible ? findEligiblePlacements(snapshot.plan, state.catalog, course.course_number, academicRecord(), { grade }) : [];
  const placementCount = placementOptions.length;
  const scheduleFit = isOffGridCourse(course) ? eligible : placementCount > 0;
  const entryCourse = noPublishedPrerequisite && mapped.bucket === 'Electives';

  const reasons = [];
  if (annualPriority) reasons.push(`Fills Grade ${grade} ${mapped.annualCore.subject}`);
  else if (essentialGradeNine) reasons.push(`Required Grade 9 ${mapped.bucket}`);
  else if (graduationPriority) reasons.push(`Addresses ${mapped.bucket} credit gap`);
  if (directContinuation) reasons.push('Direct next course in sequence');
  else if (departmentContinuation) reasons.push(`Continues ${course.department}`);
  else if (entryCourse) reasons.push('Open-entry elective');
  if (eligible && scheduleFit && !isOffGridCourse(course)) reasons.push(`${placementCount} open placement${placementCount === 1 ? '' : 's'}`);
  if (eligible && !scheduleFit) reasons.push('Eligible, but no open schedule slot');

  let score = (mustPlan ? 100 : 0) + (directContinuation ? 70 : 0) + (graduationPriority ? 42 : 0) + (departmentContinuation ? 24 : 0) + (entryCourse ? 8 : 0) + (scheduleFit ? 12 : -20);
  if (mapped.bucket === 'Electives') score -= 8;
  const recommended = eligible && scheduleFit && (mustPlan || directContinuation || graduationPriority || departmentContinuation || entryCourse);
  let label = eligible ? (mustPlan ? 'Plan priority' : directContinuation ? 'Recommended next' : graduationPriority ? 'Graduation match' : departmentContinuation ? 'Continue this path' : 'Eligible now') : 'Prerequisite needed';
  if (eligible && !scheduleFit) label = 'Schedule full';
  if (prerequisite.status === 'approval_required' || prerequisite.missing?.some(item => ['approval', 'recommendation', 'audition', 'application', 'interview'].includes(item.category))) label = 'Approval needed';
  return { eligible, recommended, score, label, prerequisite, reasons, placementCount, scheduleFit, directContinuation, departmentContinuation, graduationPriority, mustPlan, entryCourse, bucket: mapped.bucket };
}

function curateRecommended(items, limit = 36) {
  const sorted = [...items].filter(item => item.path.recommended).sort((a, b) => b.path.score - a.path.score || a.course.course_name.localeCompare(b.course.course_name));
  const selected = [];
  const selectedCodes = new Set();
  const bucketCounts = new Map();
  const departmentStarters = new Set();
  const add = item => { selected.push(item); selectedCodes.add(String(item.course.course_number)); bucketCounts.set(item.path.bucket, (bucketCounts.get(item.path.bucket) || 0) + 1); };

  for (const item of sorted) {
    if (item.path.mustPlan || item.path.directContinuation) add(item);
    if (selected.length >= limit) break;
  }
  for (const item of sorted) {
    if (selectedCodes.has(String(item.course.course_number))) continue;
    const cap = item.path.bucket === 'PE/Health' ? 5 : item.path.bucket === 'Mathematics' ? 6 : 4;
    if ((bucketCounts.get(item.path.bucket) || 0) < cap) add(item);
    if (selected.length >= limit) break;
  }
  for (const item of sorted) {
    if (selectedCodes.has(String(item.course.course_number)) || !item.path.entryCourse || departmentStarters.has(item.course.department)) continue;
    departmentStarters.add(item.course.department); add(item);
    if (selected.length >= limit) break;
  }
  return selected.sort((a, b) => b.path.score - a.path.score || a.course.department.localeCompare(b.course.department) || a.course.course_name.localeCompare(b.course.course_name));
}

function renderRecommendationInsights(items, targetGrade, pathway, context) {
  const node = $('#recommendation-insights');
  if (!node) return;
  if (!targetGrade || pathway === 'all') { node.hidden = true; return; }
  const strong = pathway === 'recommended'
    ? curateRecommended(items).length
    : items.filter(item => item.path.recommended && item.path.scheduleFit).length;
  const eligible = items.filter(item => item.path.eligible).length;
  const sequence = items.filter(item => item.path.directContinuation && item.path.scheduleFit).length;
  const annual = [...context.annualGaps].filter(key => key.endsWith(`:${targetGrade}`)).map(key => key.split(':')[0]);
  const gaps = [...context.gaps.entries()].filter(([category, remaining]) => remaining > 0 && category !== 'Electives' && category !== 'Success Plan').slice(0, 4);
  const focus = annual.length
    ? `First protect this year's ${annual.join(' and ')} requirement${annual.length === 1 ? '' : 's'}.`
    : gaps.length
      ? `The largest open requirement is ${gaps.sort((a, b) => b[1] - a[1])[0][0]}.`
      : 'Core credit categories are currently covered; continue sequences or explore electives.';
  node.hidden = false;
  node.innerHTML = `<div><span>Smart match summary</span><strong>${strong}</strong><small>strong match${strong === 1 ? '' : 'es'}</small></div><div><span>Eligible now</span><strong>${eligible}</strong><small>courses for Grade ${targetGrade}</small></div><div><span>Sequence options</span><strong>${sequence}</strong><small>direct next steps</small></div><p><b>Planning focus</b>${esc(focus)}</p>`;
}

function pathReasonHtml(path) {
  const reasons = path.reasons?.slice(0, 3) || [];
  return reasons.length ? `<ul class="course-reasons">${reasons.map(reason => `<li>${esc(reason)}</li>`).join('')}</ul>` : '';
}

function renderCatalog() {
  const query = $('#course-search').value.trim().toLowerCase();
  const department = $('#department-filter').value;
  const grade = ACTIVE_GRADE ? String(ACTIVE_GRADE) : $('#grade-filter').value;
  const targetGrade = grade === 'all' ? null : Number(grade);
  const pathway = $('#pathway-filter').value;
  const context = targetGrade ? recommendationContext(targetGrade) : null;
  const candidates = state.catalog.courses.filter(course => {
    if (department !== 'all' && course.department !== department) return false;
    if (grade !== 'all' && !eligibleGrades(course).includes(Number(grade))) return false;
    const haystack = `${course.course_number} ${course.course_name} ${course.department}`.toLowerCase();
    return !query || haystack.includes(query);
  });
  let matching = candidates.map(course => ({ course, path: pathwayStatus(course, targetGrade, context) }));
  const allAssessed = matching;
  if (!query) {
    if (pathway === 'recommended') matching = curateRecommended(matching);
    if (pathway === 'graduation') matching = matching.filter(({ path }) => path.eligible && path.scheduleFit && path.graduationPriority);
    if (pathway === 'sequence') matching = matching.filter(({ path }) => path.eligible && path.scheduleFit && (path.directContinuation || path.departmentContinuation));
    if (pathway === 'eligible') matching = matching.filter(({ path }) => path.eligible && path.scheduleFit);
  }
  matching.sort((a, b) => b.path.score - a.path.score || a.course.department.localeCompare(b.course.department) || a.course.course_name.localeCompare(b.course.course_name));
  $('#catalog-count').textContent = matching.length;
  // Render every matching course. Large screens provide a full-height, independent
  // Course Library pane; smaller screens keep natural document flow. Neither mode
  // caps the result count, so the final matching course remains reachable.
  const visible = matching;
  $('#course-results').innerHTML = visible.length ? visible.map(({ course, path }) => {
    const missing = !path.eligible && path.prerequisite?.missing?.length ? truncate(path.prerequisite.missing[0].label, 92) : '';
    const canDrag = isAvailableAtWest(course) && !isOffGridCourse(course);
    return `<article class="course-card ${path.eligible && path.scheduleFit ? '' : 'course-card-blocked'} ${path.mustPlan ? 'course-card-priority' : ''}" data-drag-course="${esc(course.course_number)}" draggable="${canDrag}">
      <button class="course-card-main" type="button" data-course="${esc(course.course_number)}" aria-label="Auto-place ${esc(course.course_name)}">
        <span><small>${esc(course.department)}${isAvailableAtWest(course) ? '' : ' · NOT AVAILABLE AT WEST'}</small><strong>${esc(course.course_name)}</strong><p>#${esc(course.course_number)} · ${esc(course.duration_label)} · ${fmt(course.credits)} credit${Number(course.credits) === 1 ? '' : 's'}</p>${pathReasonHtml(path)}${missing ? `<span class="course-missing">Needs: ${esc(missing)}</span>` : ''}<em>${esc(path.label)}</em><span class="auto-place-label">${path.eligible && path.scheduleFit ? 'Auto-place →' : 'Check placement →'}</span></span>
      </button>
      <div class="course-card-actions"><span class="grade-chip">Grades ${esc(course.eligible_grades)}</span><button type="button" data-course-details="${esc(course.course_number)}" aria-label="View details and manual placement for ${esc(course.course_name)}">Details</button></div>
    </article>`;
  }).join('') : '<div class="course-empty">No courses match this view. Try Eligible now or All grade courses to broaden the list.</div>';
  const gradeText = targetGrade ? `Grade ${targetGrade}` : 'all four grades';
  $('#catalog-guidance').textContent = query
    ? `Search results across ${gradeText}; each card explains eligibility and plan fit.`
    : pathway === 'recommended'
      ? `Best matches for ${gradeText}, ranked by graduation needs, course sequence, prerequisites, and open schedule space.`
      : pathway === 'graduation'
        ? `Eligible courses that address an open graduation category for ${gradeText}.`
        : pathway === 'sequence'
          ? `Eligible continuations connected to courses already completed or planned.`
          : pathway === 'eligible'
            ? `Courses currently eligible and placeable for ${gradeText}.`
            : `Complete course access for ${gradeText}, including choices that still need prerequisites or approval.`;
  renderRecommendationInsights(allAssessed, targetGrade, pathway, context);
}
function variantLabel(variant) {
  if (variant.format === 'off-grid') return 'Off-grid / outside normal block load';
  const timing = variant.periods.map(mp => `MP${mp}`).join('–');
  return `${variant.format === 'ab' ? 'A/B alternating day' : 'Daily'} · ${timing}`;
}

function syncDialogVariantFields() {
  const course = state.activeCourse;
  if (!course) return;
  const variants = placementVariants(course);
  const selectedIndex = Number($('#placement-variant').value || 0);
  const current = variants[selectedIndex] || variants[0];
  const offGrid = current?.format === 'off-grid';
  $('#block-wrap').hidden = offGrid;
  $('#variant-wrap').hidden = variants.length === 1 && offGrid;
  $('#cycle-wrap').hidden = current?.format !== 'ab';
}

function updateDialogVariants(selectedVariant = null) {
  const course = state.activeCourse;
  if (!course) return;
  const variants = placementVariants(course);
  $('#placement-variant').innerHTML = variants.map((variant, index) => `<option value="${index}">${esc(variantLabel(variant))}</option>`).join('');
  if (selectedVariant) {
    const index = variants.findIndex(variant => variant.format === selectedVariant.format && variant.periods.join(',') === selectedVariant.periods.join(','));
    if (index >= 0) $('#placement-variant').value = String(index);
  }
  syncDialogVariantFields();
}

function openCourseDialog(course, record = null) {
  state.activeCourse = course;
  state.editingId = record?.id || null;
  $('#dialog-code').textContent = `COURSE ${course.course_number}`;
  $('#dialog-department').textContent = course.department;
  $('#dialog-title').textContent = course.course_name;
  $('#dialog-meta').textContent = `${course.duration_label} · ${fmt(course.credits)} credit${Number(course.credits) === 1 ? '' : 's'} · Grades ${course.eligible_grades}`;
  $('#dialog-description').textContent = shortDescription(course);
  $('#dialog-prerequisite').textContent = course.prerequisites_exact || 'No prerequisite is stated in the published course description.';
  $('#dialog-boundary').textContent = course.section_guarantee_note || 'Course availability depends on student requests, staffing, scheduling, and published campus restrictions.';
  const grades = eligibleGrades(course);
  $('#placement-grade').innerHTML = grades.map(grade => `<option value="${grade}">Grade ${grade}</option>`).join('');
  const preferredGrade = record?.grade || (ACTIVE_GRADE && grades.includes(ACTIVE_GRADE) ? ACTIVE_GRADE : grades[0]);
  $('#placement-grade').value = String(preferredGrade);
  $('#placement-block').value = String(record?.block || 1);
  $('#placement-cycle').value = record?.cycles?.[0] || 'A';
  $('#placement-expected').value = typeof record?.expectedGrade === 'string' ? record.expectedGrade : 'B';
  updateDialogVariants(record ? { format: record.format, periods: record.periods } : null);
  $('#confirm-placement').textContent = record ? 'Update placement' : 'Add course';
  $('#remove-course-dialog').hidden = !record;
  const offGridRecord = record?.format === 'off-grid';
  $('#confirm-placement').disabled = offGridRecord;
  $('.form-help').textContent = offGridRecord ? 'Off-grid records can be removed from the plan and added again with new details.' : 'The engine checks eligibility and conflicts before changing the plan.';
  renderDialogRecommendation();
  $('#course-dialog').showModal();
}

function renderDialogRecommendation() {
  const node = $('#dialog-recommendation');
  if (!node || !state.activeCourse) return;
  const grade = Number($('#placement-grade').value || ACTIVE_GRADE || eligibleGrades(state.activeCourse)[0]);
  const path = pathwayStatus(state.activeCourse, grade, recommendationContext(grade));
  const missing = path.prerequisite?.missing || [];
  const reasons = path.reasons?.filter(reason => !/open placement/.test(reason)) || [];
  const statusClass = path.eligible && path.scheduleFit ? 'good' : path.eligible ? 'warn' : 'blocked';
  node.className = `dialog-recommendation ${statusClass}`;
  node.innerHTML = `<div><span>Recommendation check</span><strong>${esc(path.label)}</strong></div>${reasons.length ? `<ul>${reasons.map(reason => `<li>${esc(reason)}</li>`).join('')}</ul>` : ''}${missing.length ? `<p><b>Before selecting this course:</b> ${esc(missing.slice(0, 3).map(item => item.label).join(' '))}</p>` : path.eligible && path.scheduleFit ? `<p>${path.placementCount} schedule placement${path.placementCount === 1 ? '' : 's'} currently fit this Grade ${grade} plan.</p>` : '<p>Review timing and available schedule space before adding this course.</p>'}`;
}

function placementRequest() {
  const variants = placementVariants(state.activeCourse);
  const variant = variants[Number($('#placement-variant').value || 0)];
  const request = {
    grade: Number($('#placement-grade').value),
    expectedGrade: $('#placement-expected').value,
    status: state.profile.evaluationMode === 'earned' ? 'completed' : 'planned',
    passed: true,
    confirmed: variant.format !== 'off-grid' || false,
  };
  if (variant.format !== 'off-grid') {
    request.block = Number($('#placement-block').value);
    request.format = variant.format;
    request.periods = [...variant.periods];
    request.startMP = variant.periods[0];
    if (variant.format === 'ab') request.cycle = $('#placement-cycle').value;
  }
  return request;
}

function friendlyFailure(result, course) {
  const errors = [...new Set((result.errors || []).map(String))];
  const title = result.status === 'placement_conflict' ? 'That space is already occupied.' : result.status === 'invalid_placement' ? 'That placement is not available.' : 'A prerequisite is not yet satisfied.';
  showMessage(title, `<p><strong>${esc(course.course_name)}</strong> was not added. The existing plan was left unchanged.</p>${errors.length ? `<ul>${errors.map(error => `<li>${esc(error)}</li>`).join('')}</ul>` : '<p>Review the published prerequisite and try another course or placement.</p>'}`);
}

function requestFromCandidate(candidate, overrides = {}) {
  const request = {
    grade: candidate.grade,
    expectedGrade: overrides.expectedGrade || 'B',
    status: state.profile.evaluationMode === 'earned' ? 'completed' : 'planned',
    passed: true,
    confirmed: candidate.format !== 'off-grid',
    ...overrides,
  };
  if (candidate.format !== 'off-grid') {
    request.block = candidate.block;
    request.format = candidate.format;
    request.periods = [...candidate.periods];
    request.startMP = candidate.periods[0];
    if (candidate.format === 'ab') request.cycle = candidate.cycles[0];
  }
  return request;
}

function placementText(record) {
  if (record.format === 'off-grid') return `Grade ${record.grade}, off-grid`;
  const periods = record.periods.map(mp => `MP${mp}`).join('–');
  return `Grade ${record.grade}, Block ${record.block}, ${periods}${record.format === 'ab' ? `, ${record.cycles[0]} days` : ''}`;
}

function preferredCatalogGrade(course) {
  const filtered = ACTIVE_GRADE || ($('#grade-filter').value !== 'all' ? Number($('#grade-filter').value) : null);
  return filtered && eligibleGrades(course).includes(filtered) ? filtered : null;
}

function explainNoAutoPlacement(course, grades) {
  const rows = grades.map(grade => ({ grade, path: pathwayStatus(course, grade, recommendationContext(grade)) }));
  const prerequisite = rows.find(row => !row.path.eligible)?.path.prerequisite?.missing || [];
  const eligibleButFull = rows.some(row => row.path.eligible && !row.path.scheduleFit);
  const title = prerequisite.length ? 'A prerequisite is not yet satisfied.' : eligibleButFull ? 'No valid schedule space is open.' : 'This course cannot be auto-placed.';
  const guidance = prerequisite.length
    ? `<ul>${prerequisite.slice(0, 4).map(item => `<li>${esc(item.label)}</li>`).join('')}</ul>`
    : '<p>Try moving another course, choose a different grade, or use Details for a manual placement.</p>';
  showMessage(title, `<p><strong>${esc(course.course_name)}</strong> was not added. The existing plan was left unchanged.</p>${guidance}`);
}

function autoPlaceCourse(course, requestedGrade = null) {
  if (!course) return null;
  if (allRecords().some(record => String(record.courseCode) === String(course.course_number))) {
    showMessage('This course is already planned.', `<p><strong>${esc(course.course_name)}</strong> already appears in the four-year plan. Select its schedule tile to move or remove it.</p>`);
    return null;
  }
  const allowed = eligibleGrades(course);
  const grades = requestedGrade ? [Number(requestedGrade)] : (preferredCatalogGrade(course) ? [preferredCatalogGrade(course)] : allowed);
  const snapshot = state.planner.snapshot();
  let choice = null;
  for (const grade of grades) {
    if (!allowed.includes(grade)) continue;
    choice = findAutoPlacement(snapshot.plan, state.catalog, course.course_number, academicRecord(), { grade });
    if (choice) break;
  }
  if (!choice) { explainNoAutoPlacement(course, grades); return null; }
  const request = requestFromCandidate(choice.placement.candidate);
  const result = state.planner.addCourse(course.course_number, request);
  if (!result.ok) { friendlyFailure(result, course); return null; }
  persist(); renderAll();
  toast(`${course.course_name} auto-placed: ${placementText(result.record)}.`);
  return result;
}

function confirmPlacement() {
  const request = placementRequest();
  let result;
  try {
    result = state.editingId ? state.planner.moveCourse(state.editingId, request) : state.planner.addCourse(state.activeCourse.course_number, request);
  } catch (error) {
    showMessage('The change could not be evaluated.', `<p>${esc(error.message)}</p>`);
    return;
  }
  if (!result.ok) { friendlyFailure(result, state.activeCourse); return; }
  $('#course-dialog').close();
  toast(state.editingId ? 'Course placement updated.' : `${state.activeCourse.course_name} added to the plan.`);
  state.editingId = null;
  persist();
  renderAll();
}

let dragState = null;

function dropTargetFrom(node) {
  return {
    grade: Number(node.dataset.dropGrade),
    block: Number(node.dataset.dropBlock),
    mp: Number(node.dataset.dropMp),
    cycle: node.dataset.dropCycle,
  };
}

function dropRequestFor(course, target, existing = null) {
  let variants = placementVariants(course).filter(variant => variant.format !== 'off-grid' && variant.periods.includes(target.mp));
  if (existing) {
    const sameFormat = variants.filter(variant => variant.format === existing.format);
    if (sameFormat.length) variants = sameFormat;
  }
  // When a course permits either semester-daily or full-year A/B, a direct
  // drop defaults to the smaller daily footprint. The manual Details dialog
  // remains available when the student intentionally wants the A/B version.
  variants.sort((a, b) => a.periods.length - b.periods.length || a.periods[0] - b.periods[0]);
  const variant = variants[0];
  if (!variant) throw new RangeError(`This course cannot run in MP${target.mp}.`);
  const request = {
    grade: target.grade,
    block: target.block,
    format: variant.format,
    periods: [...variant.periods],
    startMP: variant.periods[0],
    expectedGrade: existing?.expectedGrade || 'B',
    status: existing?.status || (state.profile.evaluationMode === 'earned' ? 'completed' : 'planned'),
    passed: existing?.passed ?? true,
  };
  if (variant.format === 'ab') request.cycle = target.cycle;
  return request;
}

function previewDrop(targetNode) {
  if (!dragState) return { ok: false, errors: ['Choose a course first.'] };
  const snapshot = state.planner.snapshot();
  const existing = dragState.kind === 'record' ? snapshot.plan.placements.find(row => row.id === dragState.id) : null;
  const course = courseByCode(existing?.courseCode || dragState.code);
  if (!course) return { ok: false, errors: ['The dragged course could not be found.'] };
  if (!existing && allRecords().some(record => String(record.courseCode) === String(course.course_number))) {
    return { ok: false, course, errors: ['This course is already included in the plan.'] };
  }
  let request;
  try { request = dropRequestFor(course, dropTargetFrom(targetNode), existing); }
  catch (error) { return { ok: false, course, errors: [error.message] }; }
  const preview = createComprehensivePlanner({
    catalog: state.catalog,
    requirements: state.requirements,
    plan: snapshot.plan,
    academicRecord: academicRecord(),
    graduationProfile: graduationProfile(),
  });
  const result = existing ? preview.moveCourse(existing.id, request) : preview.addCourse(course.course_number, request);
  return { ...result, course, request, existing };
}

function clearDropFeedback() {
  $$('.grid-cell.drop-valid, .grid-cell.drop-invalid, .grid-cell.drop-active').forEach(node => node.classList.remove('drop-valid', 'drop-invalid', 'drop-active'));
}

function setDropStatus(message) {
  const node = $('#drop-status');
  if (node) node.textContent = message;
}

function dragStart(event) {
  const tile = event.target.closest('[data-record]');
  const card = event.target.closest('[data-drag-course]');
  if (!tile && !card) return;
  dragState = tile ? { kind: 'record', id: tile.dataset.record } : { kind: 'course', code: card.dataset.dragCourse };
  event.dataTransfer.effectAllowed = tile ? 'move' : 'copy';
  event.dataTransfer.setData('text/plain', tile ? tile.dataset.record : card.dataset.dragCourse);
  document.body.classList.add('is-dragging-course');
  const label = tile?.querySelector('strong')?.textContent || courseByCode(card?.dataset.dragCourse)?.course_name || 'Course';
  setDropStatus(`${label} selected. Drop it on an exact grade, block, marking-period, and A/B row.`);
}

function dragOver(event) {
  const zone = event.target.closest('[data-drop-zone]');
  if (!zone || !dragState) return;
  event.preventDefault();
  clearDropFeedback();
  const preview = previewDrop(zone);
  zone.classList.add('drop-active', preview.ok ? 'drop-valid' : 'drop-invalid');
  event.dataTransfer.dropEffect = preview.ok ? (dragState.kind === 'record' ? 'move' : 'copy') : 'none';
  const target = dropTargetFrom(zone);
  const label = `Grade ${target.grade}, Block ${target.block}, MP${target.mp}, ${target.cycle} row`;
  setDropStatus(preview.ok ? `Valid drop: ${label}.` : `Invalid drop at ${label}: ${(preview.errors || ['placement unavailable'])[0]}`);
}

function dragLeave(event) {
  const zone = event.target.closest('[data-drop-zone]');
  if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('drop-valid', 'drop-invalid', 'drop-active');
}

function dropCourse(event) {
  const zone = event.target.closest('[data-drop-zone]');
  if (!zone || !dragState) return;
  event.preventDefault();
  const preview = previewDrop(zone);
  clearDropFeedback();
  if (!preview.ok) {
    const errors = [...new Set((preview.errors || []).map(String))];
    showMessage('That drop is not valid.', `<p><strong>${esc(preview.course?.course_name || 'The course')}</strong> was not changed. The existing plan was left unchanged.</p><ul>${errors.map(error => `<li>${esc(error)}</li>`).join('')}</ul>`);
    finishDrag();
    return;
  }
  const result = preview.existing
    ? state.planner.moveCourse(preview.existing.id, preview.request)
    : state.planner.addCourse(preview.course.course_number, preview.request);
  if (!result.ok) { friendlyFailure(result, preview.course); finishDrag(); return; }
  persist(); renderAll();
  toast(`${preview.course.course_name} ${preview.existing ? 'moved to' : 'placed in'} ${placementText(result.record)}.`);
  finishDrag();
}

function finishDrag() {
  dragState = null;
  clearDropFeedback();
  document.body.classList.remove('is-dragging-course');
  setDropStatus('Drag courses to exact schedule cells, or use Auto-place and Details without dragging.');
}

function scheduleGrid(year, records) {
  let background = '';
  for (let block = 1; block <= 4; block++) {
    const row = (block - 1) * 2 + 1;
    background += `<div class="block-label" style="grid-column:1;grid-row:${row}/span 2"><span>Block</span><b>${block}</b></div>`;
    for (let cycleIndex = 0; cycleIndex < 2; cycleIndex++) {
      for (let mp = 1; mp <= 4; mp++) {
        const cycle = cycleIndex ? 'B' : 'A';
        background += `<div class="grid-cell ${cycleIndex ? 'cycle-b' : ''}" data-drop-zone data-drop-grade="${year}" data-drop-block="${block}" data-drop-mp="${mp}" data-drop-cycle="${cycle}" aria-label="Grade ${year}, Block ${block}, MP${mp}, ${cycle}-day drop target" style="grid-column:${mp + 1};grid-row:${row + cycleIndex}"></div>`;
      }
    }
  }
  const tiles = records.map(record => {
    const course = courseByCode(record.courseCode);
    const start = Math.min(...record.periods);
    const row = (record.block - 1) * 2 + 1 + (record.format === 'ab' && record.cycles[0] === 'B' ? 1 : 0);
    const rowSpan = record.format === 'daily' ? 2 : 1;
    return `<button type="button" class="course-tile ${record.format === 'ab' ? 'ab' : ''}" data-record="${esc(record.id)}" draggable="true" title="Drag to move or select to edit ${esc(course.course_name)}" style="grid-column:${start + 1}/span ${record.periods.length};grid-row:${row}/span ${rowSpan}"><small>#${esc(record.courseCode)} · ${record.format === 'ab' ? `${record.cycles[0]} days` : 'daily'}</small><strong>${esc(course.course_name)}</strong></button>`;
  }).join('');
  return `<div class="mp-header"><span>MP1</span><span>MP2</span><span>MP3</span><span>MP4</span></div><div class="schedule-grid">${background}${records.length ? tiles : '<div class="empty-year">Choose courses from the library to begin this year.</div>'}</div>`;
}

function renderSchedule() {
  const snapshot = state.planner.snapshot();
  const placements = snapshot.plan.placements;
  const visibleGrades = ACTIVE_GRADE ? [ACTIVE_GRADE] : [9, 10, 11, 12];
  $('#year-board').innerHTML = visibleGrades.map(grade => {
    const records = placements.filter(record => record.grade === grade).sort((a, b) => a.block - b.block || Math.min(...a.periods) - Math.min(...b.periods));
    const credits = records.reduce((sum, record) => sum + courseCredits(record), 0);
    return `<section class="year-card"><header class="year-head"><div><span>Year ${grade - 8}</span><h3>Grade ${grade}</h3></div><small>${records.length} course${records.length === 1 ? '' : 's'} · ${fmt(credits)} scheduled credits</small></header>${scheduleGrid(grade, records)}</section>`;
  }).join('');
  const offGrid = ACTIVE_GRADE ? snapshot.plan.offGrid.filter(record => Number(record.grade) === ACTIVE_GRADE) : snapshot.plan.offGrid;
  $('#off-grid-panel').hidden = !offGrid.length;
  $('#off-grid-list').innerHTML = offGrid.map(record => `<div class="off-grid-item"><div><strong>${esc(record.courseName)}</strong><br><span>Grade ${record.grade} · confirmation required before planned credit counts</span></div><button type="button" data-remove-record="${esc(record.id)}">Remove</button></div>`).join('');
  const summaryPlacements = ACTIVE_GRADE ? placements.filter(record => Number(record.grade) === ACTIVE_GRADE) : placements;
  const totalRecords = summaryPlacements.length + offGrid.length;
  const scheduled = [...summaryPlacements, ...offGrid].reduce((sum, record) => sum + courseCredits(record), 0);
  $('#plan-summary').textContent = totalRecords ? `${totalRecords} course${totalRecords === 1 ? '' : 's'} · ${fmt(scheduled)} catalog credits placed${ACTIVE_GRADE ? ` in Grade ${ACTIVE_GRADE}` : ''}.` : `No courses placed${ACTIVE_GRADE ? ` in Grade ${ACTIVE_GRADE}` : ''} yet.`;
}

function issueTitle(code) { return String(code || 'PLAN GUIDANCE').replaceAll('_', ' '); }
function renderDashboard() {
  const evaluation = state.planner.evaluate();
  const graduation = evaluation.graduation;
  const summary = buildCreditSummary(graduation);
  const total = summary.projectedCredits;
  const required = summary.minimumCredits;
  $('#credit-total').textContent = fmtCredit(total);
  $('#course-credit-total').textContent = fmtCredit(summary.scheduledCourseCredits);
  $('#sp9-credit-total').textContent = fmtCredit(summary.sp9Credits);
  $('#sp11-credit-total').textContent = fmtCredit(summary.sp11Credits);
  $('#credit-equation-total').textContent = fmtCredit(total);
  $('#credit-minimum').textContent = fmtCredit(required);
  $('#credit-additional').textContent = `+${fmtCredit(summary.additionalCredits)}`;
  $('#credit-remaining').textContent = fmtCredit(summary.remainingCredits);
  $('.credit-overview').dataset.creditStatus = summary.status;
  $('#credit-progress').style.width = `${clamp(total / required * 100, 0, 100)}%`;
  const progress = $('.progress-track');
  progress.setAttribute('aria-valuemax', String(required));
  progress.setAttribute('aria-valuenow', String(total));
  progress.setAttribute('aria-valuetext', `${fmtCredit(total)} projected credits; ${fmtCredit(required)} required`);
  $('#credit-caption').textContent = summary.status === 'under'
    ? `${fmtCredit(summary.remainingCredits)} credit${summary.remainingCredits === 1 ? '' : 's'} remain to reach the ${fmtCredit(required)}-credit graduation minimum.`
    : summary.status === 'exact'
      ? `This plan meets the ${fmtCredit(required)}-credit graduation minimum exactly.`
      : `This plan is ${fmtCredit(summary.additionalCredits)} credit${summary.additionalCredits === 1 ? '' : 's'} above the ${fmtCredit(required)}-credit graduation minimum.`;
  const outcome = evaluation.overallOutcome;
  const chip = $('#outcome-chip');
  chip.className = `outcome-chip ${outcome === 'SATISFIED' ? 'good' : outcome === 'REVIEW_REQUIRED' ? 'warn' : 'bad'}`;
  chip.querySelector('b').textContent = outcome.replaceAll('_', ' ');

  const rows = graduation.credits.categories;
  const met = rows.filter(row => row.remaining <= 0).length;
  $('#requirement-met-count').textContent = `${met} / ${rows.length} met`;
  $('#requirement-list').innerHTML = rows.map(row => {
    const percent = row.required ? clamp(row.counted / row.required * 100, 0, 100) : 100;
    return `<div class="requirement-row ${row.remaining <= 0 ? 'met' : ''}"><strong>${esc(row.category)}</strong><div class="mini-progress" title="${fmt(row.counted)} of ${fmt(row.required)}"><i style="width:${percent}%"></i></div><span>${fmt(row.counted)} / ${fmt(row.required)}</span></div>`;
  }).join('');

  const courseIssues = evaluation.coursePlan.results.filter(result => !result.ok).flatMap(result => (result.errors || []).map(message => ({ severity: 'error', code: `COURSE ${result.courseCode}`, message })));
  const ordered = [...courseIssues, ...graduation.issues].sort((a, b) => ({ error: 0, review: 1, warning: 2 }[a.severity] ?? 3) - ({ error: 0, review: 1, warning: 2 }[b.severity] ?? 3));
  $('#issue-count').textContent = `${ordered.length} item${ordered.length === 1 ? '' : 's'}`;
  $('#issue-list').innerHTML = ordered.length ? ordered.slice(0, 10).map(item => `<div class="issue-item ${esc(item.severity)}"><span class="issue-mark">${item.severity === 'error' ? '!' : item.severity === 'review' ? '?' : 'i'}</span><div><b>${esc(issueTitle(item.code))}</b>${esc(item.message)}</div></div>`).join('') + (ordered.length > 10 ? `<div class="issue-item warning"><span class="issue-mark">+</span><div><b>Additional guidance</b>${ordered.length - 10} more item${ordered.length - 10 === 1 ? '' : 's'} are included in the engine evaluation and exported plan.</div></div>` : '') : '<div class="issue-empty">✓ No issues remain in this evaluation mode.</div>';
}

function renderProfile() {
  $('#track-select').value = state.profile.diplomaTrack;
  $('#mode-select').value = state.profile.evaluationMode;
  $('#starting-math').value = state.profile.startingMath;
  $('#starting-grade').value = state.profile.startingGrade;
  $('#sp9').checked = state.profile.sp9;
  $('#sp11').checked = state.profile.sp11;
  $('#act158').checked = state.profile.act158;
  $('#mbit-confirm').checked = state.profile.mbitContinuous;
  $('#mbit-confirm-wrap').hidden = state.profile.diplomaTrack !== 'mbit';
}
function renderAll() { renderProfile(); renderCatalog(); renderSchedule(); renderDashboard(); }

function rebuildWithProfile() {
  const currentPlan = state.planner.snapshot().plan;
  createPlanner(currentPlan);
  persist();
  renderAll();
}

function removeRecord(recordId) {
  const record = allRecords().find(item => item.id === recordId);
  if (!record) return;
  const result = state.planner.removeCourse(recordId);
  if (result.ok) { toast(`${record.courseName} removed.`); persist(); renderAll(); }
}

function showMessage(title, html) {
  $('#message-title').textContent = title;
  $('#message-body').innerHTML = html;
  if (!$('#message-dialog').open) $('#message-dialog').showModal();
}
function toast(message) {
  const node = $('#toast'); node.textContent = message; node.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove('show'), 2600);
}

function safeExport() {
  const snapshot = state.planner.snapshot();
  return { schemaVersion: '1.2.1', shareVersion: SHARE_VERSION, savedAt: new Date().toISOString(), profile: { ...state.profile }, plan: snapshot.plan, evaluation: state.planner.evaluate() };
}
function persist() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ profile: state.profile, plan: state.planner.snapshot().plan })); } catch {} }
function restore() {
  let payload = null;
  const hash = location.hash.startsWith('#plan=') ? location.hash.slice(6) : '';
  if (hash) {
    try { payload = decodeShare(hash); toast('Shared plan loaded.'); } catch { toast('The shared plan could not be read.'); }
  }
  if (!payload) { try { payload = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch {} }
  if (payload?.profile) state.profile = { ...defaultProfile(), ...payload.profile };
  createPlanner(validPlan(payload?.plan) ? payload.plan : undefined);
}
function validPlan(plan) { return plan && Array.isArray(plan.placements) && Array.isArray(plan.offGrid) && plan.placements.length <= 128 && plan.offGrid.length <= 32; }
function encodeShare(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = ''; for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function decodeShare(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 50000) throw new Error('Invalid plan data.');
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '==='.slice((value.length + 3) % 4);
  const bytes = Uint8Array.from(atob(padded), character => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function sharePlan() {
  const payload = { profile: state.profile, plan: state.planner.snapshot().plan };
  const url = new URL(location.href); url.hash = `plan=${encodeShare(payload)}`;
  try { await navigator.clipboard.writeText(url.toString()); toast('Shareable plan link copied.'); }
  catch { window.prompt('Copy this plan link:', url.toString()); }
}

function savedPlans() {
  try {
    const rows = JSON.parse(localStorage.getItem(SAVED_PLANS_KEY) || '[]');
    return Array.isArray(rows) ? rows.filter(row => row && validPlan(row.plan)) : [];
  } catch { return []; }
}
function writeSavedPlans(rows) { localStorage.setItem(SAVED_PLANS_KEY, JSON.stringify(rows.slice(0, 20))); }
function renderSavedPlans() {
  const rows = savedPlans();
  $('#plan-name').value = state.profile.planName || 'My four-year plan';
  $('#saved-plan-list').innerHTML = rows.length ? rows.map(row => `
    <article class="saved-plan-row">
      <div><strong>${esc(row.name)}</strong><span>Updated ${esc(new Date(row.updatedAt).toLocaleString())}</span></div>
      <div><button type="button" data-load-plan="${esc(row.id)}">Open</button><button type="button" data-delete-plan="${esc(row.id)}">Delete</button></div>
    </article>`).join('') : '<p class="saved-plan-empty">No named plans saved in this browser yet.</p>';
}
function openSavedPlans() { renderSavedPlans(); $('#saved-plans-dialog').showModal(); }
function saveNamedPlan(name) {
  const trimmed = String(name || '').trim().slice(0, 60);
  if (!trimmed) return;
  const rows = savedPlans();
  const existing = rows.find(row => row.name.toLowerCase() === trimmed.toLowerCase());
  const saved = { id: existing?.id || (crypto.randomUUID?.() || String(Date.now())), name: trimmed, updatedAt: new Date().toISOString(), profile: { ...state.profile, planName: trimmed }, plan: state.planner.snapshot().plan };
  state.profile.planName = trimmed;
  const next = [saved, ...rows.filter(row => row.id !== saved.id)];
  writeSavedPlans(next); persist(); renderSavedPlans(); toast(`“${trimmed}” saved.`);
}
function loadNamedPlan(id) {
  const row = savedPlans().find(item => item.id === id);
  if (!row) return;
  state.profile = { ...defaultProfile(), ...(row.profile || {}), planName: row.name };
  createPlanner(row.plan); persist(); renderAll(); $('#saved-plans-dialog').close(); toast(`“${row.name}” opened.`);
}
function deleteNamedPlan(id) {
  const row = savedPlans().find(item => item.id === id);
  if (!row || !confirm(`Delete the saved plan “${row.name}”?`)) return;
  writeSavedPlans(savedPlans().filter(item => item.id !== id)); renderSavedPlans(); toast('Saved plan deleted.');
}

function printTiming(record) {
  if (record.format === 'off-grid' || record.block == null) return 'Off-grid';
  const periods = (record.periods || []).map(mp => `MP${mp}`).join('-');
  return `Block ${record.block}, ${periods}${record.format === 'ab' ? `, ${record.cycles?.[0] || 'A'} days` : ''}`;
}
function buildPdfSheet() {
  const snapshot = state.planner.snapshot();
  const evaluation = state.planner.evaluate();
  const all = [...snapshot.plan.placements, ...snapshot.plan.offGrid];
  const categories = evaluation.graduation.credits.categories;
  const guidance = [
    ...evaluation.coursePlan.results.filter(result => !result.ok).flatMap(result => result.errors || []),
    ...evaluation.graduation.issues.map(item => item.message),
  ];
  const gradePages = [9, 10, 11, 12].map(grade => {
    const rows = all.filter(record => Number(record.grade) === grade).sort((a, b) => (a.block || 9) - (b.block || 9) || Math.min(...(a.periods || [9])) - Math.min(...(b.periods || [9])));
    const credits = rows.reduce((sum, record) => sum + courseCredits(record), 0);
    return `<section class="pdf-page pdf-grade-page"><header><span>Class of 2031 four-year plan</span><b>Grade ${grade}</b></header><h2>Grade ${grade} course plan</h2><p class="pdf-page-meta">${rows.length} course${rows.length === 1 ? '' : 's'} · ${fmt(credits)} planned catalog credits</p>${rows.length ? `<table><thead><tr><th>Course</th><th>Code</th><th>Placement</th><th>Credit</th></tr></thead><tbody>${rows.map(record => { const course = courseByCode(record.courseCode); return `<tr><td><strong>${esc(course?.course_name || record.courseName)}</strong><small>${esc(course?.department || '')}</small></td><td>${esc(record.courseCode)}</td><td>${esc(printTiming(record))}</td><td>${fmt(courseCredits(record))}</td></tr>`; }).join('')}</tbody></table>` : '<div class="pdf-empty">No courses have been planned for this grade yet.</div>'}<footer>Planning guidance only - section availability and final scheduling are not guaranteed.</footer></section>`;
  }).join('');
  const required = evaluation.graduation.credits.totalRequired;
  const creditSummary = buildCreditSummary(evaluation.graduation);
  const generated = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' }).format(new Date());
  $('#pdf-sheet').innerHTML = `
    <section class="pdf-page pdf-cover">
      <img src="assets/w-logo.png" alt=""><p class="pdf-kicker">CB West · Class of 2031</p><h1>${esc(state.profile.planName || 'My four-year plan')}</h1><p>A student-friendly summary of planned courses, credit progress, and graduation checks.</p>
      <div class="pdf-cover-stats"><div><strong>${fmtCredit(creditSummary.projectedCredits)}</strong><span>projected credits</span></div><div><strong>${fmtCredit(required)}</strong><span>graduation minimum</span></div><div><strong>+${fmtCredit(creditSummary.additionalCredits)}</strong><span>additional credits</span></div></div>
      <dl><div><dt>Diploma track</dt><dd>${state.profile.diplomaTrack === 'mbit' ? 'MBIT / diploma' : 'Standard diploma'}</dd></div><div><dt>Evaluation</dt><dd>${state.profile.evaluationMode === 'earned' ? 'Earned / graduation ready' : 'Projected / on track'}</dd></div><div><dt>Planned courses</dt><dd>${all.length}</dd></div><div><dt>Generated</dt><dd>${esc(generated)}</dd></div></dl>
      <p class="pdf-disclaimer">This unofficial planning document applies the verified 2027-2028 curriculum rules. Review the plan with a school counselor. Course requests remain subject to prerequisites, approvals, enrollment, staffing, and the master schedule.</p>
    </section>
    ${gradePages}
    <section class="pdf-page pdf-audit-page"><header><span>Class of 2031 four-year plan</span><b>Graduation audit</b></header><h2>Credit and requirement summary</h2><div class="pdf-audit-total"><strong>${fmtCredit(creditSummary.projectedCredits)}</strong><span>projected credits</span><b>${fmtCredit(required)} minimum · +${fmtCredit(creditSummary.additionalCredits)} additional</b></div><div class="pdf-credit-equation"><span>${fmtCredit(creditSummary.scheduledCourseCredits)} scheduled courses</span><i>+</i><span>${fmtCredit(creditSummary.sp9Credits)} SP9</span><i>+</i><span>${fmtCredit(creditSummary.sp11Credits)} SP11</span><i>=</i><strong>${fmtCredit(creditSummary.projectedCredits)} projected</strong></div><p class="pdf-category-note">The rows below show graduation-category requirements. Counted values are capped at each category minimum, so they may not display credits above the overall minimum.</p><table><thead><tr><th>Requirement</th><th>Counted</th><th>Required</th><th>Status</th></tr></thead><tbody>${categories.map(row => `<tr><td>${esc(row.category)}</td><td>${fmt(row.counted)}</td><td>${fmt(row.required)}</td><td>${row.remaining <= 0 ? 'Met' : `${fmt(row.remaining)} remaining`}</td></tr>`).join('')}</tbody></table><div class="pdf-conditions"><span>SP9: ${state.profile.sp9 ? 'planned' : 'not marked'}</span><span>SP11: ${state.profile.sp11 ? 'planned' : 'not marked'}</span><span>Act 158: ${state.profile.act158 ? 'on track' : 'not marked'}</span></div>${guidance.length ? `<h3>Plan guidance</h3><ul>${guidance.slice(0, 8).map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : '<p class="pdf-good">No plan issues remain in the current evaluation.</p>'}<footer>Review category details and administrative conditions with a school counselor.</footer></section>`;
  return $('#pdf-sheet').innerHTML;
}
function exportPdf() {
  buildPdfSheet();
  document.body.classList.add('printing-plan');
  requestAnimationFrame(() => window.print());
  toast('Choose “Save as PDF” in the print window.');
}
async function importPlan(file) {
  try {
    const payload = JSON.parse(await file.text());
    const plan = payload.plan || payload;
    if (!validPlan(plan)) throw new Error('The file does not contain a supported planner snapshot.');
    state.profile = { ...defaultProfile(), ...(payload.profile || {}) };
    createPlanner(plan); persist(); renderAll(); toast('Plan imported.');
  } catch (error) { showMessage('The plan could not be imported.', `<p>${esc(error.message)}</p>`); }
}

async function autoAdd(code, grade) {
  const course = courseByCode(code); if (!course || !eligibleGrades(course).includes(grade) || !isAvailableAtWest(course)) return false;
  const variants = placementVariants(course);
  if (isOffGridCourse(course)) return state.planner.addCourse(code, { grade, status: 'planned', confirmed: true }).ok;
  for (const variant of variants) for (const block of [1, 2, 3, 4]) for (const cycle of variant.format === 'ab' ? ['A', 'B'] : [null]) {
    const request = { grade, block, format: variant.format, periods: variant.periods, startMP: variant.periods[0], expectedGrade: 'B', status: 'planned', passed: true };
    if (cycle) request.cycle = cycle;
    const result = state.planner.addCourse(code, request);
    if (result.ok) return true;
  }
  return false;
}
async function loadStarter() {
  state.profile = { ...defaultProfile(), sp9: true, sp11: true, act158: true };
  createPlanner();
  const courses = [
    [9, '0920'], [9, '2915'], [9, '3920'], [9, '1920'], [9, '9000'], [9, '7051'], [9, '8551'],
    [10, '0020'], [10, '2645'], [10, '3020'], [10, '1120'], [10, '7061'], [10, '5062'], [10, '5061'],
    [11, '0120'], [11, '2141'], [11, '3120'], [11, '1022'], [11, '7064'], [11, '5160'], [11, '9568'],
    [12, '0220'], [12, '2110'], [12, '1220'], [12, '6410'], [12, '8360'], [12, '2003'],
  ];
  let added = 0; for (const [grade, code] of courses) if (await autoAdd(code, grade)) added++;
  persist(); renderAll(); toast(`Starter plan loaded with ${added} verified placements.`);
}

function bindEvents() {
  $('#course-search').addEventListener('input', renderCatalog);
  $('#department-filter').addEventListener('change', renderCatalog);
  $('#grade-filter').addEventListener('change', renderCatalog);
  $('#pathway-filter').addEventListener('change', renderCatalog);
  $('#course-results').addEventListener('click', event => {
    const details = event.target.closest('[data-course-details]');
    const auto = event.target.closest('[data-course]');
    if (details) openCourseDialog(courseByCode(details.dataset.courseDetails));
    else if (auto) autoPlaceCourse(courseByCode(auto.dataset.course));
  });
  $('#course-results').addEventListener('dragstart', dragStart);
  // Do not rebuild the select on change: doing so resets a user's MP3–MP4
  // selection to the first (MP1–MP2) option before placement is submitted.
  $('#placement-variant').addEventListener('change', syncDialogVariantFields);
  $('#placement-grade').addEventListener('change', renderDialogRecommendation);
  $('#confirm-placement').addEventListener('click', confirmPlacement);
  $('#remove-course-dialog').addEventListener('click', () => { const recordId = state.editingId; $('#course-dialog').close(); state.editingId = null; if (recordId) removeRecord(recordId); });
  $('#year-board').addEventListener('click', event => { const tile = event.target.closest('[data-record]'); if (!tile) return; const record = state.planner.snapshot().plan.placements.find(item => item.id === tile.dataset.record); if (record) openCourseDialog(courseByCode(record.courseCode), record); });
  $('#year-board').addEventListener('dragstart', dragStart);
  $('#year-board').addEventListener('dragover', dragOver);
  $('#year-board').addEventListener('dragleave', dragLeave);
  $('#year-board').addEventListener('drop', dropCourse);
  document.addEventListener('dragend', finishDrag);
  $('#off-grid-list').addEventListener('click', event => { const button = event.target.closest('[data-remove-record]'); if (button) removeRecord(button.dataset.removeRecord); });
  $('#message-close').addEventListener('click', () => $('#message-dialog').close());
  $('#track-select').addEventListener('change', event => { state.profile.diplomaTrack = event.target.value; rebuildWithProfile(); });
  $('#mode-select').addEventListener('change', event => { state.profile.evaluationMode = event.target.value; rebuildWithProfile(); });
  $('#starting-math').addEventListener('change', event => { state.profile.startingMath = event.target.value; rebuildWithProfile(); });
  $('#starting-grade').addEventListener('change', event => { state.profile.startingGrade = event.target.value; rebuildWithProfile(); });
  for (const [selector, key] of [['#sp9', 'sp9'], ['#sp11', 'sp11'], ['#act158', 'act158'], ['#mbit-confirm', 'mbitContinuous']]) $(selector).addEventListener('change', event => { state.profile[key] = event.target.checked; rebuildWithProfile(); });
  $('#clear-plan').addEventListener('click', () => { if (!allRecords().length || confirm('Clear every course from this plan?')) { createPlanner(); persist(); renderAll(); toast('Plan cleared.'); } });
  $('#saved-plans').addEventListener('click', openSavedPlans);
  $('#saved-plans-close').addEventListener('click', () => $('#saved-plans-dialog').close());
  $('#save-plan-form').addEventListener('submit', event => { event.preventDefault(); saveNamedPlan($('#plan-name').value); });
  $('#saved-plan-list').addEventListener('click', event => {
    const load = event.target.closest('[data-load-plan]');
    const remove = event.target.closest('[data-delete-plan]');
    if (load) loadNamedPlan(load.dataset.loadPlan);
    if (remove) deleteNamedPlan(remove.dataset.deletePlan);
  });
  $('#share-plan').addEventListener('click', sharePlan);
  $('#export-plan').addEventListener('click', exportPdf);
  $('#import-plan').addEventListener('change', event => { const file = event.target.files?.[0]; if (file) importPlan(file); event.target.value = ''; });
  $('#print-plan').addEventListener('click', exportPdf);
  $('#load-starter').addEventListener('click', loadStarter);
  document.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#course-search').focus(); } });
  window.addEventListener('beforeprint', buildPdfSheet);
  window.addEventListener('afterprint', () => document.body.classList.remove('printing-plan'));
}

async function init() {
  try {
    await loadData(); populateDepartments(); configurePage(); restore(); bindEvents(); renderAll();
    window.PlannerApp = { state, renderAll, openCourseDialog, autoPlaceCourse, autoAdd, loadStarter, safeExport, buildPdfSheet, saveNamedPlan, loadNamedPlan, previewDrop };
  } catch (error) {
    document.body.innerHTML = `<main style="padding:4rem;color:#fff;background:#111;min-height:100vh;font-family:system-ui"><h1>Planner could not start.</h1><p>${esc(error.message)}</p><p>Serve this folder through a local or hosted web server so the curriculum files can load.</p></main>`;
    console.error(error);
  }
}
init();
