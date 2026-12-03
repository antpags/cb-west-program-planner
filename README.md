# CB West Comprehensive Four-Year Planner v1.0.1

A deployable, browser-based planner for the CB West Class of 2031. This release keeps the verified placement, prerequisite, credit, graduation, saved-plan, PDF, and five-view recommendation features from v1.0.0 while repairing the Course Library layout and scrolling experience.

## v1.0.1 Course Library update

- Removes the Mac-style `⌘ K` badge from the search field. The functional `Ctrl+K` shortcut remains available for Windows keyboard users.
- Replaces the short nested results scroller with the page's natural scrollbar, so every matching course—including the final catalog entry—can be reached normally.
- Renders all 219 matches in **All grade courses** instead of stopping after the first 120.
- Keeps only the compact library tools sticky on sufficiently tall desktop viewports; short laptops, browser-zoom widths, tablets, and phones use normal page flow.
- Expands and rebalances search and filter controls, compacts the Smart Match Summary, and uses a two-column result grid at tablet/zoom widths and one column on phones.
- Preserves visible keyboard focus, semantic labels, course-dialog keyboard activation, filtering, prerequisite explanations, and course placement behavior.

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

### Smart, explainable course recommendations

Each grade page opens in **Best matches** mode. Every candidate is evaluated against:

- courses already planned in earlier grades or earlier marking periods;
- the documented starting-mathematics course and grade;
- the verified machine-readable prerequisite rule;
- direct prerequisite-to-next-course sequence links;
- department continuity;
- the live Class of 2031 graduation audit, including annual English and Social Studies gaps;
- actual open schedule placements in the current four-block, four-marking-period plan; and
- CB West availability restrictions.

The course cards explain why a choice appears, such as **Fills Grade 9 English**, **Direct next course in sequence**, **Addresses Mathematics credit gap**, or **Open-entry elective**. Blocked search results show the first missing prerequisite instead of silently disappearing. The course dialog repeats the recommendation status and missing steps before placement.

Students can switch among five views:

- **Best matches** — a curated, balanced list of the strongest plan-aware options;
- **Graduation priorities** — eligible, placeable courses that address an open credit category;
- **Next in sequence** — direct prerequisite continuations and established department pathways;
- **Eligible now** — every course that currently passes prerequisite and schedule-fit checks; and
- **All grade courses** — the complete grade catalog, including blocked and approval-dependent options.

The summary above the course list reports curated matches, currently eligible courses, direct sequence options, and the most important planning focus for that grade.

### Progressive course narrowing

Searching always reaches the full grade catalog. Recommendation ranking never bypasses validation: final placement still runs through the unchanged prerequisite and placement engines.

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
python3 tests/browser_smart_recommendations.py
python3 tests/browser_accessibility.py
python3 tests/browser_course_library_layout.py
python3 tests/browser_pdf_visual.py
```

Browser coverage includes Chromium and Microsoft Edge. See `TEST_RESULTS.txt` for the completed verification record.

## Planning boundary

This is an unofficial planning tool. It does not guarantee that a section will run or fit the eventual master schedule. Teacher, counselor, committee, principal, transfer-credit, IEP/Act 1, and other administrative approvals remain documented review inputs.
