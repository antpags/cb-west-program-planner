const EXACT = new Map([
  ['Elective', 'Electives'],
  ['Elective only - not eligible for mathematics credit', 'Electives'],
  ['Mathematics requirement', 'Mathematics'],
  ['Environmental Science requirement', 'Environmental Science'],
  ['Life Science requirement', 'Life Science'],
  ['Physical Science requirement', 'Physical Science'],
  ['Navigate 9 (required in Grade 9)', 'Navigate 9'],
  ['Personal Finance (required 0.5 credit for Class of 2031)', 'Personal Finance'],
  ['PE/Health - HPE 1', 'HPE 1'],
  ['PE/Health - HPE 2', 'HPE 2'],
  ['PE/Health elective (applies to standard diploma 0.5 elective HPE component; verify MBIT use)', 'HPE elective']
]);

export const CS_MATH_CATEGORY = 'Mathematics or elective; combined Computer Science use toward math capped at 1.0 credit';

export function classifyCatalogCourse(course, gradeLevel) {
  const sourceCategory = String(course.graduation_requirement_category ?? '').trim();
  const grade = Number(gradeLevel);
  const result = {
    sourceCategory,
    bucket: null,
    annualCore: null,
    reviewRequired: false,
    note: null
  };

  if (sourceCategory === CS_MATH_CATEGORY) {
    result.bucket = 'CS math eligible';
    return result;
  }

  if (EXACT.has(sourceCategory)) {
    result.bucket = EXACT.get(sourceCategory);
    if (result.bucket === 'Navigate 9' && grade !== 9) {
      result.bucket = 'Electives';
      result.note = 'Navigate 9 only satisfies its graduation requirement when taken in Grade 9.';
    }
    return result;
  }

  let match = sourceCategory.match(/^English - Grade (9|10|11|12)$/);
  if (match) {
    const requiredGrade = Number(match[1]);
    if (grade === requiredGrade) {
      result.bucket = 'English';
      result.annualCore = { subject: 'English', grade };
    } else {
      result.bucket = 'Electives';
      result.note = `This English course is designated for Grade ${requiredGrade}; at Grade ${grade} it requires an approved override to satisfy annual English.`;
    }
    return result;
  }

  match = sourceCategory.match(/^Social Studies - Grade (9|10|11|12)$/);
  if (match) {
    const requiredGrade = Number(match[1]);
    if (grade === requiredGrade) {
      result.bucket = 'Social Studies';
      result.annualCore = { subject: 'Social Studies', grade };
    } else {
      result.bucket = 'Electives';
      result.note = `This Social Studies course is designated for Grade ${requiredGrade}; at Grade ${grade} it is elective unless an approved override is documented.`;
    }
    return result;
  }

  if (sourceCategory === 'Social Studies - Grade 12; elective if Grade 11') {
    if (grade === 12) {
      result.bucket = 'Social Studies';
      result.annualCore = { subject: 'Social Studies', grade: 12 };
    } else {
      result.bucket = 'Electives';
      result.note = 'This course satisfies Social Studies only in Grade 12; in Grade 11 it is elective.';
    }
    return result;
  }

  if (sourceCategory === 'Social Studies - Grade 11 or 12 (year taken)') {
    if (grade === 11 || grade === 12) {
      result.bucket = 'Social Studies';
      result.annualCore = { subject: 'Social Studies', grade };
    } else {
      result.bucket = 'Electives';
      result.note = 'This course satisfies annual Social Studies only when taken in Grade 11 or 12.';
    }
    return result;
  }

  result.bucket = 'Unmapped';
  result.reviewRequired = true;
  result.note = `Unmapped graduation category: ${sourceCategory || '(blank)'}`;
  return result;
}

export function isOffGridCourse(course) {
  const pattern = String(course.instructional_pattern ?? '').toLowerCase();
  const markingPeriods = String(course.permitted_marking_periods ?? '').toLowerCase();
  return pattern.includes('travel/off-calendar') ||
    pattern.includes('outside normal course load') ||
    markingPeriods.includes('outside mp grid') ||
    markingPeriods.includes('outside normal block load');
}

export function auditCatalogMappings(courses) {
  const categories = new Map();
  const unmapped = [];
  for (const course of courses) {
    const category = String(course.graduation_requirement_category ?? '').trim();
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category).push(course.course_number);

    const grades = String(course.eligible_grades ?? '').split(',').map(Number).filter(Number.isFinite);
    const sampleGrade = grades[0] ?? 9;
    const mapped = classifyCatalogCourse(course, sampleGrade);
    if (mapped.reviewRequired) unmapped.push({
      course_number: course.course_number,
      course_name: course.course_name,
      category
    });
  }
  return {
    courseCount: courses.length,
    categoryCount: categories.size,
    categories: Object.fromEntries([...categories].sort(([a], [b]) => a.localeCompare(b))),
    unmapped
  };
}
