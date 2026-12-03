import { createComprehensivePlanner } from './engine/comprehensive-planner.mjs';
import { loadCatalog } from './engine/catalog-adapter.mjs';
import { placementVariants, isAvailableAtWest, isOffGridCourse, parseEligibleGrades } from './engine/placement-engine.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const STORAGE_KEY = 'cbwest-comprehensive-planner-v0.8';
const SHARE_VERSION = 1;
const state = { catalog: null, requirements: null, planner: null, editingId: null, activeCourse: null, profile: defaultProfile() };

function defaultProfile() {
  return {
    diplomaTrack: 'standard', evaluationMode: 'projected', startingMath: '', startingGrade: 'B',
    sp9: false, sp11: false, act158: false, mbitContinuous: false,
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

function renderCatalog() {
  const query = $('#course-search').value.trim().toLowerCase();
  const department = $('#department-filter').value;
  const grade = $('#grade-filter').value;
  const matching = state.catalog.courses.filter(course => {
    if (department !== 'all' && course.department !== department) return false;
    if (grade !== 'all' && !eligibleGrades(course).includes(Number(grade))) return false;
    const haystack = `${course.course_number} ${course.course_name} ${course.department}`.toLowerCase();
    return !query || haystack.includes(query);
  });
  $('#catalog-count').textContent = matching.length;
  const visible = matching.slice(0, 120);
  $('#course-results').innerHTML = visible.length ? visible.map(course => `
    <button class="course-card" type="button" data-course="${esc(course.course_number)}">
      <div><small>${esc(course.department)}${isAvailableAtWest(course) ? '' : ' · NOT AVAILABLE AT WEST'}</small><strong>${esc(course.course_name)}</strong><p>#${esc(course.course_number)} · ${esc(course.duration_label)} · ${fmt(course.credits)} credit${Number(course.credits) === 1 ? '' : 's'}</p></div>
      <span>${esc(course.eligible_grades)}</span>
    </button>`).join('') + (matching.length > visible.length ? `<p class="course-empty">Showing the first ${visible.length} results. Refine the search to narrow ${matching.length} matches.</p>` : '') : '<div class="course-empty">No courses match those filters.</div>';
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
  $('#placement-grade').value = String(record?.grade || grades[0]);
  $('#placement-block').value = String(record?.block || 1);
  $('#placement-cycle').value = record?.cycles?.[0] || 'A';
  $('#placement-expected').value = typeof record?.expectedGrade === 'string' ? record.expectedGrade : 'B';
  updateDialogVariants(record ? { format: record.format, periods: record.periods } : null);
  $('#confirm-placement').textContent = record ? 'Update placement' : 'Add course';
  $('#remove-course-dialog').hidden = !record;
  const offGridRecord = record?.format === 'off-grid';
  $('#confirm-placement').disabled = offGridRecord;
  $('.form-help').textContent = offGridRecord ? 'Off-grid records can be removed from the plan and added again with new details.' : 'The engine checks eligibility and conflicts before changing the plan.';
  $('#course-dialog').showModal();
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

function scheduleGrid(year, records) {
  let background = '';
  for (let block = 1; block <= 4; block++) {
    const row = (block - 1) * 2 + 1;
    background += `<div class="block-label" style="grid-column:1;grid-row:${row}/span 2"><span>Block</span><b>${block}</b></div>`;
    for (let cycleIndex = 0; cycleIndex < 2; cycleIndex++) {
      for (let mp = 1; mp <= 4; mp++) background += `<div class="grid-cell ${cycleIndex ? 'cycle-b' : ''}" style="grid-column:${mp + 1};grid-row:${row + cycleIndex}"></div>`;
    }
  }
  const tiles = records.map(record => {
    const course = courseByCode(record.courseCode);
    const start = Math.min(...record.periods);
    const row = (record.block - 1) * 2 + 1 + (record.format === 'ab' && record.cycles[0] === 'B' ? 1 : 0);
    const rowSpan = record.format === 'daily' ? 2 : 1;
    return `<button type="button" class="course-tile ${record.format === 'ab' ? 'ab' : ''}" data-record="${esc(record.id)}" title="Edit ${esc(course.course_name)}" style="grid-column:${start + 1}/span ${record.periods.length};grid-row:${row}/span ${rowSpan}"><small>#${esc(record.courseCode)} · ${record.format === 'ab' ? `${record.cycles[0]} days` : 'daily'}</small><strong>${esc(course.course_name)}</strong></button>`;
  }).join('');
  return `<div class="mp-header"><span>MP1</span><span>MP2</span><span>MP3</span><span>MP4</span></div><div class="schedule-grid">${background}${records.length ? tiles : '<div class="empty-year">Choose courses from the library to begin this year.</div>'}</div>`;
}

function renderSchedule() {
  const snapshot = state.planner.snapshot();
  const placements = snapshot.plan.placements;
  $('#year-board').innerHTML = [9, 10, 11, 12].map(grade => {
    const records = placements.filter(record => record.grade === grade).sort((a, b) => a.block - b.block || Math.min(...a.periods) - Math.min(...b.periods));
    const credits = records.reduce((sum, record) => sum + courseCredits(record), 0);
    return `<section class="year-card"><header class="year-head"><div><span>Year ${grade - 8}</span><h3>Grade ${grade}</h3></div><small>${records.length} course${records.length === 1 ? '' : 's'} · ${fmt(credits)} scheduled credits</small></header>${scheduleGrid(grade, records)}</section>`;
  }).join('');
  const offGrid = snapshot.plan.offGrid;
  $('#off-grid-panel').hidden = !offGrid.length;
  $('#off-grid-list').innerHTML = offGrid.map(record => `<div class="off-grid-item"><div><strong>${esc(record.courseName)}</strong><br><span>Grade ${record.grade} · confirmation required before planned credit counts</span></div><button type="button" data-remove-record="${esc(record.id)}">Remove</button></div>`).join('');
  const totalRecords = placements.length + offGrid.length;
  const scheduled = [...placements, ...offGrid].reduce((sum, record) => sum + courseCredits(record), 0);
  $('#plan-summary').textContent = totalRecords ? `${totalRecords} course${totalRecords === 1 ? '' : 's'} · ${fmt(scheduled)} catalog credits placed.` : 'No courses placed yet.';
}

function issueTitle(code) { return String(code || 'PLAN GUIDANCE').replaceAll('_', ' '); }
function renderDashboard() {
  const evaluation = state.planner.evaluate();
  const graduation = evaluation.graduation;
  const total = graduation.credits.totalCounted;
  const required = graduation.credits.totalRequired;
  $('#credit-total').textContent = fmt(total);
  $('#credit-progress').style.width = `${clamp(total / required * 100, 0, 100)}%`;
  $('.progress-track').setAttribute('aria-valuenow', String(total));
  const remaining = graduation.credits.totalRemaining;
  $('#credit-caption').textContent = remaining > 0 ? `${fmt(remaining)} total credit${remaining === 1 ? '' : 's'} remain in this ${graduation.evaluationMode} audit.` : 'The overall credit total is satisfied; review category and condition checks.';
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
  return { schemaVersion: '0.8.1', shareVersion: SHARE_VERSION, savedAt: new Date().toISOString(), profile: { ...state.profile }, plan: snapshot.plan, evaluation: state.planner.evaluate() };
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
function downloadExport() {
  const blob = new Blob([JSON.stringify(safeExport(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'CB-West-Class-of-2031-Four-Year-Plan.json'; anchor.click(); URL.revokeObjectURL(url); toast('Plan export downloaded.');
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
  $('#course-results').addEventListener('click', event => { const button = event.target.closest('[data-course]'); if (button) openCourseDialog(courseByCode(button.dataset.course)); });
  // Do not rebuild the select on change: doing so resets a user's MP3–MP4
  // selection to the first (MP1–MP2) option before placement is submitted.
  $('#placement-variant').addEventListener('change', syncDialogVariantFields);
  $('#confirm-placement').addEventListener('click', confirmPlacement);
  $('#remove-course-dialog').addEventListener('click', () => { const recordId = state.editingId; $('#course-dialog').close(); state.editingId = null; if (recordId) removeRecord(recordId); });
  $('#year-board').addEventListener('click', event => { const tile = event.target.closest('[data-record]'); if (!tile) return; const record = state.planner.snapshot().plan.placements.find(item => item.id === tile.dataset.record); if (record) openCourseDialog(courseByCode(record.courseCode), record); });
  $('#off-grid-list').addEventListener('click', event => { const button = event.target.closest('[data-remove-record]'); if (button) removeRecord(button.dataset.removeRecord); });
  $('#message-close').addEventListener('click', () => $('#message-dialog').close());
  $('#track-select').addEventListener('change', event => { state.profile.diplomaTrack = event.target.value; rebuildWithProfile(); });
  $('#mode-select').addEventListener('change', event => { state.profile.evaluationMode = event.target.value; rebuildWithProfile(); });
  $('#starting-math').addEventListener('change', event => { state.profile.startingMath = event.target.value; rebuildWithProfile(); });
  $('#starting-grade').addEventListener('change', event => { state.profile.startingGrade = event.target.value; rebuildWithProfile(); });
  for (const [selector, key] of [['#sp9', 'sp9'], ['#sp11', 'sp11'], ['#act158', 'act158'], ['#mbit-confirm', 'mbitContinuous']]) $(selector).addEventListener('change', event => { state.profile[key] = event.target.checked; rebuildWithProfile(); });
  $('#clear-plan').addEventListener('click', () => { if (!allRecords().length || confirm('Clear every course from this plan?')) { createPlanner(); persist(); renderAll(); toast('Plan cleared.'); } });
  $('#share-plan').addEventListener('click', sharePlan);
  $('#export-plan').addEventListener('click', downloadExport);
  $('#import-plan').addEventListener('change', event => { const file = event.target.files?.[0]; if (file) importPlan(file); event.target.value = ''; });
  $('#print-plan').addEventListener('click', () => window.print());
  $('#load-starter').addEventListener('click', loadStarter);
  document.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#course-search').focus(); } });
}

async function init() {
  try {
    await loadData(); populateDepartments(); restore(); bindEvents(); renderAll();
    window.PlannerApp = { state, renderAll, openCourseDialog, autoAdd, loadStarter, safeExport };
  } catch (error) {
    document.body.innerHTML = `<main style="padding:4rem;color:#fff;background:#111;min-height:100vh;font-family:system-ui"><h1>Planner could not start.</h1><p>${esc(error.message)}</p><p>Serve this folder through a local or hosted web server so the curriculum files can load.</p></main>`;
    console.error(error);
  }
}
init();
