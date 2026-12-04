import type { ProjectEvaluationReport } from '../types/career';

export function getTimestampMillis(val: unknown): number {
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val instanceof Date) {
    return val.getTime();
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  return 0;
}

export function formatFirestoreTimestamp(ts: unknown): string {
  if (
    ts &&
    typeof ts === 'object' &&
    'toDate' in ts &&
    typeof (ts as { toDate: unknown }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (ts instanceof Date) {
    return ts.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Just now';
}

export function formatBytes(bytes: number): string {
  const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safeBytes < 1024) return `${Math.round(safeBytes)} B`;
  return `${(safeBytes / 1024).toFixed(1)} KB`;
}

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isValidGitHubRepoUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' ||
        parsed.hostname === 'www.github.com' ||
        parsed.hostname === 'gitlab.com' ||
        parsed.hostname === 'bitbucket.org') &&
      parsed.pathname.split('/').filter(Boolean).length >= 2
    );
  } catch {
    return false;
  }
}

export function splitLines(text: string): string[] {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function splitCsv(text: string): string[] {
  return String(text || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function getScoreDescriptor(score: number): {
  label: string;
  barClass: string;
  textClass: string;
} {
  if (score >= 85) {
    return {
      label: 'Internship Ready',
      barClass: 'bg-emerald-600',
      textClass: 'text-emerald-700',
    };
  }
  if (score >= 70) {
    return {
      label: 'Strong Foundation',
      barClass: 'bg-blue-700',
      textClass: 'text-blue-700',
    };
  }
  if (score >= 50) {
    return {
      label: 'Developing',
      barClass: 'bg-amber-600',
      textClass: 'text-amber-700',
    };
  }
  return {
    label: 'Needs Revision',
    barClass: 'bg-red-600',
    textClass: 'text-red-700',
  };
}

export function buildEvaluationReportMarkdown(report: ProjectEvaluationReport): string {
  const lines: string[] = [
    `# Project Evaluation Report: ${report.projectTitle}`,
    ``,
    `- **Career Path:** ${report.careerTitle}`,
    `- **Submission Version:** v${report.submissionVersion} (${report.difficultyLevel})`,
    `- **Overall Score:** ${report.overallScore} / 100 (${getScoreDescriptor(report.overallScore).label})`,
    `- **Evaluated:** ${formatFirestoreTimestamp(report.evaluatedAt)}`,
    ``,
    `## Executive Assessment`,
    report.executiveSummary,
    ``,
    `## Personalized Career & Roadmap Alignment`,
    report.personalizedCareerAlignment,
    ``,
    `## Rubric Breakdown`,
    `- Requirement Completion: ${report.assessmentScores.requirementCompletion}/100`,
    `- Code Organization: ${report.assessmentScores.codeOrganization}/100`,
    `- Code Readability: ${report.assessmentScores.codeReadability}/100`,
    `- Use of Relevant Concepts: ${report.assessmentScores.relevantConcepts}/100`,
    `- Problem-Solving Approach: ${report.assessmentScores.problemSolvingApproach}/100`,
    `- Objective Checks & Testability: ${report.assessmentScores.automatedVerification}/100`,
    ``,
    `## Automated Checks & Source Verification`,
    report.sourceInspection?.summary || 'Source verification summary unavailable.',
  ];

  for (const check of report.automatedChecks || []) {
    lines.push(`- **${check.name}** (${check.category}) [${check.status}]: ${check.details}`);
  }

  if ((report.strengths || []).length > 0) {
    lines.push('', '## Strengths', ...report.strengths.map((s) => `- ${s}`));
  }
  if ((report.weaknesses || []).length > 0) {
    lines.push('', '## Weaknesses', ...report.weaknesses.map((w) => `- ${w}`));
  }
  if ((report.missingRequirements || []).length > 0) {
    lines.push(
      '',
      '## Missing Requirements',
      ...report.missingRequirements.map((m) => `- ${m}`)
    );
  }
  if ((report.suggestionsForImprovement || []).length > 0) {
    lines.push(
      '',
      '## Actionable Suggestions',
      ...report.suggestionsForImprovement.map((s, idx) => `${idx + 1}. ${s}`)
    );
  }
  if ((report.recommendedTopicsToRevise || []).length > 0) {
    lines.push(
      '',
      '## Recommended Topics to Revise',
      ...report.recommendedTopicsToRevise.map(
        (t) => `- **${t.topic}**${t.roadmapMatch ? ` (${t.roadmapMatch})` : ''}: ${t.reason}`
      )
    );
  }

  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document !== 'undefined' && document.body) {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  }

  return false;
}

