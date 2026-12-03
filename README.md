# CB West Comprehensive Four-Year Planner v0.9.0

A deployable, browser-based planner for the CB West Class of 2031. This release keeps the verified placement, prerequisite, credit, and graduation engines from v0.8.1 while adding a guided, multi-page student experience and a student-friendly PDF export.

## Start locally

The site uses browser ES modules and loads curriculum JSON with `fetch`, so serve the folder through HTTP instead of double-clicking `index.html`.

```bash
python3 -m http.server 4173
```

Open `http://localhost:4173`.

## Planning pages

- `grade-9.html` - focused Grade 9 planning
- `grade-10.html` - focused Grade 10 planning
- `grade-11.html` - focused Grade 11 planning
- `grade-12.html` - focused Grade 12 planning
- `comprehensive-plan.html` - the complete four-year schedule and audit
- `index.html` - deployment-safe comprehensive-plan entry page

Every page reads and writes the same browser-local plan, so students can move between grades without losing work.

## New student experience

### Progressive course narrowing

Grade pages open in **Recommended next** mode. Recommendations use the selected grade, earlier planned courses, the starting-mathematics profile, published prerequisite rules, and department continuity. Students can switch to **Eligible now** or **All grade courses**, and searching always reaches the full grade catalog. Final placement still runs through the unchanged prerequisite and placement engines.

### Saved plans

The current plan saves automatically in the browser. **My plans** also supports up to 20 named snapshots that can be reopened and continued on any grade page. **Share** creates a portable compact link. **Restore backup** remains compatible with v0.8.1 JSON plan files.

Browser-local saved plans stay on the same browser/device unless the student uses Share or a prior backup file.

### Student-friendly PDF

**Export PDF** builds a six-page letter-size document:

1. Cover and plan-level statistics
2. Grade 9 plan
3. Grade 10 plan
4. Grade 11 plan
5. Grade 12 plan
6. Graduation credit distribution, administrative conditions, and plan guidance

The browser print window opens; choose **Save as PDF**. The former JSON Export button is no longer used for student export.

## Preserved validation and tracking

- Search and filter all 219 verified curriculum records across 15 departments.
- Place daily and A/B courses across Grades 9-12, four blocks, and four marking periods.
- Add, move, and remove courses transactionally; a failed change does not alter the plan.
- Validate grade eligibility, machine-readable prerequisites, schedule timing, and conflicts.
- Support valid MP1-MP2 and MP3-MP4 semester placements and same-block semester pairings.
- Recalculate all Class of 2031 graduation categories after every change.
- Switch between standard and MBIT credit distributions and projected or earned evaluation modes.
- Track SP9, SP11, Act 158, MBIT continuation, annual-core rules, and the 27.25-credit total.
- Apply the Computer Science substitution toward Mathematics with the existing 1.0-credit cap.
- Preserve the established CB West black-and-gold visual system.

## Deployment

The package is static and includes `.nojekyll`, `_headers`, and `vercel.json`.

- **GitHub Pages:** commit the package contents at the repository root.
- **Vercel:** import the repository as a static project; no build command is required.

This package updates only the comprehensive four-year planner. It does not contain or modify the separate Mathematics Pathways website.

## Verification

Start the local server, then run:

```bash
node --test tests/semester-placement-regression.mjs
python3 tests/browser_smoke.py
python3 tests/browser_semester_regression.py
python3 tests/browser_v090_experience.py
python3 tests/browser_accessibility.py
python3 tests/browser_pdf_visual.py
```

Browser coverage includes Chromium and Microsoft Edge. See `TEST_RESULTS.txt` for the completed verification record.

## Planning boundary

This is an unofficial planning tool. It does not guarantee that a section will run or fit the eventual master schedule. Teacher, counselor, committee, principal, transfer-credit, IEP/Act 1, and other administrative approvals remain documented review inputs.
