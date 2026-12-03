# Smart Recommendation Logic — v1.1.0

The recommendation layer prioritizes courses; it does not replace the planner's prerequisite, placement, or graduation validators.

## Evidence used

For a selected grade, the browser evaluates each grade-eligible course using:

1. the student's saved four-year plan;
2. earlier-grade and chronologically earlier same-year courses;
3. the selected Grade 8 mathematics course and documented grade;
4. the course's verified `prerequisite_rule` and prerequisite course codes;
5. the live graduation validator's category and annual-core gaps;
6. currently available placement variants in the four-block/four-marking-period schedule; and
7. CB West availability restrictions.

No recommendation grants an approval, recommendation, audition, application, interview, transfer equivalency, or section guarantee.

## Ranking signals

Signals are applied in this order of importance:

- annual English or Social Studies requirement for the selected grade;
- required Grade 9 Navigate 9 or Environmental Science;
- direct continuation from a completed or earlier planned prerequisite;
- an open non-elective graduation category;
- continuity in a department already represented in earlier coursework;
- an open-entry elective; and
- at least one valid open placement in the current schedule.

Courses already planned are removed from recommendation views. Courses unavailable at CB West are never recommended. A course with satisfied prerequisites but no open schedule placement is labeled **Schedule full** and excluded from **Eligible now**.

## Curated Best matches

**Best matches** is intentionally narrower than the complete eligible set. It keeps all immediate annual-core and direct-sequence priorities, caps repetitive choices within the same graduation bucket, and then adds a limited set of open-entry options across departments. This prevents a large elective department from crowding out core needs or other areas of exploration.

## Explanations

Each recommended card can show up to three reasons. Search results remain comprehensive and, for a blocked course, display the first verified missing prerequisite. Selecting the main course action auto-places the best valid option. **Details** shows the full recommendation state, missing prerequisite items, and manual placement controls.

## Boundaries

- A planned earlier-grade course is treated as projected preparation when the planner is in projected mode.
- The only pre-high-school academic input in this interface is the documented starting-mathematics course and grade.
- Recommendations cannot predict staffing, enrollment, the master schedule, or whether a section will run.
- Auto-placement, drag/drop, and manual placement remain transactional: failed prerequisite, grade, duration, or conflict checks do not change the plan.
