// CB West four-block / four-marking-period placement engine.
export const GRADES = Object.freeze([9, 10, 11, 12]);
export const BLOCKS = Object.freeze([1, 2, 3, 4]);
export const MARKING_PERIODS = Object.freeze([1, 2, 3, 4]);
export const CYCLES = Object.freeze(['A', 'B']);

function asCode(value) { return String(value ?? '').trim(); }
function asNumber(value, name) {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new TypeError(`${name} must be an integer.`);
  return n;
}
function uniqueSortedPeriods(values) {
  return [...new Set(values.map(value => asNumber(value, 'marking period')))].sort((a, b) => a - b);
}
function samePeriods(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
function overlaps(a, b) { return a.some(value => b.includes(value)); }
function normalizedCycle(value) {
  if (value == null || value === '') return null;
  const cycle = String(value).trim().toUpperCase();
  if (!CYCLES.includes(cycle)) throw new RangeError('cycle must be A or B.');
  return cycle;
}
function normalizedFormat(value) {
  if (value == null || value === '') return null;
  const format = String(value).trim().toLowerCase();
  if (!['daily', 'ab'].includes(format)) throw new RangeError('format must be daily or ab.');
  return format;
}

export function parseEligibleGrades(raw) {
  return String(raw ?? '').split(',').map(value => Number(value.trim())).filter(value => GRADES.includes(value));
}

export function isAvailableAtWest(course) {
  return !String(course?.cb_west_availability ?? '').trim().toLowerCase().startsWith('no');
}

export function isOffGridCourse(course) {
  const pattern = String(course?.instructional_pattern ?? '').toLowerCase();
  const periods = String(course?.permitted_marking_periods ?? '').toLowerCase();
  return pattern.includes('travel/off-calendar') || pattern.includes('outside normal course load') || periods.includes('outside mp grid') || periods.includes('outside normal block load');
}

function variantsFromCourse(course) {
  const pattern = String(course?.instructional_pattern ?? '');
  const rule = String(course?.permitted_marking_periods ?? '');
  if (isOffGridCourse(course)) return [{ id: 'off-grid', format: 'off-grid', periods: [], cycles: [] }];

  if (pattern.includes('Choice: semester daily or full-year A/B')) {
    return [
      { id: 'semester-daily-fall', format: 'daily', periods: [1, 2], cycles: ['A', 'B'] },
      { id: 'semester-daily-spring', format: 'daily', periods: [3, 4], cycles: ['A', 'B'] },
      { id: 'full-year-ab', format: 'ab', periods: [1, 2, 3, 4], cycles: null },
    ];
  }

  let periodSets;
  if (rule.includes('Any single MP')) periodSets = [[1], [2], [3], [4]];
  else if (rule.includes('MP1-MP2 or MP3-MP4')) periodSets = [[1, 2], [3, 4]];
  else if (rule.includes('MP1-MP4')) periodSets = [[1, 2, 3, 4]];
  else if (rule.includes('MP1-MP3')) periodSets = [[1, 2, 3]];
  else if (rule.includes('MP2-MP4')) periodSets = [[2, 3, 4]];
  else if (rule.includes('MP1-MP2')) periodSets = [[1, 2]];
  else if (rule.includes('MP3-MP4')) periodSets = [[3, 4]];
  else throw new Error(`Unsupported permitted-marking-period rule for ${course?.course_number}: ${rule}`);

  const ab = pattern.includes('A/B alternating-day') || rule.includes('(A/B)');
  return periodSets.map((periods, index) => ({
    id: `${ab ? 'ab' : 'daily'}-${periods.join('')}-${index + 1}`,
    format: ab ? 'ab' : 'daily',
    periods,
    cycles: ab ? null : ['A', 'B'],
  }));
}

export function placementVariants(course) {
  return variantsFromCourse(course).map(value => ({ ...value, periods: [...value.periods], cycles: value.cycles ? [...value.cycles] : null }));
}

function requestedVariant(course, request = {}) {
  const variants = variantsFromCourse(course);
  if (variants[0]?.format === 'off-grid') return variants[0];
  const format = normalizedFormat(request.format);
  const requestedPeriods = request.periods == null ? null : uniqueSortedPeriods(request.periods);
  const startMP = request.startMP == null ? null : asNumber(request.startMP, 'startMP');
  const matches = variants.filter(variant =>
    (!format || variant.format === format) &&
    (!requestedPeriods || samePeriods(variant.periods, requestedPeriods)) &&
    (startMP == null || variant.periods[0] === startMP)
  );
  if (matches.length === 0) {
    const allowed = variants.map(v => `${v.format}:${v.periods.join('-')}`).join(', ');
    throw new RangeError(`Requested placement is not permitted for ${course.course_number}. Allowed variants: ${allowed}.`);
  }
  return matches[0];
}

export function normalizePlacement(course, request = {}) {
  if (!course) throw new TypeError('course is required.');
  const courseCode = asCode(course.course_number);
  const grade = asNumber(request.grade, 'grade');
  if (!GRADES.includes(grade)) throw new RangeError('grade must be 9, 10, 11, or 12.');
  const allowedGrades = parseEligibleGrades(course.eligible_grades);
  if (!allowedGrades.includes(grade)) throw new RangeError(`${courseCode} is not eligible for grade ${grade}.`);
  if (!isAvailableAtWest(course)) throw new RangeError(`${courseCode} is not available at CB West.`);

  const variant = requestedVariant(course, request);
  if (variant.format === 'off-grid') {
    return {
      id: request.id ?? `${courseCode}-${grade}-off-grid`, courseCode, courseName: course.course_name,
      grade, block: null, periods: [], cycles: [], format: 'off-grid', expectedGrade: request.expectedGrade ?? null,
    };
  }

  const block = asNumber(request.block, 'block');
  if (!BLOCKS.includes(block)) throw new RangeError('block must be 1, 2, 3, or 4.');
  // Normalized placement records store `cycles`, while new UI requests use
  // `cycle`. Accept either shape so B-day records remain B-day records when
  // they are revalidated, ranked, moved, or restored from a saved plan.
  const storedCycle = variant.format === 'ab' ? request.cycles?.[0] : null;
  const cycle = normalizedCycle(request.cycle ?? storedCycle);
  if (variant.format === 'daily' && cycle) throw new RangeError('A daily course occupies both cycles; do not supply cycle.');
  const cycles = variant.format === 'daily' ? ['A', 'B'] : [cycle ?? 'A'];
  return {
    id: request.id ?? `${courseCode}-${grade}-B${block}-${variant.periods.join('')}-${cycles.join('')}`,
    courseCode, courseName: course.course_name, grade, block, periods: [...variant.periods], cycles,
    format: variant.format, expectedGrade: request.expectedGrade ?? null,
  };
}

export function findConflicts(placements = [], candidate) {
  if (!candidate || candidate.format === 'off-grid') return [];
  return placements.filter(existing =>
    existing.format !== 'off-grid' && existing.grade === candidate.grade && existing.block === candidate.block &&
    overlaps(existing.periods, candidate.periods) && overlaps(existing.cycles, candidate.cycles)
  );
}

export function assessPlacement(placements = [], course, request = {}) {
  try {
    const candidate = normalizePlacement(course, request);
    const conflicts = findConflicts(placements, candidate);
    if (conflicts.length) {
      return { ok: false, status: 'placement_conflict', candidate, conflicts, errors: conflicts.map(item => `Conflicts with ${item.courseCode} in grade ${item.grade}, block ${item.block}, MP${item.periods.join('-MP')}.`) };
    }
    return { ok: true, status: 'placeable', candidate, conflicts: [], errors: [] };
  } catch (error) {
    return { ok: false, status: 'invalid_placement', candidate: null, conflicts: [], errors: [error.message] };
  }
}

export function availablePlacements(placements = [], course, request = {}) {
  if (!course || isOffGridCourse(course)) return [];
  const grade = asNumber(request.grade, 'grade');
  const formats = normalizedFormat(request.format);
  const variants = variantsFromCourse(course).filter(variant => !formats || variant.format === formats);
  const blocks = request.block == null ? BLOCKS : [asNumber(request.block, 'block')];
  const cyclesFor = variant => variant.format === 'daily' ? [null] : (request.cycle ? [normalizedCycle(request.cycle)] : CYCLES);
  const results = [];
  for (const variant of variants) {
    for (const block of blocks) {
      for (const cycle of cyclesFor(variant)) {
        const assessed = assessPlacement(placements, course, { ...request, grade, block, periods: variant.periods, format: variant.format, cycle });
        if (assessed.ok) results.push(assessed.candidate);
      }
    }
  }
  return results;
}

export function addPlacement(placements = [], course, request = {}) {
  const assessed = assessPlacement(placements, course, request);
  return assessed.ok ? { ...assessed, placements: [...placements, assessed.candidate] } : { ...assessed, placements: [...placements] };
}

export function removePlacement(placements = [], placementId) {
  return placements.filter(item => item.id !== placementId);
}

export function movePlacement(placements = [], placementId, course, request = {}) {
  const existing = placements.find(item => item.id === placementId);
  if (!existing) return { ok: false, status: 'not_found', placements: [...placements], errors: [`Placement ${placementId} was not found.`] };
  const without = placements.filter(item => item.id !== placementId);
  const assessed = assessPlacement(without, course, { ...existing, ...request, id: placementId });
  return assessed.ok ? { ...assessed, placements: [...without, assessed.candidate] } : { ...assessed, placements: [...placements] };
}

export function occupiedCells(placements = []) {
  return placements.flatMap(item => item.format === 'off-grid' ? [] : item.periods.flatMap(mp => item.cycles.map(cycle => ({ grade: item.grade, block: item.block, mp, cycle, courseCode: item.courseCode, placementId: item.id }))));
}
