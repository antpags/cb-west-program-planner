import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCatalog } from '../engine/catalog-adapter.mjs';
import { createComprehensivePlanner } from '../engine/comprehensive-planner.mjs';
import { findAutoPlacement } from '../engine/integrated-planner.mjs';

const catalog = loadCatalog(JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')));
const requirements = JSON.parse(fs.readFileSync(new URL('../data/requirements.json', import.meta.url), 'utf8'));
const emptyStudent = { completedCourses: [], currentCourses: [], evidence: [], acknowledgments: [] };

function planner(academicRecord = emptyStudent) {
  return createComprehensivePlanner({
    catalog,
    requirements,
    academicRecord,
    graduationProfile: { diplomaTrack: 'standard', evaluationMode: 'projected' },
  });
}

function requestFrom(choice) {
  const candidate = choice.placement.candidate;
  return {
    grade: candidate.grade,
    block: candidate.block,
    format: candidate.format,
    periods: candidate.periods,
    startMP: candidate.periods[0],
    ...(candidate.format === 'ab' ? { cycle: candidate.cycles[0] } : {}),
    expectedGrade: 'B', status: 'planned', passed: true,
  };
}

for (const grade of [9, 10, 11, 12]) {
  test(`Grade ${grade}: auto-placement chooses a valid deterministic first slot`, () => {
    const p = planner();
    const choice = findAutoPlacement(p.snapshot().plan, catalog, '8551', emptyStudent, { grade });
    assert.ok(choice);
    assert.equal(choice.ok, true);
    assert.equal(choice.placement.candidate.grade, grade);
    assert.equal(choice.placement.candidate.block, 1);
    assert.deepEqual(choice.placement.candidate.periods, [1, 2]);
  });
}

test('semester courses pack MP1-MP2 and MP3-MP4 into one block', () => {
  const p = planner();
  const fall = findAutoPlacement(p.snapshot().plan, catalog, '8551', emptyStudent, { grade: 10 });
  assert.equal(p.addCourse('8551', requestFrom(fall)).ok, true);
  const spring = findAutoPlacement(p.snapshot().plan, catalog, '8361', emptyStudent, { grade: 10 });
  assert.equal(spring.placement.candidate.block, 1);
  assert.deepEqual(spring.placement.candidate.periods, [3, 4]);
  assert.equal(p.addCourse('8361', requestFrom(spring)).ok, true);
});

test('single-MP courses fill a partial block before opening another block', () => {
  const p = planner();
  const first = findAutoPlacement(p.snapshot().plan, catalog, '9000', emptyStudent, { grade: 9 });
  assert.equal(p.addCourse('9000', requestFrom(first)).ok, true);
  const second = findAutoPlacement(p.snapshot().plan, catalog, '8360', emptyStudent, { grade: 9 });
  assert.equal(second.placement.candidate.block, 1);
  assert.deepEqual(second.placement.candidate.periods, [2]);
});

test('A/B auto-placement combines A and B cycles in the same block and semester', () => {
  const p = planner();
  const a = findAutoPlacement(p.snapshot().plan, catalog, '8667', emptyStudent, { grade: 11 });
  assert.equal(a.placement.candidate.cycles[0], 'A');
  assert.equal(p.addCourse('8667', requestFrom(a)).ok, true);
  const b = findAutoPlacement(p.snapshot().plan, catalog, '8630', emptyStudent, { grade: 11 });
  assert.equal(b.placement.candidate.block, 1);
  assert.deepEqual(b.placement.candidate.periods, [1, 2]);
  assert.equal(b.placement.candidate.cycles[0], 'B');
});

test('grade restrictions remain enforced during auto-placement', () => {
  const p = planner();
  assert.equal(findAutoPlacement(p.snapshot().plan, catalog, '9000', emptyStudent, { grade: 10 }), null);
});

test('AP Calculus AB and BC retain the special MP2-MP4 placement rule', () => {
  const abStudent = {
    ...emptyStudent,
    completedCourses: [{ courseCode: '2111', course_code: '2111', courseName: 'Honors Precalculus/Trig', gradeLevel: 10, finalLetter: 'B', department: 'Mathematics', isImmediatelyPrecedingCore: true }],
  };
  const ab = findAutoPlacement(planner(abStudent).snapshot().plan, catalog, '2102', abStudent, { grade: 11 });
  assert.ok(ab);
  assert.deepEqual(ab.placement.candidate.periods, [2, 3, 4]);

  const bcStudent = {
    ...emptyStudent,
    completedCourses: [{ courseCode: '2102', course_code: '2102', courseName: 'Advanced Placement Calculus AB', gradeLevel: 11, finalLetter: 'B', department: 'Mathematics', isImmediatelyPrecedingCore: true }],
  };
  const bc = findAutoPlacement(planner(bcStudent).snapshot().plan, catalog, '2200', bcStudent, { grade: 12 });
  assert.ok(bc);
  assert.deepEqual(bc.placement.candidate.periods, [2, 3, 4]);
});
