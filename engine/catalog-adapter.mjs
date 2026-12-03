import { isAvailableAtWest, isOffGridCourse, placementVariants } from './placement-engine.mjs';

export function loadCatalog(document) {
  if (!document || !Array.isArray(document.courses)) throw new TypeError('Catalog must contain a courses array.');
  const byCode = new Map();
  for (const course of document.courses) {
    const code = String(course.course_number ?? '').trim();
    if (!code) throw new Error('Every course must have a course_number.');
    if (byCode.has(code)) throw new Error(`Duplicate course number: ${code}`);
    byCode.set(code, course);
  }
  return { document, courses: document.courses, byCode };
}

export function getCourse(catalog, courseCode) {
  const course = catalog.byCode.get(String(courseCode));
  if (!course) throw new RangeError(`Unknown course code: ${courseCode}`);
  return course;
}

export function classifyCatalog(catalog) {
  const result = { total: catalog.courses.length, enabledOnGrid: 0, enabledOffGrid: 0, excluded: 0, unmapped: [], statusCounts: {} };
  for (const course of catalog.courses) {
    const status = course.prerequisite_rule?.conversion_status ?? 'missing';
    result.statusCounts[status] = (result.statusCounts[status] ?? 0) + 1;
    if (!isAvailableAtWest(course)) { result.excluded += 1; continue; }
    if (isOffGridCourse(course)) { result.enabledOffGrid += 1; continue; }
    try { placementVariants(course); result.enabledOnGrid += 1; }
    catch (error) { result.unmapped.push({ courseCode: course.course_number, message: error.message }); }
  }
  return result;
}
