# CB West Comprehensive Planner Engine v0.7

This release integrates the Class of 2031 **course-placement**, **prerequisite**, and **graduation-requirements** validators into one transactional planning engine.

It uses the verified 219-course curriculum database and keeps the Mathematics Pathways website unchanged.

## What integration means

A single `ComprehensivePlannerEngine` instance now:

1. Checks grade eligibility and published prerequisite routes.
2. Checks four-block, four-marking-period, A/B, duration, and occupancy rules.
3. Adds or moves the course only when both checks succeed.
4. Immediately recalculates projected or earned graduation progress.
5. Returns one evaluation containing course-plan validity, category credits, annual English/Social Studies coverage, Success Plan, Act 158, and the overall outcome.

A failed add or move is transactional: it does not alter the plan or graduation totals.

## Key APIs

```js
import fs from 'node:fs';
import {
  loadCatalog,
  createComprehensivePlanner,
} from './index.mjs';

const catalog = loadCatalog('./curriculum-v1.8-prerequisite-rules.json');
const requirements = JSON.parse(
  fs.readFileSync('./config/graduation-requirements-class-2031.json', 'utf8')
);

const planner = createComprehensivePlanner({
  catalog,
  requirements,
  academicRecord: {
    completedCourses: [],
    currentCourses: [],
    evidence: [],
    acknowledgments: [],
  },
  graduationProfile: {
    diplomaTrack: 'standard',
    evaluationMode: 'projected',
    successPlan: {},
    act158: {},
  },
});

const add = planner.addCourse('9000', {
  grade: 9,
  block: 1,
  startMP: 1,
  status: 'planned',
});

console.log(add.evaluation.overallOutcome);
console.log(add.evaluation.graduation.credits.categories);
```

### `ComprehensivePlannerEngine`

- `addCourse(courseCode, request)` — validates prerequisite and placement, commits only on success, then recalculates graduation progress.
- `moveCourse(recordId, request)` — preserves status/credit metadata, validates the new slot, and commits only on success.
- `removeCourse(recordId)` — removes an on-grid or off-grid record and recalculates graduation progress.
- `updateCourseProgress(recordId, progress)` — updates planned/completed/earned/failed status and related credit metadata without changing the schedule.
- `updateAcademicRecord(patch)` — updates completed courses, evidence, recommendations, acknowledgments, and other prerequisite inputs.
- `updateGraduationProfile(patch)` — updates diploma track, Success Plan, Act 158, MBIT, or early-graduation inputs.
- `validateCoursePlan()` — audits every scheduled and off-grid record.
- `validateGraduation(options)` — runs projected or earned graduation validation.
- `evaluate(options)` — returns the unified result.
- `snapshot()` — returns a serializable plan, student profile, academic record, and normalized course instances.

### Pure functions

- `validateComprehensivePlan(...)` — validates an existing plan without creating a stateful engine.
- `toGraduationPlan(plan, profile)` — converts placement-engine records to graduation-validator course instances.
- `findAutoPlacement(...)` — returns the best prerequisite-safe open placement, packing compatible semester or A/B partners before opening another block.

## Unified outcome rules

- `INVALID_COURSE_PLAN` — at least one placement, conflict, grade-eligibility, or prerequisite check fails.
- `NOT_SATISFIED` — the course plan is valid but graduation requirements are incomplete.
- `REVIEW_REQUIRED` — academic scheduling is valid and no graduation error remains, but a documented approval or review input is still required.
- `SATISFIED` — both the plan and the selected graduation evaluation mode pass.

`canGraduateNow` can be true only in earned mode and only when both the course plan and graduation validator pass.

## Important adapter corrections in v0.7

The integration adapter now supports the actual v0.5 placement schema:

- `courseCode` maps to the graduation validator's `courseNumber`.
- `grade` maps to `gradeLevel`.
- On-grid and off-grid records are merged without double-counting canonical snapshots.
- Confirmed off-grid courses can count in projected mode.
- A completed off-grid Boolean `creditAwarded` flag is converted to the numeric catalog credit value.
- Course status and approved credit metadata survive course moves.

## Curriculum and rule coverage

- Curriculum records: **219**
- Verified machine-readable prerequisite rules: **136**
- Courses with no published prerequisite: **80**
- Separately handled off-grid source records: **3**
- Enabled on-grid courses: **209**
- Enabled off-grid courses: **4** (the three travel/study-abroad records plus asynchronous Gifted Independent Study)
- CB West exclusions: **6**
- Normalized real-catalog placement variants: **545**
- Unmapped configurations: **0**
- Graduation-category source labels: **22**

## Testing

Run:

```bash
npm test
```

The full command runs structural prerequisite validation, prerequisite behavior tests, placement tests, eligibility/placement integration tests, all 545 real-catalog variants, graduation-validator tests, adapter tests, and the new three-engine integration suite.

Additional commands:

```bash
npm run test:comprehensive
npm run audit
npm run example
```

## Package contents

- `comprehensive-planner.mjs` — unified transactional engine
- `index.mjs` — public exports
- `integrated-planner.mjs` — prerequisite + placement workflow
- `placement-engine.mjs` — scheduling model
- `prerequisite-validator.mjs` — machine-readable eligibility rules
- `src/graduation-validator.mjs` — Class of 2031 graduation evaluation
- `src/integrated-planner-adapter.mjs` — placement-to-graduation normalization
- `config/graduation-requirements-class-2031.json` — standard/MBIT rules
- `curriculum-v1.8-prerequisite-rules.json` — enriched 219-course catalog
- `curriculum-v1.7-source.json` — unchanged verified source catalog
- tests, examples, audit reports, traceability, validation results, and checksums

## Deliberate review inputs and boundaries

The engine does not invent or silently approve:

- teacher, committee, counselor, principal, or external-credit approvals;
- transfer-course equivalencies;
- IEP, Act 1, or individual administrative adjustments;
- actual section availability, staffing, or enrollment sufficiency;
- MBIT continuation when it is not explicitly confirmed.

These remain documented inputs or review outcomes. The engine validates a plan; it does not guarantee that every requested section will run or fit the eventual master schedule.

## v1.2.1 interface credit-summary adapter

`engine/credit-summary.mjs` is a presentation adapter over the unchanged graduation-validator result. It keeps three separate concepts visible:

- `courseCreditsCounted` as scheduled course credits;
- SP9 and SP11 component credits from `conditions.successPlan.components`; and
- `totalRequired` as the 27.25-credit graduation minimum.

The adapter derives projected, additional, and remaining credits with two-decimal rounding. It does not change category allocation, graduation rules, or validator outcomes.
