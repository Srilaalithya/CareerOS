import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildCareerPlanDocFields,
  buildProfileFingerprint,
  buildProjectEvaluationDocFields,
  buildRoadmapSkillDocFields,
  buildSkillResourcesDocFields,
  clampInt,
  generateStudentId,
  isValidStudentIdFormat,
  normalizeStudentId,
  sanitizeChecklistItems,
  sanitizeId,
  sanitizeProjectFiles,
  sanitizeStringArray,
} from '../src/utils/careerHelpers';
import {
  buildEvaluationReportMarkdown,
  formatBytes,
  formatFirestoreTimestamp,
  getScoreDescriptor,
  getTimestampMillis,
  isValidGitHubRepoUrl,
  isValidHttpsUrl,
  splitCsv,
  splitLines,
} from '../src/utils/formatters';
import { DIRTY_DOZEN_TESTS } from '../firestore.rules.test';
import type {
  CareerSuggestion,
  ProjectEvaluationReport,
  ProjectSubmissionRecord,
  StudentProfile,
} from '../src/types/career';

const BASE_URL = process.env.CAREEROS_BASE_URL || 'http://127.0.0.1:3000';

// ── 1. Unit Tests: Identity, Sanitization & Fingerprinting ───────────────────
test('Student ID generation, normalization, and format validation', () => {
  for (let i = 0; i < 10; i++) {
    const generated = generateStudentId();
    assert.match(generated, /^COS-[A-Z0-9]{10}$/);
    assert.equal(isValidStudentIdFormat(generated), true);
  }

  assert.equal(normalizeStudentId('  cos- 7k9m 2p4q8r '), 'COS-7K9M2P4Q8R');
  assert.equal(isValidStudentIdFormat('COS-7K9M2P4Q8R'), true);
  assert.equal(isValidStudentIdFormat('COS-12345'), false); // too short (< 6 after prefix)
  assert.equal(isValidStudentIdFormat('INVALID-123456'), false);
  assert.equal(isValidStudentIdFormat('COS-bad!id'), false);
});

test('sanitizeId, sanitizeStringArray, and clampInt enforce Firestore bounds', () => {
  assert.equal(sanitizeId('  Full Stack / Node.js Developer! '), 'full-stack-node-js-developer');
  assert.ok(sanitizeId('!!!').startsWith('item-'));

  const deduped = sanitizeStringArray(
    ['React', 'react', '  TypeScript  ', '', 'Node.js', 'SQL', 'Docker'],
    4,
    20
  );
  assert.deepEqual(deduped, ['React', 'TypeScript', 'Node.js', 'SQL']);

  assert.equal(clampInt('150', 0, 100, 60), 100);
  assert.equal(clampInt(-5, 0, 100, 60), 0);
  assert.equal(clampInt('not-a-number', 0, 100, 60), 60);
});

test('buildProfileFingerprint is order-insensitive and bounded to <= 155 chars', () => {
  const base: StudentProfile = {
    studentId: 'COS-TEST123456',
    name: 'Aarav',
    yearOfStudy: '3rd Year',
    branch: 'Computer Science',
    skillLevel: 'Intermediate',
    currentSkills: ['TypeScript', 'React', 'SQL'],
    areasOfInterest: ['Backend', 'AI'],
    careerInterests: ['Full Stack Engineer'],
  };
  const reordered: StudentProfile = {
    ...base,
    currentSkills: ['SQL', 'React', 'TypeScript'],
    areasOfInterest: ['AI', 'Backend'],
  };
  assert.equal(buildProfileFingerprint(base), buildProfileFingerprint(reordered));
  assert.ok(buildProfileFingerprint(base).length > 0);
  assert.ok(buildProfileFingerprint(base).length <= 155);
});

// ── 2. Unit Tests: Formatters, URL Validation & Markdown Export ──────────────
test('URL, GitHub repository, and text splitters reject unsafe URLs', () => {
  assert.equal(isValidHttpsUrl('https://react.dev/learn'), true);
  assert.equal(isValidHttpsUrl('http://react.dev/learn'), false);
  assert.equal(isValidHttpsUrl('https://localhost:3000/app'), false);
  assert.equal(isValidHttpsUrl('https://127.0.0.1/test'), false);
  assert.equal(isValidHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpsUrl('   '), false);

  assert.equal(isValidGitHubRepoUrl('https://github.com/vercel/next.js'), true);
  assert.equal(isValidGitHubRepoUrl('https://gitlab.com/org/repo'), true);
  assert.equal(isValidGitHubRepoUrl('https://github.com/onlyowner'), false);
  assert.equal(isValidGitHubRepoUrl('http://github.com/user/repo'), false);
  assert.equal(isValidGitHubRepoUrl('https://example.com/user/repo'), false);

  assert.deepEqual(splitLines('  Req 1 \n\n Req 2 \r\n Req 3 '), ['Req 1', 'Req 2', 'Req 3']);
  assert.deepEqual(splitCsv(' React, TypeScript , , Node.js '), ['React', 'TypeScript', 'Node.js']);
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(-10), '0 B');
});

test('Timestamp utilities, score descriptors, and evaluation report markdown export work', () => {
  const fakeTimestamp = {
    toDate: () => new Date('2026-06-01T10:30:00Z'),
    toMillis: () => 1780309800000,
  };
  assert.equal(getTimestampMillis(fakeTimestamp), 1780309800000);
  assert.equal(getTimestampMillis(null), 0);
  assert.notEqual(formatFirestoreTimestamp(fakeTimestamp), 'Just now');
  assert.equal(formatFirestoreTimestamp(undefined), 'Just now');

  assert.equal(getScoreDescriptor(90).label, 'Internship Ready');
  assert.equal(getScoreDescriptor(75).label, 'Strong Foundation');
  assert.equal(getScoreDescriptor(55).label, 'Developing');
  assert.equal(getScoreDescriptor(35).label, 'Needs Revision');

  const sampleReport: ProjectEvaluationReport = {
    id: 'eval-1',
    studentId: 'COS-TEST123456',
    submissionId: 'sub-1',
    projectId: 'proj-1',
    planId: 'plan-1',
    careerTitle: 'Backend Engineer',
    projectTitle: 'REST Task Service',
    difficultyLevel: 'Intermediate',
    submissionVersion: 2,
    overallScore: 82,
    assessmentScores: {
      requirementCompletion: 85,
      codeOrganization: 80,
      codeReadability: 84,
      relevantConcepts: 82,
      problemSolvingApproach: 80,
      automatedVerification: 78,
    },
    executiveSummary: 'Well-structured TypeScript REST API.',
    personalizedCareerAlignment: 'Matches Backend Engineer Core Stack.',
    strengths: ['Clean Express route separation'],
    weaknesses: ['Missing automated test suite'],
    missingRequirements: [],
    areasRequiringImprovement: ['Add integration tests'],
    suggestionsForImprovement: ['Add vitest or node:test coverage'],
    recommendedTopicsToRevise: [
      { topic: 'API Testing', reason: 'Verify endpoints automatically', roadmapMatch: 'Testing' },
    ],
    automatedChecks: [
      {
        name: 'JS/TS Static Syntax Verification',
        category: 'Syntax',
        executed: true,
        status: 'passed',
        details: 'Parsed cleanly.',
      },
    ],
    sourceInspection: {
      githubAccessible: true,
      inspectedFileCount: 2,
      inspectedFiles: ['src/index.ts', 'package.json'],
      summary: 'Inspected 2 files.',
    },
    evaluatedAt: fakeTimestamp,
  };

  const md = buildEvaluationReportMarkdown(sampleReport);
  assert.match(md, /# Project Evaluation Report: REST Task Service/);
  assert.match(md, /Overall Score:\*\* 82 \/ 100/);
  assert.match(md, /JS\/TS Static Syntax Verification/);
  assert.match(md, /API Testing/);
});

// ── 3. Unit Tests: Firestore Rule Alignment for Payload Builders ─────────────
test('Firestore payload builders guarantee non-empty strings and bounded collections', () => {
  const career: CareerSuggestion = {
    id: 'backend-eng',
    title: 'Backend Engineer',
    fitSummary: '',
    jobDescription: '',
    requiredSkills: ['Node.js', 'SQL'],
    matchedSkills: [],
    missingSkills: ['SQL'],
    difficultyLevel: 'Accessible Now',
    internshipOutlook: 'Strong',
  };

  const planDoc = buildCareerPlanDocFields('COS-TEST123456', career, '', 5);
  assert.ok(planDoc.jobDescription.length >= 1 && planDoc.jobDescription.length <= 2000);
  assert.ok(planDoc.summary.length >= 1 && planDoc.summary.length <= 2000);
  assert.equal(planDoc.totalSkillsCount, 5);

  const skillBuilt = buildRoadmapSkillDocFields(
    'COS-TEST123456',
    'plan-1',
    {
      id: 'node',
      name: 'Node.js APIs',
      phase: 'Core Stack',
      priorityOrder: 1,
      category: 'required',
      whyItMatters: '',
      learningOpportunity: '',
      estimatedHours: 999,
      checklist: [{ id: 'c1', label: '   ', completed: false }],
      notes: '',
      isCompleted: false,
    },
    0
  );
  assert.ok(skillBuilt.docData.whyItMatters.length >= 1);
  assert.ok(skillBuilt.docData.learningOpportunity.length >= 1);
  assert.equal(skillBuilt.docData.estimatedHours, 500);
  assert.equal(skillBuilt.docData.checklist.length, 1);
  assert.ok(skillBuilt.docData.checklist[0].label.length >= 1);

  const checklistTooMany = Array.from({ length: 15 }, (_, idx) => ({
    id: `item-${idx}`,
    label: `Milestone ${idx + 1}`,
    completed: idx % 2 === 0,
  }));
  assert.equal(sanitizeChecklistItems(checklistTooMany).length, 10);

  const resDoc = buildSkillResourcesDocFields('SQL', {
    studySummary: '',
    resources: [],
    groundingSources: [],
  });
  assert.ok(resDoc.studySummary.length >= 1);

  const files = sanitizeProjectFiles(
    Array.from({ length: 8 }, (_, idx) => ({
      name: `file-${idx}.ts`,
      size: -5,
      mimeType: '',
      uploadedAt: '',
    }))
  );
  assert.equal(files.length, 5);
  assert.equal(files[0].size, 0);

  const sub: ProjectSubmissionRecord = {
    id: 'sub-1',
    studentId: 'COS-TEST123456',
    projectId: 'proj-1',
    planId: 'plan-1',
    careerTitle: 'Backend Engineer',
    projectTitle: 'API Project',
    difficultyLevel: 'Beginner',
    version: 1,
    githubRepoUrl: '',
    liveDemoUrl: '',
    progressNotes: '',
    progressPercent: 100,
    completedRequirements: [],
    uploadedFiles: [],
    status: 'submitted',
  };
  const evalDoc = buildProjectEvaluationDocFields('COS-TEST123456', sub, {
    overallScore: 140,
    assessmentScores: {
      requirementCompletion: -10,
      codeOrganization: 80,
      codeReadability: 85,
      relevantConcepts: 75,
      problemSolvingApproach: 78,
      automatedVerification: 50,
    },
    executiveSummary: '',
    personalizedCareerAlignment: '',
    strengths: [],
    weaknesses: [],
    missingRequirements: [],
    areasRequiringImprovement: [],
    suggestionsForImprovement: [],
    recommendedTopicsToRevise: [],
    automatedChecks: [],
    sourceInspection: {
      githubAccessible: false,
      inspectedFileCount: 0,
      inspectedFiles: [],
      summary: '',
    },
  });
  assert.equal(evalDoc.overallScore, 100);
  assert.equal(evalDoc.assessmentScores.requirementCompletion, 0);
  assert.ok(evalDoc.executiveSummary.length >= 1);
  assert.ok(evalDoc.personalizedCareerAlignment.length >= 1);
});

// ── 4. Security Rules & Blueprint Integrity Checks ───────────────────────────
test('Firestore rules enforce deny-all fallback, immutable history, and blueprint entity parity', () => {
  const rootDir = process.cwd();
  const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  const blueprint = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'firebase-blueprint.json'), 'utf8')
  ) as { entities: Record<string, unknown> };

  assert.match(rulesText, /match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/);
  assert.match(rulesText, /match \/students\/\{studentId\}[\s\S]*allow list: if false;/);
  assert.match(rulesText, /allow delete: if false;/);
  assert.match(rulesText, /match \/projectSubmissions\/\{submissionId\}[\s\S]*allow update: if false;/);
  assert.match(rulesText, /match \/projectEvaluations\/\{evaluationId\}[\s\S]*allow update: if false;/);
  assert.match(rulesText, /function hasValidStudentParent/);
  assert.match(rulesText, /function hasValidPlanParent/);

  for (const entityName of Object.keys(blueprint.entities)) {
    assert.ok(
      rulesText.includes(`isValid${entityName}`),
      `Expected validator isValid${entityName} in firestore.rules`
    );
  }
  assert.equal(DIRTY_DOZEN_TESTS.length, 12);
});

// ── 5. Live Integration Tests Against Running CareerOS Server (Port 3000) ────
test('SPA shell, health endpoint, JSON 404 handler, and API 400 validation guards', async () => {
  const htmlRes = await fetch(`${BASE_URL}/`);
  assert.equal(htmlRes.status, 200);
  const htmlText = await htmlRes.text();
  assert.match(htmlText, /<title>CareerOS/i);

  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; service: string };
  assert.deepEqual(healthJson, { ok: true, service: 'careeros-api' });

  const notFoundRes = await fetch(`${BASE_URL}/api/non-existent-route`);
  assert.equal(notFoundRes.status, 404);
  const notFoundJson = (await notFoundRes.json()) as { error: string };
  assert.ok(notFoundJson.error);

  const badRequests: Array<[string, Record<string, unknown>]> = [
    ['/api/careers/suggest', {}],
    ['/api/roadmap/generate', { studentProfile: {} }],
    ['/api/skills/resources', {}],
    ['/api/projects/suggest', { activePlan: {} }],
    ['/api/projects/evaluate', { submission: {} }],
  ];

  for (const [endpoint, body] of badRequests) {
    const res = await fetch(`${BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400, `Expected 400 validation error for ${endpoint}`);
    const data = (await res.json()) as { error?: string };
    assert.ok(data.error && data.error.length > 0);
  }
});

test('Live AI end-to-end feature suite (Module 2 through Module 6)', { timeout: 120000 }, async () => {
  const sampleProfile = {
    name: 'Test Student',
    yearOfStudy: '2nd Year',
    branch: 'Computer Science',
    skillLevel: 'Intermediate',
    currentSkills: ['JavaScript', 'HTML', 'CSS', 'Git'],
    areasOfInterest: ['Web Development', 'APIs'],
    careerInterests: ['Full Stack Engineer'],
  };

  // Module 2: Career Suggestions
  const careerRes = await fetch(`${BASE_URL}/api/careers/suggest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sampleProfile),
  });
  assert.equal(careerRes.status, 200);
  const careerData = (await careerRes.json()) as { suggestions: CareerSuggestion[] };
  assert.ok(Array.isArray(careerData.suggestions) && careerData.suggestions.length >= 1);
  const firstCareer = careerData.suggestions[0];
  assert.ok(firstCareer.title && firstCareer.jobDescription);

  // Module 3: Roadmap Generation
  const roadmapRes = await fetch(`${BASE_URL}/api/roadmap/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentProfile: sampleProfile,
      selectedCareer: firstCareer,
    }),
  });
  assert.equal(roadmapRes.status, 200);
  const roadmapData = (await roadmapRes.json()) as {
    summary: string;
    skills: Array<{
      id: string;
      name: string;
      phase: string;
      whyItMatters: string;
      learningOpportunity: string;
      checklist: Array<{ id: string; label: string }>;
    }>;
  };
  assert.ok(roadmapData.summary.trim().length > 0);
  assert.ok(Array.isArray(roadmapData.skills) && roadmapData.skills.length >= 3);
  for (const s of roadmapData.skills) {
    assert.ok(['Foundations', 'Core Stack', 'Internship Readiness'].includes(s.phase));
    assert.ok(s.whyItMatters.trim().length > 0);
    assert.ok(s.learningOpportunity.trim().length > 0);
    assert.ok(Array.isArray(s.checklist) && s.checklist.length >= 1);
  }

  // Module 4: Verified Free Learning Resources
  const resRes = await fetch(`${BASE_URL}/api/skills/resources`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      skillName: roadmapData.skills[0].name,
      careerTitle: firstCareer.title,
      skillLevel: sampleProfile.skillLevel,
      phase: roadmapData.skills[0].phase,
    }),
  });
  assert.equal(resRes.status, 200);
  const resData = (await resRes.json()) as {
    studySummary: string;
    resources: Array<{ title: string; url: string; isFree: boolean }>;
    groundingSources: Array<{ title: string; url: string }>;
  };
  assert.ok(resData.studySummary.trim().length > 0);
  assert.ok(Array.isArray(resData.resources) && resData.resources.length >= 1);
  for (const item of resData.resources) {
    assert.ok(item.url.startsWith('https://'));
  }

  // Module 5: 3-Tier Project Suggestions
  const projSuggestRes = await fetch(`${BASE_URL}/api/projects/suggest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentProfile: sampleProfile,
      activePlan: {
        careerTitle: firstCareer.title,
        summary: roadmapData.summary,
        jobDescription: firstCareer.jobDescription,
        skills: roadmapData.skills.map((s) => s.name),
      },
    }),
  });
  assert.equal(projSuggestRes.status, 200);
  const projSuggestData = (await projSuggestRes.json()) as {
    projects: Array<{
      id: string;
      title: string;
      difficultyLevel: string;
      functionalRequirements: string[];
      evaluationCriteria: string[];
    }>;
  };
  assert.equal(projSuggestData.projects.length, 3);
  assert.deepEqual(
    projSuggestData.projects.map((p) => p.difficultyLevel),
    ['Beginner', 'Intermediate', 'Advanced']
  );

  // Module 6: AI Project Evaluation with real uploaded source + SSRF guard check + honesty verification
  const tsCode = `export function sumScores(values: number[]): number {\n  return values.reduce((acc, v) => acc + v, 0);\n}\n`;
  const pkgJson = JSON.stringify({ name: 'demo-app', scripts: { test: 'node --test' } }, null, 2);
  const readme = `# Demo App\nImplements sumScores utility cleanly.\n`;

  const toDataUrl = (mime: string, text: string) =>
    `data:${mime};base64,${Buffer.from(text, 'utf8').toString('base64')}`;

  const evalRes = await fetch(`${BASE_URL}/api/projects/evaluate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentProfile: sampleProfile,
      careerTitle: firstCareer.title,
      roadmapSkills: roadmapData.skills.slice(0, 5),
      projectSpec: projSuggestData.projects[0],
      submission: {
        id: 'test-sub-1',
        projectTitle: projSuggestData.projects[0].title,
        difficultyLevel: 'Beginner',
        careerTitle: firstCareer.title,
        version: 1,
        progressPercent: 90,
        progressNotes: 'Implemented core helper with TypeScript and package manifest.',
        completedRequirements: projSuggestData.projects[0].functionalRequirements.slice(0, 2),
        githubRepoUrl: '',
        liveDemoUrl: 'https://127.0.0.1/internal-secret',
        uploadedFiles: [
          {
            name: 'index.ts',
            size: Buffer.byteLength(tsCode),
            mimeType: 'text/typescript',
            contentDataUrl: toDataUrl('text/typescript', tsCode),
            uploadedAt: new Date().toISOString(),
          },
          {
            name: 'package.json',
            size: Buffer.byteLength(pkgJson),
            mimeType: 'application/json',
            contentDataUrl: toDataUrl('application/json', pkgJson),
            uploadedAt: new Date().toISOString(),
          },
          {
            name: 'README.md',
            size: Buffer.byteLength(readme),
            mimeType: 'text/markdown',
            contentDataUrl: toDataUrl('text/markdown', readme),
            uploadedAt: new Date().toISOString(),
          },
        ],
      },
    }),
  });
  assert.equal(evalRes.status, 200);
  const evalData = (await evalRes.json()) as {
    evaluation: {
      overallScore: number;
      assessmentScores: Record<string, number>;
      executiveSummary: string;
      personalizedCareerAlignment: string;
      automatedChecks: Array<{
        name: string;
        executed: boolean;
        status: string;
        details: string;
      }>;
      sourceInspection: { inspectedFileCount: number; inspectedFiles: string[] };
      recommendedTopicsToRevise: Array<{ topic: string; reason: string }>;
    };
  };

  const ev = evalData.evaluation;
  assert.ok(ev.overallScore >= 0 && ev.overallScore <= 100);
  assert.equal(ev.sourceInspection.inspectedFileCount, 3);
  assert.ok(ev.recommendedTopicsToRevise.length >= 1);

  const syntaxCheck = ev.automatedChecks.find((c) => c.name === 'JS/TS Static Syntax Verification');
  assert.equal(syntaxCheck?.executed, true);
  assert.equal(syntaxCheck?.status, 'passed');

  const manifestCheck = ev.automatedChecks.find((c) => c.name === 'Manifest & JSON Schema Parse');
  assert.equal(manifestCheck?.executed, true);
  assert.equal(manifestCheck?.status, 'passed');

  const runtimeTestCheck = ev.automatedChecks.find((c) => c.name === 'Runtime Test Suite Execution');
  assert.equal(runtimeTestCheck?.executed, false);
  assert.equal(runtimeTestCheck?.status, 'not_executed');

  const ssrfDemoCheck = ev.automatedChecks.find((c) => c.name === 'Live Demo URL Reachability');
  assert.equal(ssrfDemoCheck?.executed, false);
  assert.equal(ssrfDemoCheck?.status, 'not_executed');
});
