# CB West Comprehensive Four-Year Planner Interface v0.8.1

A deployable, browser-based interface for the verified v0.7 placement, prerequisite, and Class of 2031 graduation engines.

## Start locally

This project uses browser ES modules and loads its curriculum JSON with `fetch`, so serve the folder through HTTP rather than opening `index.html` directly.

```bash
python3 -m http.server 4173
```

Open `http://localhost:4173`.

## Included interface capabilities

- Search and filter all 219 verified curriculum records across 15 departments.
- Place daily and A/B courses across Grades 9-12, four blocks, and four marking periods.
- Add, move, and remove courses with transactional validation: a failed change does not alter the plan.
- Validate grade eligibility, machine-readable prerequisites, schedule timing, and conflicts.
- Recalculate all Class of 2031 graduation categories after every change.
- Switch between standard and MBIT credit distributions.
- Switch between projected and earned evaluation modes.
- Track SP9, SP11, Act 158, and MBIT continuation confirmation.
- Persist locally, create compact share links, import/export JSON, and print to PDF.
- Display source descriptions, exact published prerequisite wording, and section-availability boundaries.
- Responsive black-and-gold interface aligned with the existing CB West Mathematics Pathways visual system.

## Data and engine coverage

- Curriculum records: 219
- Machine-readable prerequisite rules: 136
- No-published-prerequisite records: 80
- Separately handled off-grid records: 3
- Placement variants: 545
- Graduation total: 27.25 credits
- Diploma tracks: standard and MBIT
- Computer Science substitution toward Mathematics: capped at 1.0 credit

## Important boundary

This is an unofficial planning tool. It does not guarantee that a section will run or fit the eventual master schedule. Teacher, counselor, committee, principal, transfer-credit, IEP/Act 1, and other administrative approvals remain documented review inputs.

## Verification

The source v0.7 engine passes its full 108-test suite. The v0.8.1 regression suite additionally verifies that the Timing control preserves an MP3–MP4 selection, all applicable catalog courses expose both semester variants, eligible 18-week courses can share one block across semesters in Grades 9–12, conflicts and prerequisite failures remain transactional, moves preserve credits, and responsive layouts remain free of page-level horizontal overflow. Browser coverage includes bundled Chromium and Microsoft Edge.

To run the browser smoke test after starting the local server:

```bash
python3 tests/browser_smoke.py
python3 tests/browser_semester_regression.py
node --test tests/semester-placement-regression.mjs
```

Set `PLANNER_URL` if serving on another address.
