# CB West Comprehensive Four-Year Planner v1.2.1

A deployable, browser-based planner for the CB West Class of 2031. This release preserves the verified placement, prerequisite, credit, graduation, saved-plan, PDF, recommendation, automatic-placement, drag/drop, and natural-height schedule features while making the graduation-credit calculation transparent.

## v1.2.1 verified graduation-credit summary

- Replaces the ambiguous “total of minimum” display with separate, always-visible values for total planned credits, the 27.25-credit graduation minimum, additional credits above the minimum, and credits below the minimum.
- Includes an end-to-end regression of the supplied 32-course schedule: 27.00 scheduled course credits + 0.25 SP9 + 0.25 SP11 = 27.50 projected credits, or 0.25 above the minimum.
- Displays the live arithmetic as scheduled course credits + SP9 credits + SP11 credits = projected credits.
- Reads every value from the graduation validator, so course changes, evaluation mode, imports, saved plans, and the SP9/SP11 checkboxes recalculate the summary immediately.
- Labels the existing bars as graduation-category progress and explains that category allocations stop at each requirement minimum even when the overall plan contains additional credits.
- Applies the same transparent calculation to the six-page PDF export.
- Adds focused under-minimum, exactly-at-minimum, over-minimum, checkbox-state, browser, accessibility, mobile, and PDF regressions.
- Preserves the 27.25-credit rule, category allocations, scheduling, prerequisites, saved plans, placement, drag/drop, black-and-gold styling, and every verified curriculum record.

## v1.1.1 expanded schedule workspace

- The schedule panel no longer has an internal vertical scrollbar.
- Grade pages render the complete four-block, MP1–MP4 grid without clipping; short viewports use normal page scrolling.
- The comprehensive page expands naturally through all four grade grids, keeping every year reachable in document flow.
- The desktop Course Library remains independently scrollable and sticky beside the planner, with a taller 680–780 px responsive browsing surface that visually balances a complete grade grid.
- Zoom-width, tablet, and phone layouts stack the library and planner, keep the library to a generous bounded browsing region, and leave the schedule unclipped.
- No scheduling, prerequisite, graduation, saved-plan, PDF, recommendation, automatic-placement, drag/drop, or visual-theme behavior was removed.

## v1.1.0 smart placement workspace

- Selecting a course now finds and commits the best currently valid grade, block, marking-period/semester, and A/B slot.
- Compatible partial courses are packed into an already-used block before the planner opens a new block (for example, fall/spring or A/B partners).
- Course cards can be dragged to an exact schedule cell. The cell determines grade, block, marking period, and—when applicable—A/B cycle.
- Existing schedule tiles can be dragged to move them transactionally.
- Green/red target feedback and an accessible live status explain valid and invalid drops.
- **Details** opens the complete course description and the original keyboard-accessible manual placement controls.
- Invalid prerequisites, grade restrictions, duration rules, conflicts, and AP Calculus MP2-MP4 rules still leave the plan unchanged.

## v1.0.2 dual-pane planning workspace

- Removes the Mac-style `⌘ K` badge from the search field. The functional `Ctrl+K` shortcut remains available for Windows keyboard users.
- On desktop and laptop screens, gives the complete Course Library and the schedule their own large, viewport-aware scroll surfaces. Scrolling courses no longer moves the planner out of view.
- Scroll containment keeps mouse-wheel and trackpad movement in the pane under the pointer, while the neighboring pane stays fixed and usable.
- The entire Course Library pane scrolls, rather than placing results inside a tiny clipped box. Full cards and the final catalog entry remain reachable with comfortable bottom spacing.
- Renders all 219 matches in **All grade courses** instead of stopping after the first 120.
- Keeps the schedule grid, planner actions, and placement workflow visible beside course browsing. The planner pane can be scrolled independently when students need another grade or block.
- Uses natural document flow at zoom-width, tablet, phone, and very short-window breakpoints to avoid cramped or trapped scroll regions.
- Retains expanded search/filter controls, the compact Smart Match Summary, a two-column tablet/zoom result grid, and a one-column phone layout.
- Labels both scrollable regions and makes them keyboard-focusable; `End`, wheel, trackpad, touch, search, filters, and course-card keyboard activation remain supported.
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
node --test tests/credit-summary-regression.mjs
node --test tests/semester-placement-regression.mjs
node --test tests/auto-placement-regression.mjs
python3 tests/browser_credit_summary.py
python3 tests/browser_supplied_schedule_credit_summary.py
python3 tests/browser_smoke.py
python3 tests/browser_semester_regression.py
python3 tests/browser_auto_placement_dragdrop.py
python3 tests/browser_v090_experience.py
python3 tests/browser_smart_recommendations.py
python3 tests/browser_accessibility.py
python3 tests/browser_course_library_layout.py
python3 tests/browser_pdf_visual.py
```

Browser coverage includes Chromium and Microsoft Edge. See `TEST_RESULTS.txt` for the completed verification record.

## Planning boundary

This is an unofficial planning tool. It does not guarantee that a section will run or fit the eventual master schedule. Teacher, counselor, committee, principal, transfer-credit, IEP/Act 1, and other administrative approvals remain documented review inputs.
