function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeInstance(item, defaults = {}) {
  const sourceStatus = item.status ?? defaults.status ?? 'planned';
  const creditAwarded = item.creditsAwarded ?? item.credits_awarded;
  const legacyCreditAwarded = item.creditAwarded === true
    ? (item.creditValue ?? item.credits)
    : undefined;
  return {
    courseNumber: item.courseNumber ?? item.course_number ?? item.courseCode ?? item.course_code ?? item.code,
    courseName: item.courseName ?? item.course_name ?? item.name,
    gradeLevel: item.gradeLevel ?? item.grade_level ?? item.grade ?? defaults.gradeLevel,
    status: sourceStatus,
    passed: item.passed,
    creditsAwarded: creditAwarded ?? legacyCreditAwarded,
    confirmed: item.confirmed ?? ['confirmed', 'completed', 'earned'].includes(String(sourceStatus).toLowerCase()),
    duplicateCreditApproved: item.duplicateCreditApproved,
    creditOverrideApproved: item.creditOverrideApproved,
    approvedCategoryOverride: item.approvedCategoryOverride,
    external: item.external,
    approved: item.approved,
    category: item.category,
    annualCore: item.annualCore,
    credits: item.credits
  };
}

export function planFromIntegratedSnapshot(snapshot, profile = {}) {
  const canonicalCandidates = [
    snapshot?.courseInstances,
    snapshot?.plan?.courseInstances
  ];
  const canonical = canonicalCandidates.find(Array.isArray);
  const onGridCandidates = [
    snapshot?.plan?.courses,
    snapshot?.courses,
    snapshot?.placements,
    snapshot?.plan?.placements
  ];
  const onGrid = canonical ?? onGridCandidates.find(Array.isArray) ?? [];
  const offGrid = canonical ? [] : asArray(snapshot?.offGrid ?? snapshot?.plan?.offGrid ?? snapshot?.off_grid);
  const courses = canonical
    ? canonical.map(item => normalizeInstance(item))
    : [
        ...onGrid.map(item => normalizeInstance(item)),
        ...offGrid.map(item => normalizeInstance(item, { status: 'planned' }))
      ];

  return {
    diplomaTrack: profile.diplomaTrack ?? snapshot?.student?.diplomaTrack ?? 'standard',
    evaluationMode: profile.evaluationMode ?? 'projected',
    courses,
    successPlan: profile.successPlan ?? snapshot?.student?.successPlan ?? {},
    act158: profile.act158 ?? snapshot?.student?.act158 ?? {},
    mbitParticipation: profile.mbitParticipation ?? snapshot?.student?.mbitParticipation,
    earlyGraduation: profile.earlyGraduation ?? snapshot?.student?.earlyGraduation
  };
}

export function validateIntegratedPlannerSnapshot(validator, snapshot, profile = {}, options = {}) {
  return validator.validate(planFromIntegratedSnapshot(snapshot, profile), options);
}

export class GraduationAwarePlanner {
  constructor({ integratedPlanner, graduationValidator, studentProfile = {} }) {
    if (!integratedPlanner) throw new TypeError('integratedPlanner is required');
    if (!graduationValidator?.validate) throw new TypeError('graduationValidator is required');
    this.integratedPlanner = integratedPlanner;
    this.graduationValidator = graduationValidator;
    this.studentProfile = studentProfile;
  }

  async addCourse(...args) {
    return this.integratedPlanner.addCourse(...args);
  }

  async moveCourse(...args) {
    return this.integratedPlanner.moveCourse(...args);
  }

  snapshot() {
    return typeof this.integratedPlanner.snapshot === 'function'
      ? this.integratedPlanner.snapshot()
      : this.integratedPlanner;
  }

  validateGraduation(options = {}) {
    return validateIntegratedPlannerSnapshot(this.graduationValidator, this.snapshot(), this.studentProfile, options);
  }
}
