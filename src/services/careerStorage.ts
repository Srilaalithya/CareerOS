import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  CareerPlan,
  CareerSuggestion,
  CareerSuggestionSet,
  GroundingSource,
  LearningResource,
  ProjectDifficulty,
  ProjectEvaluationPayload,
  ProjectEvaluationReport,
  ProjectSubmissionRecord,
  ProjectSuggestion,
  ProjectSuggestionSet,
  ProjectWorkStatus,
  RoadmapPhase,
  RoadmapSkill,
  SkillCategory,
  SkillChecklistItem,
  SkillLevel,
  SkillResourceCache,
  StudentProfile,
  StudentProjectFile,
  StudentProjectWorkspace,
  YearOfStudy,
} from '../types/career';

const ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateStudentId(): string {
  const bytes = new Uint8Array(10);
  window.crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < bytes.length; i++) {
    code += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return `COS-${code}`;
}

export function normalizeStudentId(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidStudentIdFormat(studentId: string): boolean {
  return /^COS-[A-Z0-9]{6,32}$/.test(studentId);
}

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return cleaned || `item-${Date.now()}`;
}

function sanitizeStringArray(values: string[], maxItems: number, maxLen = 60): string[] {
  const safeValues = Array.isArray(values) ? values : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of safeValues) {
    const trimmed = String(raw ?? '').trim().slice(0, maxLen);
    if (trimmed && !seen.has(trimmed.toLowerCase())) {
      seen.add(trimmed.toLowerCase());
      out.push(trimmed);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

export function buildProfileFingerprint(profile: StudentProfile): string {
  const skills = Array.isArray(profile?.currentSkills) ? profile.currentSkills : [];
  const areas = Array.isArray(profile?.areasOfInterest) ? profile.areasOfInterest : [];
  const careers = Array.isArray(profile?.careerInterests) ? profile.careerInterests : [];
  const parts = [
    String(profile?.yearOfStudy || ''),
    String(profile?.branch || ''),
    String(profile?.skillLevel || ''),
    [...skills].sort().join(','),
    [...areas].sort().join(','),
    [...careers].sort().join(','),
  ];
  return parts.join('|').slice(0, 155);
}

// ── Student Profile ─────────────────────────────────────────────────────────
export async function fetchStudentProfileById(
  rawStudentId: string
): Promise<StudentProfile | null> {
  const studentId = normalizeStudentId(rawStudentId);
  if (!isValidStudentIdFormat(studentId)) {
    return null;
  }
  const path = `students/${studentId}`;
  try {
    const snap = await getDoc(doc(db, 'students', studentId));
    if (!snap.exists()) {
      return null;
    }
    return snap.data() as StudentProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path, studentId);
  }
}

export function subscribeStudentProfile(
  studentId: string,
  onData: (profile: StudentProfile | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}`;
  return onSnapshot(
    doc(db, 'students', studentId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(snapshot.data() as StudentProfile);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveStudentProfile(
  studentId: string,
  input: {
    name: string;
    yearOfStudy: YearOfStudy;
    branch: string;
    skillLevel: SkillLevel;
    currentSkills: string[];
    areasOfInterest: string[];
    careerInterests: string[];
  },
  existingProfile: StudentProfile | null
): Promise<void> {
  const path = `students/${studentId}`;
  const sanitizedName = input.name.trim().slice(0, 100) || 'Student';
  const sanitizedBranch = input.branch.trim().slice(0, 100) || 'General';
  const currentSkills = sanitizeStringArray(input.currentSkills, 30);
  const areasOfInterest = sanitizeStringArray(input.areasOfInterest, 20);
  const careerInterests = sanitizeStringArray(input.careerInterests, 20);

  try {
    if (!existingProfile) {
      await setDoc(doc(db, 'students', studentId), {
        studentId,
        name: sanitizedName,
        yearOfStudy: input.yearOfStudy,
        branch: sanitizedBranch,
        skillLevel: input.skillLevel,
        currentSkills,
        areasOfInterest,
        careerInterests,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'students', studentId), {
        name: sanitizedName,
        yearOfStudy: input.yearOfStudy,
        branch: sanitizedBranch,
        skillLevel: input.skillLevel,
        currentSkills,
        areasOfInterest,
        careerInterests,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existingProfile ? OperationType.UPDATE : OperationType.CREATE,
      path,
      studentId
    );
  }
}

export async function setStudentActivePlan(studentId: string, planId: string): Promise<void> {
  const path = `students/${studentId}`;
  try {
    await updateDoc(doc(db, 'students', studentId), {
      activePlanId: sanitizeId(planId),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, studentId);
  }
}

// ── Career Suggestions ──────────────────────────────────────────────────────
export function subscribeCareerSuggestions(
  studentId: string,
  onData: (set: CareerSuggestionSet | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/careerSuggestions/latest`;
  return onSnapshot(
    doc(db, 'students', studentId, 'careerSuggestions', 'latest'),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(snapshot.data() as CareerSuggestionSet);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveCareerSuggestions(
  studentId: string,
  profileFingerprint: string,
  suggestions: CareerSuggestion[],
  hasExisting: boolean
): Promise<void> {
  const path = `students/${studentId}/careerSuggestions/latest`;
  const safeSuggestions = Array.isArray(suggestions) ? suggestions : [];
  const trimmedSuggestions = safeSuggestions.slice(0, 8);
  const safeFingerprint = String(profileFingerprint || '').slice(0, 155) || 'default';

  try {
    if (!hasExisting) {
      await setDoc(doc(db, 'students', studentId, 'careerSuggestions', 'latest'), {
        studentId,
        profileFingerprint: safeFingerprint,
        suggestions: trimmedSuggestions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'students', studentId, 'careerSuggestions', 'latest'), {
        profileFingerprint: safeFingerprint,
        suggestions: trimmedSuggestions,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      hasExisting ? OperationType.UPDATE : OperationType.CREATE,
      path,
      studentId
    );
  }
}

// ── Career Plans & Roadmaps ─────────────────────────────────────────────────
export function subscribeCareerPlans(
  studentId: string,
  onData: (plans: CareerPlan[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/careerPlans`;
  const q = query(
    collection(db, 'students', studentId, 'careerPlans'),
    where('studentId', '==', studentId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const plans = snapshot.docs
        .map((d) => ({
          ...(d.data() as Omit<CareerPlan, 'id'>),
          id: d.id,
        }))
        .sort((a, b) => {
          const getMs = (val: unknown) => {
            if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
              return (val as { toMillis: () => number }).toMillis();
            }
            return 0;
          };
          return getMs(b.updatedAt) - getMs(a.updatedAt);
        });
      onData(plans);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createCareerPlanWithSkills(
  studentId: string,
  career: CareerSuggestion,
  summary: string,
  skills: Array<Omit<RoadmapSkill, 'studentId' | 'planId' | 'createdAt' | 'updatedAt'>>
): Promise<string> {
  const planId = sanitizeId(`${career?.id || 'career'}-${Date.now()}`);
  const planPath = `students/${studentId}/careerPlans/${planId}`;
  const safeSkills = Array.isArray(skills) ? skills : [];
  const trimmedSkills = safeSkills.slice(0, 30);

  try {
    await setDoc(doc(db, 'students', studentId, 'careerPlans', planId), {
      studentId,
      careerId: sanitizeId(career?.id || 'career'),
      careerTitle: String(career?.title || 'Career Path').trim().slice(0, 140) || 'Career Path',
      jobDescription: String(career?.jobDescription || '').trim().slice(0, 2000) || 'Practical career pathway and role overview.',
      summary: String(summary || career?.fitSummary || '').trim().slice(0, 2000) || 'Personalized priority-ordered skill roadmap.',
      totalSkillsCount: trimmedSkills.length,
      completedSkillsCount: 0,
      architectureVersion: '1.0',
      evaluationModuleReady: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, planPath, studentId);
  }

  try {
    const batch = writeBatch(db);
    trimmedSkills.forEach((skill, idx) => {
      const skillName = String(skill?.name || `Skill ${idx + 1}`).trim().slice(0, 120) || `Skill ${idx + 1}`;
      const skillId = sanitizeId(`${idx + 1}-${skill?.id || skillName}`);
      const phase: RoadmapPhase =
        skill?.phase === 'Foundations' ||
        skill?.phase === 'Core Stack' ||
        skill?.phase === 'Internship Readiness'
          ? skill.phase
          : idx < 3
            ? 'Foundations'
            : idx < 6
              ? 'Core Stack'
              : 'Internship Readiness';
      const category: SkillCategory = skill?.category === 'existing' ? 'existing' : 'required';
      const skillRef = doc(
        db,
        'students',
        studentId,
        'careerPlans',
        planId,
        'roadmapSkills',
        skillId
      );
      batch.set(skillRef, {
        studentId,
        planId,
        name: skillName,
        phase,
        priorityOrder: idx + 1,
        category,
        whyItMatters: String(skill?.whyItMatters || '').trim().slice(0, 1000) || `Core skill for advancing toward ${String(career?.title || 'your target role')}.`,
        learningOpportunity: String(skill?.learningOpportunity || '').trim().slice(0, 1000) || `Build a hands-on mini-project practicing ${skillName.slice(0, 80)}.`,
        estimatedHours: Math.max(1, Math.min(500, Math.round(Number(skill?.estimatedHours) || 12))),
        checklist: (Array.isArray(skill?.checklist) ? skill.checklist : []).slice(0, 10),
        notes: String(skill?.notes || '').slice(0, 4000),
        isCompleted: Boolean(skill?.isCompleted),
        futureEvaluationSlot: skill?.futureEvaluationSlot || {
          projectPromptTitle: `${skillName.slice(0, 80)} Practical Build`,
          readinessCriteria: `Demonstrate working understanding of ${skillName.slice(0, 80)}.`,
          evaluationStatus: 'not_started',
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${planPath}/roadmapSkills`, studentId);
  }

  await setStudentActivePlan(studentId, planId);
  return planId;
}

export async function addCustomRoadmapSkill(
  studentId: string,
  planId: string,
  existingSkills: RoadmapSkill[],
  input: {
    name: string;
    phase: RoadmapPhase;
    category: SkillCategory;
    estimatedHours: number;
    whyItMatters: string;
    learningOpportunity: string;
    checklistLabels: string[];
  }
): Promise<string> {
  if (existingSkills.length >= 30) {
    throw new Error('This career roadmap has reached the maximum of 30 skills.');
  }
  const safePlanId = sanitizeId(planId);
  const safeName = input.name.trim().slice(0, 120);
  if (!safeName) {
    throw new Error('Please provide a skill name.');
  }

  const nextPriority =
    existingSkills.reduce((max, s) => Math.max(max, Number(s.priorityOrder) || 0), 0) + 1;
  const skillId = sanitizeId(`custom-${nextPriority}-${safeName}-${Date.now()}`).slice(0, 110);
  const skillPath = `students/${studentId}/careerPlans/${safePlanId}/roadmapSkills/${skillId}`;

  const cleanChecklist: SkillChecklistItem[] = sanitizeStringArray(input.checklistLabels, 10, 220).map(
    (label, idx) => ({
      id: `custom-${Date.now()}-${idx + 1}`,
      label,
      completed: false,
    })
  );
  if (cleanChecklist.length === 0) {
    cleanChecklist.push({
      id: `custom-${Date.now()}-1`,
      label: `Study fundamentals and build a practical mini-exercise for ${safeName.slice(0, 80)}`,
      completed: false,
    });
  }

  const phase: RoadmapPhase =
    input.phase === 'Foundations' ||
    input.phase === 'Core Stack' ||
    input.phase === 'Internship Readiness'
      ? input.phase
      : 'Core Stack';
  const category: SkillCategory = input.category === 'existing' ? 'existing' : 'required';

  try {
    await setDoc(
      doc(db, 'students', studentId, 'careerPlans', safePlanId, 'roadmapSkills', skillId),
      {
        studentId,
        planId: safePlanId,
        name: safeName,
        phase,
        priorityOrder: Math.max(1, Math.min(50, nextPriority)),
        category,
        whyItMatters:
          input.whyItMatters.trim().slice(0, 1000) ||
          `Custom milestone added to strengthen ${safeName} for your target career.`,
        learningOpportunity:
          input.learningOpportunity.trim().slice(0, 1000) ||
          `Build and document a hands-on exercise applying ${safeName}.`,
        estimatedHours: Math.max(1, Math.min(500, Math.round(Number(input.estimatedHours) || 10))),
        checklist: cleanChecklist,
        notes: '',
        isCompleted: false,
        futureEvaluationSlot: {
          projectPromptTitle: `${safeName.slice(0, 80)} Practical Build`,
          readinessCriteria: `Demonstrate working understanding of ${safeName.slice(0, 80)}.`,
          evaluationStatus: 'not_started',
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, skillPath, studentId);
  }

  const planPath = `students/${studentId}/careerPlans/${safePlanId}`;
  try {
    await updateDoc(doc(db, 'students', studentId, 'careerPlans', safePlanId), {
      totalSkillsCount: Math.min(30, existingSkills.length + 1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, planPath, studentId);
  }

  return skillId;
}

export function subscribeRoadmapSkills(
  studentId: string,
  planId: string,
  onData: (skills: RoadmapSkill[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/careerPlans/${planId}/roadmapSkills`;
  const q = query(
    collection(db, 'students', studentId, 'careerPlans', planId, 'roadmapSkills'),
    where('studentId', '==', studentId),
    where('planId', '==', planId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const skills = snapshot.docs
        .map((d) => ({
          ...(d.data() as Omit<RoadmapSkill, 'id'>),
          id: d.id,
        }))
        .sort((a, b) => (a.priorityOrder || 0) - (b.priorityOrder || 0));
      onData(skills);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateRoadmapSkillProgress(
  studentId: string,
  planId: string,
  skillId: string,
  updates: {
    checklist?: SkillChecklistItem[];
    isCompleted?: boolean;
    notes?: string;
  },
  newCompletedSkillsCount?: number
): Promise<void> {
  const skillPath = `students/${studentId}/careerPlans/${planId}/roadmapSkills/${skillId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.checklist !== undefined) {
    payload.checklist = updates.checklist.slice(0, 10);
  }
  if (updates.isCompleted !== undefined) {
    payload.isCompleted = updates.isCompleted;
  }
  if (updates.notes !== undefined) {
    payload.notes = updates.notes.slice(0, 4000);
  }

  try {
    await updateDoc(
      doc(db, 'students', studentId, 'careerPlans', planId, 'roadmapSkills', skillId),
      payload
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, skillPath, studentId);
  }

  if (typeof newCompletedSkillsCount === 'number') {
    const planPath = `students/${studentId}/careerPlans/${planId}`;
    try {
      await updateDoc(doc(db, 'students', studentId, 'careerPlans', planId), {
        completedSkillsCount: Math.max(0, Math.min(30, newCompletedSkillsCount)),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, planPath, studentId);
    }
  }
}

// ── Skill Learning Resources Cache ──────────────────────────────────────────
export function subscribeSkillResources(
  studentId: string,
  planId: string,
  skillId: string,
  onData: (cache: SkillResourceCache | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/careerPlans/${planId}/skillResources/${skillId}`;
  return onSnapshot(
    doc(db, 'students', studentId, 'careerPlans', planId, 'skillResources', skillId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(snapshot.data() as SkillResourceCache);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveSkillResources(
  studentId: string,
  planId: string,
  skillId: string,
  skillName: string,
  data: {
    studySummary: string;
    resources: LearningResource[];
    groundingSources: GroundingSource[];
  },
  _hasExisting?: boolean
): Promise<void> {
  const path = `students/${studentId}/careerPlans/${planId}/skillResources/${skillId}`;
  const docRef = doc(db, 'students', studentId, 'careerPlans', planId, 'skillResources', skillId);

  let actuallyExists = false;
  try {
    const existingSnap = await getDoc(docRef);
    actuallyExists = existingSnap.exists();

    const safeName = String(skillName || 'Skill').trim().slice(0, 120) || 'Skill';
    const safeSummary =
      String(data?.studySummary || '').trim().slice(0, 4000) ||
      `Curated free learning resources and study guide for ${safeName}.`;
    const safeResources = (Array.isArray(data?.resources) ? data.resources : []).slice(0, 15);
    const safeSources = (Array.isArray(data?.groundingSources) ? data.groundingSources : []).slice(0, 15);

    if (!actuallyExists) {
      await setDoc(docRef, {
        studentId,
        planId,
        skillId,
        skillName: safeName,
        studySummary: safeSummary,
        resources: safeResources,
        groundingSources: safeSources,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        skillName: safeName,
        studySummary: safeSummary,
        resources: safeResources,
        groundingSources: safeSources,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      actuallyExists ? OperationType.UPDATE : OperationType.CREATE,
      path,
      studentId
    );
  }
}

// ── Module 5: Projects & Submission History ─────────────────────────────────
function getTimestampMillis(val: unknown): number {
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function subscribeProjectSuggestions(
  studentId: string,
  planId: string,
  onData: (set: ProjectSuggestionSet | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/projectSuggestions/${planId}`;
  return onSnapshot(
    doc(db, 'students', studentId, 'projectSuggestions', planId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData({
        ...(snapshot.data() as Omit<ProjectSuggestionSet, 'id'>),
        id: snapshot.id,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveProjectSuggestions(
  studentId: string,
  planId: string,
  careerTitle: string,
  projects: ProjectSuggestion[],
  hasExisting: boolean
): Promise<void> {
  const safePlanId = sanitizeId(planId);
  const path = `students/${studentId}/projectSuggestions/${safePlanId}`;
  const docRef = doc(db, 'students', studentId, 'projectSuggestions', safePlanId);
  const safeProjects = (Array.isArray(projects) ? projects : []).slice(0, 5);
  const safeCareerTitle = String(careerTitle || 'Career Path').slice(0, 140);

  try {
    if (!hasExisting) {
      await setDoc(docRef, {
        studentId,
        planId: safePlanId,
        careerTitle: safeCareerTitle,
        projects: safeProjects,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        careerTitle: safeCareerTitle,
        projects: safeProjects,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      hasExisting ? OperationType.UPDATE : OperationType.CREATE,
      path,
      studentId
    );
  }
}

export function subscribeStudentProjects(
  studentId: string,
  onData: (projects: StudentProjectWorkspace[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/projects`;
  const q = query(collection(db, 'students', studentId, 'projects'), where('studentId', '==', studentId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => ({
          ...(d.data() as Omit<StudentProjectWorkspace, 'id'>),
          id: d.id,
        }))
        .sort((a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeProjectSubmissions(
  studentId: string,
  onData: (submissions: ProjectSubmissionRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/projectSubmissions`;
  const q = query(
    collection(db, 'students', studentId, 'projectSubmissions'),
    where('studentId', '==', studentId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => ({
          ...(d.data() as Omit<ProjectSubmissionRecord, 'id'>),
          id: d.id,
        }))
        .sort((a, b) => getTimestampMillis(b.submittedAt) - getTimestampMillis(a.submittedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function buildProjectWorkspaceId(planId: string, suggestion: ProjectSuggestion): string {
  return sanitizeId(`${planId}-${suggestion.difficultyLevel}-${suggestion.id}`).slice(0, 120);
}

export async function startProjectWorkspace(
  studentId: string,
  planId: string,
  careerTitle: string,
  suggestion: ProjectSuggestion
): Promise<string> {
  const safePlanId = sanitizeId(planId);
  const projectId = buildProjectWorkspaceId(safePlanId, suggestion);
  const path = `students/${studentId}/projects/${projectId}`;
  const docRef = doc(db, 'students', studentId, 'projects', projectId);

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      return projectId;
    }

    await setDoc(docRef, {
      studentId,
      planId: safePlanId,
      careerTitle: String(careerTitle || 'Career Path').trim().slice(0, 140) || 'Career Path',
      title: String(suggestion.title || 'Student Project').trim().slice(0, 160) || 'Student Project',
      problemStatement:
        String(suggestion.problemStatement || '').trim().slice(0, 2000) ||
        'Define and solve the project goal.',
      description:
        String(suggestion.description || '').trim().slice(0, 3000) ||
        'Build and document the project deliverable.',
      difficultyLevel: suggestion.difficultyLevel,
      skillsRequired: sanitizeStringArray(suggestion.skillsRequired, 12, 100),
      technologies: sanitizeStringArray(suggestion.technologies, 12, 100),
      functionalRequirements: sanitizeStringArray(suggestion.functionalRequirements, 15, 320),
      expectedOutcome:
        String(suggestion.expectedOutcome || '').trim().slice(0, 1500) ||
        'Working portfolio-ready application.',
      evaluationCriteria: sanitizeStringArray(suggestion.evaluationCriteria, 15, 320),
      status: 'in_progress' as ProjectWorkStatus,
      progressPercent: 0,
      progressNotes: '',
      completedRequirements: [],
      githubRepoUrl: '',
      liveDemoUrl: '',
      uploadedFiles: [],
      submissionCount: 0,
      startedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return projectId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path, studentId);
  }
}

export async function startCustomProjectWorkspace(
  studentId: string,
  planId: string,
  careerTitle: string,
  input: {
    title: string;
    problemStatement: string;
    description: string;
    difficultyLevel: ProjectDifficulty;
    skillsRequired: string[];
    technologies: string[];
    functionalRequirements: string[];
    expectedOutcome: string;
    evaluationCriteria: string[];
    githubRepoUrl?: string;
  }
): Promise<string> {
  const safePlanId = sanitizeId(planId);
  const safeTitle = input.title.trim().slice(0, 160);
  if (!safeTitle) {
    throw new Error('Project title is required.');
  }
  const projectId = sanitizeId(`custom-${safePlanId}-${safeTitle}-${Date.now()}`).slice(0, 120);
  const path = `students/${studentId}/projects/${projectId}`;
  const docRef = doc(db, 'students', studentId, 'projects', projectId);

  const safeDifficulty: ProjectDifficulty =
    input.difficultyLevel === 'Beginner' ||
    input.difficultyLevel === 'Intermediate' ||
    input.difficultyLevel === 'Advanced'
      ? input.difficultyLevel
      : 'Intermediate';

  const safeReqs = sanitizeStringArray(input.functionalRequirements, 15, 320);
  const safeCriteria = sanitizeStringArray(input.evaluationCriteria, 15, 320);

  try {
    await setDoc(docRef, {
      studentId,
      planId: safePlanId,
      careerTitle: String(careerTitle || 'Career Path').trim().slice(0, 140) || 'Career Path',
      title: safeTitle,
      problemStatement:
        input.problemStatement.trim().slice(0, 2000) ||
        `Design and implement ${safeTitle} to solve a practical engineering workflow.`,
      description:
        input.description.trim().slice(0, 3000) ||
        `Custom portfolio project aligned with ${careerTitle}.`,
      difficultyLevel: safeDifficulty,
      skillsRequired: sanitizeStringArray(input.skillsRequired, 12, 100),
      technologies: sanitizeStringArray(input.technologies, 12, 100),
      functionalRequirements:
        safeReqs.length > 0
          ? safeReqs
          : ['Core end-to-end feature flow', 'Input validation & error handling', 'README & setup documentation'],
      expectedOutcome:
        input.expectedOutcome.trim().slice(0, 1500) ||
        `Tested, documented ${safeTitle} repository ready for portfolio review.`,
      evaluationCriteria:
        safeCriteria.length > 0
          ? safeCriteria
          : ['Functional requirements completed', 'Clean code structure & readability', 'Documentation quality'],
      status: 'in_progress' as ProjectWorkStatus,
      progressPercent: 0,
      progressNotes: '',
      completedRequirements: [],
      githubRepoUrl: String(input.githubRepoUrl || '').trim().slice(0, 500),
      liveDemoUrl: '',
      uploadedFiles: [],
      submissionCount: 0,
      startedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return projectId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path, studentId);
  }
}

function sanitizeProjectFiles(files: StudentProjectFile[]): StudentProjectFile[] {
  const list = Array.isArray(files) ? files : [];
  return list.slice(0, 5).map((f) => ({
    name: String(f?.name || 'file').slice(0, 160),
    size: Math.max(0, Math.round(Number(f?.size) || 0)),
    mimeType: String(f?.mimeType || 'application/octet-stream').slice(0, 120),
    ...(f?.contentDataUrl ? { contentDataUrl: String(f.contentDataUrl).slice(0, 220000) } : {}),
    uploadedAt: String(f?.uploadedAt || new Date().toISOString()).slice(0, 40),
  }));
}

export async function saveProjectWorkspace(
  studentId: string,
  projectId: string,
  updates: {
    title?: string;
    problemStatement?: string;
    description?: string;
    skillsRequired?: string[];
    technologies?: string[];
    functionalRequirements?: string[];
    expectedOutcome?: string;
    evaluationCriteria?: string[];
    status?: ProjectWorkStatus;
    progressPercent?: number;
    progressNotes?: string;
    completedRequirements?: string[];
    githubRepoUrl?: string;
    liveDemoUrl?: string;
    uploadedFiles?: StudentProjectFile[];
  }
): Promise<void> {
  const safeProjectId = sanitizeId(projectId);
  const path = `students/${studentId}/projects/${safeProjectId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.title !== undefined) {
    payload.title = updates.title.trim().slice(0, 160) || 'Untitled Project';
  }
  if (updates.problemStatement !== undefined) {
    payload.problemStatement = updates.problemStatement.trim().slice(0, 2000) || 'Problem statement';
  }
  if (updates.description !== undefined) {
    payload.description = updates.description.trim().slice(0, 3000) || 'Project description';
  }
  if (updates.skillsRequired !== undefined) {
    payload.skillsRequired = sanitizeStringArray(updates.skillsRequired, 12, 100);
  }
  if (updates.technologies !== undefined) {
    payload.technologies = sanitizeStringArray(updates.technologies, 12, 100);
  }
  if (updates.functionalRequirements !== undefined) {
    payload.functionalRequirements = sanitizeStringArray(updates.functionalRequirements, 15, 320);
  }
  if (updates.expectedOutcome !== undefined) {
    payload.expectedOutcome = updates.expectedOutcome.trim().slice(0, 1500) || 'Working deliverable';
  }
  if (updates.evaluationCriteria !== undefined) {
    payload.evaluationCriteria = sanitizeStringArray(updates.evaluationCriteria, 15, 320);
  }
  if (updates.status !== undefined) {
    payload.status = updates.status;
  }
  if (updates.progressPercent !== undefined) {
    payload.progressPercent = Math.max(0, Math.min(100, Math.round(Number(updates.progressPercent) || 0)));
  }
  if (updates.progressNotes !== undefined) {
    payload.progressNotes = String(updates.progressNotes).slice(0, 4000);
  }
  if (updates.completedRequirements !== undefined) {
    payload.completedRequirements = sanitizeStringArray(updates.completedRequirements, 20, 320);
  }
  if (updates.githubRepoUrl !== undefined) {
    payload.githubRepoUrl = String(updates.githubRepoUrl).trim().slice(0, 500);
  }
  if (updates.liveDemoUrl !== undefined) {
    payload.liveDemoUrl = String(updates.liveDemoUrl).trim().slice(0, 500);
  }
  if (updates.uploadedFiles !== undefined) {
    payload.uploadedFiles = sanitizeProjectFiles(updates.uploadedFiles);
  }

  try {
    await updateDoc(doc(db, 'students', studentId, 'projects', safeProjectId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, studentId);
  }
}

export async function submitProjectWork(
  studentId: string,
  workspace: StudentProjectWorkspace,
  submissionData: {
    title: string;
    problemStatement: string;
    description: string;
    skillsRequired: string[];
    technologies: string[];
    functionalRequirements: string[];
    expectedOutcome: string;
    evaluationCriteria: string[];
    progressPercent: number;
    progressNotes: string;
    completedRequirements: string[];
    githubRepoUrl: string;
    liveDemoUrl: string;
    uploadedFiles: StudentProjectFile[];
  }
): Promise<string> {
  const safeProjectId = sanitizeId(workspace.id);
  const nextVersion = (workspace.submissionCount || 0) + 1;
  const submissionId = sanitizeId(`${safeProjectId}-v${nextVersion}-${Date.now()}`).slice(0, 120);

  const safeTitle = submissionData.title.trim().slice(0, 160) || workspace.title;
  const safeProblem = submissionData.problemStatement.trim().slice(0, 2000) || workspace.problemStatement;
  const safeDesc = submissionData.description.trim().slice(0, 3000) || workspace.description;
  const safeSkills = sanitizeStringArray(submissionData.skillsRequired, 12, 100);
  const safeTech = sanitizeStringArray(submissionData.technologies, 12, 100);
  const safeReqs = sanitizeStringArray(submissionData.functionalRequirements, 15, 320);
  const safeOutcome = submissionData.expectedOutcome.trim().slice(0, 1500) || workspace.expectedOutcome;
  const safeCriteria = sanitizeStringArray(submissionData.evaluationCriteria, 15, 320);
  const safeProgress = Math.max(0, Math.min(100, Math.round(Number(submissionData.progressPercent) || 0)));
  const safeNotes = String(submissionData.progressNotes || '').slice(0, 4000);
  const safeCompleted = sanitizeStringArray(submissionData.completedRequirements, 20, 320);
  const safeRepo = String(submissionData.githubRepoUrl || '').trim().slice(0, 500);
  const safeDemo = String(submissionData.liveDemoUrl || '').trim().slice(0, 500);
  const safeFiles = sanitizeProjectFiles(submissionData.uploadedFiles);

  const batch = writeBatch(db);
  const projectRef = doc(db, 'students', studentId, 'projects', safeProjectId);
  const submissionRef = doc(db, 'students', studentId, 'projectSubmissions', submissionId);

  batch.update(projectRef, {
    title: safeTitle,
    problemStatement: safeProblem,
    description: safeDesc,
    skillsRequired: safeSkills,
    technologies: safeTech,
    functionalRequirements: safeReqs,
    expectedOutcome: safeOutcome,
    evaluationCriteria: safeCriteria,
    status: 'submitted',
    progressPercent: safeProgress,
    progressNotes: safeNotes,
    completedRequirements: safeCompleted,
    githubRepoUrl: safeRepo,
    liveDemoUrl: safeDemo,
    uploadedFiles: safeFiles,
    submissionCount: nextVersion,
    lastSubmittedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(submissionRef, {
    studentId,
    projectId: safeProjectId,
    planId: workspace.planId,
    careerTitle: workspace.careerTitle.slice(0, 140),
    projectTitle: safeTitle,
    difficultyLevel: workspace.difficultyLevel,
    version: nextVersion,
    githubRepoUrl: safeRepo,
    liveDemoUrl: safeDemo,
    progressNotes: safeNotes,
    progressPercent: safeProgress,
    completedRequirements: safeCompleted,
    uploadedFiles: safeFiles,
    status: 'submitted',
    submittedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return submissionId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `students/${studentId}/projectSubmissions/${submissionId}`,
      studentId
    );
  }
}

// ── Module 6: AI Project Evaluation Reports ─────────────────────────────────
export function subscribeProjectEvaluations(
  studentId: string,
  onData: (reports: ProjectEvaluationReport[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `students/${studentId}/projectEvaluations`;
  const q = query(
    collection(db, 'students', studentId, 'projectEvaluations'),
    where('studentId', '==', studentId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => ({
          ...(d.data() as Omit<ProjectEvaluationReport, 'id'>),
          id: d.id,
        }))
        .sort((a, b) => getTimestampMillis(b.evaluatedAt) - getTimestampMillis(a.evaluatedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path, studentId);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveProjectEvaluationReport(
  studentId: string,
  submission: ProjectSubmissionRecord,
  evaluation: ProjectEvaluationPayload
): Promise<string> {
  const safeSubmissionId = sanitizeId(submission.id);
  const safeProjectId = sanitizeId(submission.projectId);
  const safePlanId = sanitizeId(submission.planId);
  const evaluationId = sanitizeId(`eval-${safeSubmissionId}-${Date.now()}`).slice(0, 120);
  const path = `students/${studentId}/projectEvaluations/${evaluationId}`;

  const clampInt = (val: unknown, min: number, max: number, fallback: number): number => {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };

  const payload = {
    studentId,
    submissionId: safeSubmissionId,
    projectId: safeProjectId,
    planId: safePlanId,
    careerTitle: String(submission.careerTitle || 'Career Path').slice(0, 140),
    projectTitle: String(submission.projectTitle || 'Student Project').slice(0, 160),
    difficultyLevel: submission.difficultyLevel,
    submissionVersion: clampInt(submission.version, 1, 200, 1),
    overallScore: clampInt(evaluation.overallScore, 0, 100, 60),
    assessmentScores: {
      requirementCompletion: clampInt(evaluation.assessmentScores?.requirementCompletion, 0, 100, 60),
      codeOrganization: clampInt(evaluation.assessmentScores?.codeOrganization, 0, 100, 60),
      codeReadability: clampInt(evaluation.assessmentScores?.codeReadability, 0, 100, 60),
      relevantConcepts: clampInt(evaluation.assessmentScores?.relevantConcepts, 0, 100, 60),
      problemSolvingApproach: clampInt(evaluation.assessmentScores?.problemSolvingApproach, 0, 100, 60),
      automatedVerification: clampInt(evaluation.assessmentScores?.automatedVerification, 0, 100, 50),
    },
    executiveSummary: String(evaluation.executiveSummary || 'Project evaluation summary.').slice(0, 2000) || 'Evaluation summary.',
    personalizedCareerAlignment: String(
      evaluation.personalizedCareerAlignment || 'Aligned with your active career roadmap.'
    ).slice(0, 2000) || 'Career alignment summary.',
    strengths: sanitizeStringArray(evaluation.strengths, 10, 320),
    weaknesses: sanitizeStringArray(evaluation.weaknesses, 10, 320),
    missingRequirements: sanitizeStringArray(evaluation.missingRequirements, 15, 320),
    areasRequiringImprovement: sanitizeStringArray(evaluation.areasRequiringImprovement, 10, 320),
    suggestionsForImprovement: sanitizeStringArray(evaluation.suggestionsForImprovement, 12, 360),
    recommendedTopicsToRevise: (Array.isArray(evaluation.recommendedTopicsToRevise)
      ? evaluation.recommendedTopicsToRevise
      : []
    )
      .slice(0, 10)
      .map((t) => ({
        topic: String(t?.topic || '').slice(0, 120),
        reason: String(t?.reason || '').slice(0, 320),
        roadmapMatch: String(t?.roadmapMatch || '').slice(0, 120),
      })),
    automatedChecks: (Array.isArray(evaluation.automatedChecks) ? evaluation.automatedChecks : [])
      .slice(0, 10)
      .map((c) => ({
        name: String(c?.name || 'Check').slice(0, 120),
        category: String(c?.category || 'Verification').slice(0, 80),
        executed: Boolean(c?.executed),
        status:
          c?.status === 'passed' || c?.status === 'warning' || c?.status === 'failed' || c?.status === 'not_executed'
            ? c.status
            : 'not_executed',
        details: String(c?.details || '').slice(0, 400),
      })),
    sourceInspection: {
      githubAccessible: Boolean(evaluation.sourceInspection?.githubAccessible),
      inspectedFileCount: clampInt(evaluation.sourceInspection?.inspectedFileCount, 0, 100, 0),
      inspectedFiles: sanitizeStringArray(evaluation.sourceInspection?.inspectedFiles || [], 15, 160),
      summary: String(evaluation.sourceInspection?.summary || '').slice(0, 1000),
    },
    evaluatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'students', studentId, 'projectEvaluations', evaluationId), payload);
    return evaluationId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path, studentId);
  }
}
