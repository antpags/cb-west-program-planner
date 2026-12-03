import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCatalog } from '../engine/catalog-adapter.mjs';
import { createComprehensivePlanner } from '../engine/comprehensive-planner.mjs';
import { placementVariants } from '../engine/placement-engine.mjs';

const catalog = loadCatalog(JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')));
const requirements = JSON.parse(fs.readFileSync(new URL('../data/requirements.json', import.meta.url), 'utf8'));

function makePlanner() {
  return createComprehensivePlanner({
    catalog,
    requirements,
    academicRecord: { completedCourses: [], currentCourses: [], evidence: [], acknowledgments: [] },
    graduationProfile: { diplomaTrack: 'standard', evaluationMode: 'projected' },
  });
}

function request(grade, periods, block = 1) {
  return {
    grade,
    block,
    format: 'daily',
    periods,
    startMP: periods[0],
    expectedGrade: 'B',
    status: 'planned',
    passed: true,
  };
}

test('every catalog course marked MP1-MP2 or MP3-MP4 exposes both semester variants', () => {
  const semesterCourses = catalog.courses.filter(course => String(course.permitted_marking_periods).includes('MP1-MP2 or MP3-MP4'));
  assert.ok(semesterCourses.length > 0);
  for (const course of semesterCourses) {
    const periods = placementVariants(course).map(variant => variant.periods.join(','));
    assert.ok(periods.includes('1,2'), `${course.course_number} is missing MP1-MP2`);
    assert.ok(periods.includes('3,4'), `${course.course_number} is missing MP3-MP4`);
  }
});

for (const grade of [9, 10, 11, 12]) {
  test(`grade ${grade}: two eligible 18-week courses can share one block across both semesters`, () => {
    const planner = makePlanner();
    const fall = planner.addCourse('8551', request(grade, [1, 2]));
    assert.equal(fall.ok, true, fall.errors?.join('; '));
    const spring = planner.addCourse('8361', request(grade, [3, 4]));
    assert.equal(spring.ok, true, spring.errors?.join('; '));

    const placements = planner.snapshot().plan.placements;
    assert.deepEqual(placements.map(row => row.periods), [[1, 2], [3, 4]]);
    assert.equal(planner.evaluate().graduation.credits.totalCounted, 2);
  });
}

test('same-semester collision remains transactional', () => {
  const planner = makePlanner();
  assert.equal(planner.addCourse('8551', request(10, [1, 2])).ok, true);
  const before = planner.snapshot().plan;
  const conflict = planner.addCourse('8361', request(10, [1, 2]));
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 'placement_conflict');
  assert.deepEqual(planner.snapshot().plan, before);
});

test('prerequisite rejection remains transactional, while chronological same-year sequencing works', () => {
  const blockedPlanner = makePlanner();
  const before = blockedPlanner.snapshot().plan;
  const blocked = blockedPlanner.addCourse('8362', request(9, [3, 4]));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 'blocked');
  assert.deepEqual(blockedPlanner.snapshot().plan, before);

  const sequencedPlanner = makePlanner();
  assert.equal(sequencedPlanner.addCourse('8361', request(9, [1, 2])).ok, true);
  const continuation = sequencedPlanner.addCourse('8362', request(9, [3, 4]));
  assert.equal(continuation.ok, true, continuation.errors?.join('; '));
  assert.deepEqual(sequencedPlanner.snapshot().plan.placements.map(row => row.courseCode), ['8361', '8362']);
});

test('moving an 18-week course from MP1-MP2 to MP3-MP4 preserves credit totals', () => {
  const planner = makePlanner();
  const added = planner.addCourse('8551', request(12, [1, 2]));
  assert.equal(added.ok, true);
  const creditsBefore = planner.evaluate().graduation.credits.totalCounted;
  const moved = planner.moveCourse(added.record.id, request(12, [3, 4], 2));
  assert.equal(moved.ok, true, moved.errors?.join('; '));
  assert.deepEqual(moved.record.periods, [3, 4]);
  assert.equal(moved.record.block, 2);
  assert.equal(planner.evaluate().graduation.credits.totalCounted, creditsBefore);
});
