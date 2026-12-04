import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FAST_MODEL = 'gemini-3.1-flash-lite';
let searchGroundingCooldownUntil = 0;
const modelQuotaCooldownUntil = new Map<string, number>();
const modelTransientCooldownUntil = new Map<string, number>();

interface CacheEntry<T = unknown> {
  expiresAt: number;
  value: T;
}

const RESPONSE_CACHE_TTL_MS = 3 * 60 * 1000;
const RESPONSE_CACHE_MAX_ENTRIES = 60;
const aiResponseCache = new Map<string, CacheEntry>();
const aiInFlightRequests = new Map<string, Promise<unknown>>();

function getCachedResponse<T>(key: string): T | undefined {
  const entry = aiResponseCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    aiResponseCache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

function setCachedResponse<T>(key: string, value: T): void {
  if (aiResponseCache.size >= RESPONSE_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(key, {
    expiresAt: Date.now() + RESPONSE_CACHE_TTL_MS,
    value,
  });
}

async function runWithResponseCache<T>(
  key: string,
  bypassCache: boolean,
  producer: () => Promise<T>
): Promise<{ data: T; cacheStatus: 'HIT' | 'COALESCED' | 'MISS' | 'BYPASS' }> {
  if (!bypassCache) {
    const cached = getCachedResponse<T>(key);
    if (cached !== undefined) {
      return { data: cached, cacheStatus: 'HIT' };
    }
    const existingFlight = aiInFlightRequests.get(key) as Promise<T> | undefined;
    if (existingFlight) {
      const data = await existingFlight;
      return { data, cacheStatus: 'COALESCED' };
    }
  }

  const flight = producer()
    .then((result) => {
      setCachedResponse(key, result);
      return result;
    })
    .finally(() => {
      if (aiInFlightRequests.get(key) === flight) {
        aiInFlightRequests.delete(key);
      }
    });

  aiInFlightRequests.set(key, flight);
  const data = await flight;
  return { data, cacheStatus: bypassCache ? 'BYPASS' : 'MISS' };
}

let cachedAiKey = '';
let cachedAiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

function isDailyQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('free_tier_requests') ||
    msg.includes('Quota exceeded') ||
    msg.includes('limit: 0') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429')
  );
}

function isModelNotFoundError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes('404') || msg.includes('NOT_FOUND') || msg.includes('not found');
}

function isTransientError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateContentFast<T>(
  runForModel: (model: string, thinkingLevel: ThinkingLevel | undefined) => Promise<T>,
  optionsOrBudget?: number | { budgetMs?: number; preferFastModel?: boolean }
): Promise<T> {
  const opts =
    typeof optionsOrBudget === 'number'
      ? { budgetMs: optionsOrBudget, preferFastModel: false }
      : { budgetMs: optionsOrBudget?.budgetMs ?? 15000, preferFastModel: Boolean(optionsOrBudget?.preferFastModel) };

  const deadline = Date.now() + Math.max(5000, opts.budgetMs);
  const candidates: Array<{ model: string; thinking: ThinkingLevel | undefined; capMs: number }> =
    opts.preferFastModel
      ? [
          { model: FAST_MODEL, thinking: undefined, capMs: 7500 },
          { model: PRIMARY_MODEL, thinking: ThinkingLevel.LOW, capMs: 8500 },
        ]
      : [
          { model: PRIMARY_MODEL, thinking: ThinkingLevel.LOW, capMs: 8500 },
          { model: FAST_MODEL, thinking: undefined, capMs: 7500 },
        ];

  const now = Date.now();
  const bothTransientCooldown =
    (modelTransientCooldownUntil.get(PRIMARY_MODEL) || 0) > now &&
    (modelTransientCooldownUntil.get(FAST_MODEL) || 0) > now;

  let lastErr: unknown;
  let attemptsRun = 0;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const quotaCooldown = modelQuotaCooldownUntil.get(candidate.model) || 0;
    if (Date.now() < quotaCooldown) {
      continue;
    }

    // If one model just returned 503/timeout, route around it for 45s unless both models are on cooldown
    const transientCooldown = modelTransientCooldownUntil.get(candidate.model) || 0;
    if (!bothTransientCooldown && Date.now() < transientCooldown && attemptsRun === 0) {
      const altModel = candidate.model === PRIMARY_MODEL ? FAST_MODEL : PRIMARY_MODEL;
      const altTransient = modelTransientCooldownUntil.get(altModel) || 0;
      const altQuota = modelQuotaCooldownUntil.get(altModel) || 0;
      if (Date.now() >= altTransient && Date.now() >= altQuota) {
        continue;
      }
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 1200) {
      break;
    }

    attemptsRun++;
    const attemptTimeout = Math.max(2500, Math.min(candidate.capMs, deadline - Date.now()));
    try {
      const res = await withTimeout(
        runForModel(candidate.model, candidate.thinking),
        attemptTimeout,
        `Gemini (${candidate.model})`
      );
      modelTransientCooldownUntil.delete(candidate.model);
      return res;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`Gemini attempt ${i + 1} (${candidate.model}) failed:`, msg.slice(0, 220));

      if (isDailyQuotaError(err)) {
        modelQuotaCooldownUntil.set(candidate.model, Date.now() + 5 * 60 * 1000);
        continue;
      }
      if (isModelNotFoundError(err)) {
        modelQuotaCooldownUntil.set(candidate.model, Date.now() + 10 * 60 * 1000);
        continue;
      }
      if (isTransientError(err)) {
        modelTransientCooldownUntil.set(candidate.model, Date.now() + 45 * 1000);
        continue;
      }
      throw err;
    }
  }

  if (lastErr) {
    throw lastErr;
  }
  const quotaErr = new Error(
    'Free-tier daily Gemini API quota exceeded on configured models. Add a billing-enabled API key in Settings > Secrets or try again after quota reset.'
  ) as Error & { status?: number };
  quotaErr.status = 429;
  throw quotaErr;
}

function parseJsonSafe<T>(rawText: string, fallback: T): T {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      try {
        return JSON.parse(cleaned.slice(objStart, objEnd + 1)) as T;
      } catch {
        // continue
      }
    }
    const arrStart = cleaned.indexOf('[');
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      try {
        return JSON.parse(cleaned.slice(arrStart, arrEnd + 1)) as T;
      } catch {
        // continue
      }
    }
    return fallback;
  }
}

function sanitizeSlug(raw: string, fallbackPrefix: string, index: number): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned.length >= 2 ? cleaned : `${fallbackPrefix}-${index + 1}`;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafePublicUrl(rawUrl: string): boolean {
  if (!isValidHttpUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254' ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^fc00:|^fe80:/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function formatGeminiError(error: unknown): { status: number; message: string } {
  const errObj = error as { status?: number; message?: string };
  let rawMessage = errObj?.message || 'Unexpected error communicating with Gemini AI.';

  try {
    const parsed = JSON.parse(rawMessage);
    if (parsed?.error?.message) {
      rawMessage = String(parsed.error.message);
    }
  } catch {
    // Keep original message string
  }

  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'Gemini API authentication failed. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429') || rawMessage.includes('Quota exceeded')) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached for your current key. Select a billing-enabled API key in Settings > Secrets to increase quota, or wait for the free-tier limit to reset.',
    };
  }
  if (
    rawMessage.includes('503') ||
    rawMessage.includes('UNAVAILABLE') ||
    rawMessage.includes('high demand') ||
    rawMessage.includes('timed out')
  ) {
    return {
      status: 503,
      message: 'The AI service is experiencing temporary high demand. Please click Retry in a moment.',
    };
  }
  if (errObj?.status) {
    return { status: errObj.status, message: rawMessage };
  }
  return { status: 502, message: rawMessage };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', (_req, res, next) => {
    const startedAt = Date.now();
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (!res.headersSent) {
        res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
      }
      return origJson(body);
    }) as typeof res.json;
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'careeros-api' });
  });

  // ── Module 2: Personalized Career Suggestions ─────────────────────────────
  app.post('/api/careers/suggest', async (req, res) => {
    try {
      const {
        name,
        yearOfStudy,
        branch,
        skillLevel,
        currentSkills,
        areasOfInterest,
        careerInterests,
        forceRefresh,
      } = req.body || {};

      if (!name || !yearOfStudy) {
        return res.status(400).json({ error: 'Student name and year of study are required.' });
      }

      const ai = getGeminiClient();
      const cacheKey = JSON.stringify([
        'careers',
        String(yearOfStudy),
        String(branch || '').trim().toLowerCase(),
        String(skillLevel || ''),
        Array.isArray(currentSkills) ? currentSkills.map((s) => String(s).trim().toLowerCase()).sort() : [],
        Array.isArray(areasOfInterest) ? areasOfInterest.map((s) => String(s).trim().toLowerCase()).sort() : [],
        Array.isArray(careerInterests) ? careerInterests.map((s) => String(s).trim().toLowerCase()).sort() : [],
      ]);

      const { data: suggestions, cacheStatus } = await runWithResponseCache(
        cacheKey,
        Boolean(forceRefresh),
        async () => {
          const prompt = [
            `You are an expert university career advisor helping a college student discover realistic, high-growth tech and interdisciplinary career paths.`,
            `Student Profile:`,
            `- Name: ${String(name).slice(0, 100)}`,
            `- Year of Study: ${String(yearOfStudy)}`,
            `- Academic Branch / Major: ${String(branch || 'General Engineering / Computing').slice(0, 100)}`,
            `- Self-Assessed Skill Level: ${String(skillLevel || 'Beginner')}`,
            `- Current Skills Known: ${Array.isArray(currentSkills) && currentSkills.length > 0 ? currentSkills.join(', ') : 'None listed yet (starting fresh)'}`,
            `- Areas of Interest: ${Array.isArray(areasOfInterest) && areasOfInterest.length > 0 ? areasOfInterest.join(', ') : 'Open to exploration'}`,
            `- Career Interests: ${Array.isArray(careerInterests) && careerInterests.length > 0 ? careerInterests.join(', ') : 'Open to suggestions'}`,
            ``,
            `Generate 4 to 5 distinct, personalized career path recommendations tailored to this student.`,
            `Include well-known internship-friendly roles (such as Frontend Developer, Full Stack Developer, AI/ML Engineer, Data Scientist, Backend Engineer, Cloud Engineer, etc.) when relevant to their interests and abilities, plus adjacent paths they would thrive in.`,
            `For each career path, clearly separate matchedSkills (from their existing skills) vs missingSkills (skills they need to learn), provide an accurate jobDescription tailored to college/internship/entry-level reality, and provide actionable internshipOutlook guidance.`,
          ].join('\n');

          const response = await generateContentFast((model, thinkingLevel) =>
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
                systemInstruction:
                  'Provide realistic, encouraging, accurate career guidance grounded in current software and tech industry internship expectations. Never fabricate fake company names or unrealistic claims.',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING, description: 'Short kebab-case slug identifier' },
                      title: { type: Type.STRING, description: 'Career role title' },
                      fitSummary: {
                        type: Type.STRING,
                        description: '2-sentence personalized rationale connecting to student profile',
                      },
                      jobDescription: {
                        type: Type.STRING,
                        description: 'Clear 2-3 sentence description of day-to-day role and internship scope',
                      },
                      requiredSkills: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: '6 to 8 core technical and practical skills needed',
                      },
                      matchedSkills: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: 'Subset of skills the student already knows',
                      },
                      missingSkills: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: 'Skills the student still needs to learn or strengthen',
                      },
                      difficultyLevel: {
                        type: Type.STRING,
                        description: 'One of: Accessible Now, Moderate Ramp-Up, Stretch Goal',
                      },
                      internshipOutlook: {
                        type: Type.STRING,
                        description: 'Practical 1-2 sentence advice on becoming internship-ready for this path',
                      },
                    },
                    required: [
                      'id',
                      'title',
                      'fitSummary',
                      'jobDescription',
                      'requiredSkills',
                      'matchedSkills',
                      'missingSkills',
                      'difficultyLevel',
                      'internshipOutlook',
                    ],
                  },
                },
              },
            })
          );

          const rawText = (response.text || '[]').trim();
          const parsedRaw = parseJsonSafe<unknown>(rawText, []);
          const parsed = Array.isArray(parsedRaw)
            ? parsedRaw
            : Array.isArray((parsedRaw as { suggestions?: unknown[] })?.suggestions)
              ? (parsedRaw as { suggestions: unknown[] }).suggestions
              : [];
          if (parsed.length === 0) {
            const emptyErr = new Error('Gemini returned an empty career list. Please try again.') as Error & { status?: number };
            emptyErr.status = 502;
            throw emptyErr;
          }

          return parsed.slice(0, 6).map((item, idx) => {
            const diff =
              item.difficultyLevel === 'Accessible Now' ||
              item.difficultyLevel === 'Moderate Ramp-Up' ||
              item.difficultyLevel === 'Stretch Goal'
                ? item.difficultyLevel
                : 'Moderate Ramp-Up';

            return {
              id: sanitizeSlug(item.id || item.title, 'career', idx),
              title: String(item.title || 'Software Engineer').slice(0, 120),
              fitSummary: String(item.fitSummary || '').slice(0, 600),
              jobDescription: String(item.jobDescription || '').slice(0, 1000),
              requiredSkills: Array.isArray(item.requiredSkills)
                ? item.requiredSkills.map((s: unknown) => String(s).slice(0, 60)).slice(0, 12)
                : [],
              matchedSkills: Array.isArray(item.matchedSkills)
                ? item.matchedSkills.map((s: unknown) => String(s).slice(0, 60)).slice(0, 12)
                : [],
              missingSkills: Array.isArray(item.missingSkills)
                ? item.missingSkills.map((s: unknown) => String(s).slice(0, 60)).slice(0, 12)
                : [],
              difficultyLevel: diff,
              internshipOutlook: String(item.internshipOutlook || '').slice(0, 500),
            };
          });
        }
      );

      res.setHeader('X-Cache', cacheStatus);
      return res.json({ suggestions });
    } catch (error) {
      const { status, message } = formatGeminiError(error);
      return res.status(status).json({ error: message });
    }
  });

  // ── Module 3: Personalized Priority-Ordered Roadmap ───────────────────────
  app.post('/api/roadmap/generate', async (req, res) => {
    try {
      const { studentProfile, selectedCareer } = req.body || {};
      if (!studentProfile || !selectedCareer?.title) {
        return res.status(400).json({ error: 'Student profile and selected career are required.' });
      }

      const ai = getGeminiClient();
      const knownSkills: string[] = Array.isArray(studentProfile.currentSkills)
        ? studentProfile.currentSkills
        : [];

      const prompt = [
        `Build a personalized, priority-ordered skill roadmap for a college student pursuing: ${String(selectedCareer.title)}.`,
        `Career Description: ${String(selectedCareer.jobDescription || '')}`,
        `Target Required Skills: ${Array.isArray(selectedCareer.requiredSkills) ? selectedCareer.requiredSkills.join(', ') : ''}`,
        ``,
        `Student Context:`,
        `- Year of Study: ${String(studentProfile.yearOfStudy)}`,
        `- Academic Branch / Major: ${String(studentProfile.branch || 'General Computing').slice(0, 100)}`,
        `- Skill Level: ${String(studentProfile.skillLevel)}`,
        `- Existing Known Skills: ${knownSkills.length > 0 ? knownSkills.join(', ') : 'None yet'}`,
        `- Areas of Interest: ${Array.isArray(studentProfile.areasOfInterest) ? studentProfile.areasOfInterest.join(', ') : ''}`,
        ``,
        `Requirements:`,
        `1. Create 7 to 9 sequential skills ordered by priorityOrder (1, 2, 3...) across three phases: "Foundations", "Core Stack", and "Internship Readiness".`,
        `2. Explicitly mark skills the student already knows as category: "existing" (with a focused refresher/capstone checklist to verify internship depth), and new skills to learn as category: "required".`,
        `3. For each skill, provide a realistic college-friendly learningOpportunity (e.g., practical mini-project, campus hackathon build, open-source documentation/bug-fix contribution, or structured lab exercise).`,
        `4. For each skill, provide 3 to 5 concrete, actionable checklist items that take the student from theory to practical competence.`,
        `5. Include a futureEvaluationSlot object with projectPromptTitle and readinessCriteria so our upcoming Project Evaluation module can later evaluate student builds on this skill.`,
      ].join('\n');

      const response = await generateContentFast((model, thinkingLevel) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
            systemInstruction:
              'Design a realistic, structured academic-to-industry roadmap for a college student. Prioritize fundamentals before advanced specialization. Keep checklist items concrete and verifiable.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: {
                  type: Type.STRING,
                  description: 'Strategic 2-3 sentence roadmap overview tailored to this student',
                },
                skills: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING, description: 'Short kebab-case slug ID' },
                      name: { type: Type.STRING, description: 'Skill name' },
                      phase: {
                        type: Type.STRING,
                        description: 'Exactly one of: Foundations, Core Stack, Internship Readiness',
                      },
                      priorityOrder: {
                        type: Type.INTEGER,
                        description: 'Sequential priority integer starting at 1',
                      },
                      category: {
                        type: Type.STRING,
                        description: 'Exactly one of: existing, required',
                      },
                      whyItMatters: {
                        type: Type.STRING,
                        description: 'Why this skill sits at this priority step for this career',
                      },
                      learningOpportunity: {
                        type: Type.STRING,
                        description: 'Realistic practical learning opportunity (project, lab, hackathon, OSS)',
                      },
                      estimatedHours: {
                        type: Type.INTEGER,
                        description: 'Estimated study + practice hours (between 4 and 80)',
                      },
                      checklist: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: '3 to 5 concrete sub-tasks or milestones for this skill',
                      },
                      projectPromptTitle: {
                        type: Type.STRING,
                        description: 'Concise practical project title reserved for future evaluation',
                      },
                      readinessCriteria: {
                        type: Type.STRING,
                        description: '1-sentence readiness standard for future project evaluation',
                      },
                    },
                    required: [
                      'id',
                      'name',
                      'phase',
                      'priorityOrder',
                      'category',
                      'whyItMatters',
                      'learningOpportunity',
                      'estimatedHours',
                      'checklist',
                      'projectPromptTitle',
                      'readinessCriteria',
                    ],
                  },
                },
              },
              required: ['summary', 'skills'],
            },
          },
        })
      );

      const rawText = (response.text || '{}').trim();
      const parsed = parseJsonSafe<Record<string, unknown>>(rawText, {});
      const rawSkills = Array.isArray(parsed.skills) ? parsed.skills : [];
      if (rawSkills.length === 0) {
        return res.status(502).json({ error: 'Gemini returned an empty roadmap. Please try again.' });
      }

      const knownLower = knownSkills.map((s) => s.trim().toLowerCase());

      const skills = rawSkills.slice(0, 12).map((skill: Record<string, unknown>, idx: number) => {
        const name = String(skill.name || `Skill ${idx + 1}`).slice(0, 120);
        const phaseRaw = String(skill.phase || '');
        const phase =
          phaseRaw === 'Foundations' || phaseRaw === 'Core Stack' || phaseRaw === 'Internship Readiness'
            ? phaseRaw
            : idx < 3
              ? 'Foundations'
              : idx < 6
                ? 'Core Stack'
                : 'Internship Readiness';

        const matchesKnown = knownLower.some(
          (k) => k && (name.toLowerCase().includes(k) || k.includes(name.toLowerCase()))
        );
        const category =
          skill.category === 'existing' || matchesKnown ? 'existing' : 'required';

        const rawChecklist = Array.isArray(skill.checklist) ? skill.checklist : [];
        const checklist = rawChecklist.slice(0, 8).map((label: unknown, cIdx: number) => ({
          id: `chk-${idx + 1}-${cIdx + 1}`,
          label: String(label).slice(0, 220),
          completed: false,
        }));

        if (checklist.length === 0) {
          checklist.push({
            id: `chk-${idx + 1}-1`,
            label: `Complete core concepts and build a small exercise for ${name}`,
            completed: false,
          });
        }

        const estHoursNum = Number(skill.estimatedHours);
        const estimatedHours = Number.isFinite(estHoursNum)
          ? Math.max(2, Math.min(200, Math.round(estHoursNum)))
          : 15;

        return {
          id: sanitizeSlug(String(skill.id || name), 'skill', idx),
          name,
          phase,
          priorityOrder: idx + 1,
          category,
          whyItMatters: String(skill.whyItMatters || '').slice(0, 900),
          learningOpportunity: String(skill.learningOpportunity || '').slice(0, 900),
          estimatedHours,
          checklist,
          notes: '',
          isCompleted: false,
          futureEvaluationSlot: {
            projectPromptTitle: String(skill.projectPromptTitle || `${name} Practical Build`).slice(0, 140),
            readinessCriteria: String(
              skill.readinessCriteria || `Demonstrate working application of ${name}.`
            ).slice(0, 400),
            evaluationStatus: 'not_started',
          },
        };
      });

      return res.json({
        summary: String(parsed.summary || '').slice(0, 1800),
        skills,
      });
    } catch (error) {
      const { status, message } = formatGeminiError(error);
      return res.status(status).json({ error: message });
    }
  });

  // ── Module 5: 3-Tier Career Project Suggestions ───────────────────────────
  app.post('/api/projects/suggest', async (req, res) => {
    try {
      const { studentProfile, activePlan, forceRefresh } = req.body || {};
      if (!activePlan?.careerTitle) {
        return res.status(400).json({ error: 'Active career plan title is required.' });
      }

      const ai = getGeminiClient();
      const safeCareerTitle = String(activePlan.careerTitle).slice(0, 140);
      const safeRoadmapSkills = Array.isArray(activePlan.skills)
        ? activePlan.skills.slice(0, 20).map((s: unknown) => String(s).slice(0, 80))
        : [];
      const safeYear = String(studentProfile?.yearOfStudy || 'College Student').slice(0, 40);
      const safeBranch = String(studentProfile?.branch || 'Engineering').slice(0, 80);
      const safeSkillLevel = String(studentProfile?.skillLevel || 'Beginner').slice(0, 40);
      const safeCurrentSkills = Array.isArray(studentProfile?.currentSkills)
        ? studentProfile.currentSkills.slice(0, 20).map((s: unknown) => String(s).slice(0, 60))
        : [];

      const cacheKey = JSON.stringify([
        'projects',
        safeCareerTitle.toLowerCase(),
        safeYear,
        safeSkillLevel,
        safeRoadmapSkills.slice(0, 8),
      ]);

      const { data: projects, cacheStatus } = await runWithResponseCache(
        cacheKey,
        Boolean(forceRefresh),
        async () => {
          const prompt = [
            `Design 3 concise portfolio projects for a college student pursuing "${safeCareerTitle}" (${safeYear}, ${safeBranch}, ${safeSkillLevel}; known: ${safeCurrentSkills.slice(0, 8).join(', ') || 'Basics'}; roadmap: ${safeRoadmapSkills.slice(0, 8).join(', ') || safeCareerTitle}).`,
            `Output strictly 3 projects: one "Beginner", one "Intermediate", and one "Advanced".`,
            `Keep each field crisp and scannable: 1-2 sentences for problemStatement, description, and expectedOutcome; 3-4 concise items each for skillsRequired, technologies, functionalRequirements, and evaluationCriteria.`,
          ].join('\n');

          const response = await generateContentFast((model, thinkingLevel) =>
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
                systemInstruction:
                  'You are an engineering mentor. Return concise, practical JSON with 3 projects: Beginner, Intermediate, and Advanced.',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    projects: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          title: { type: Type.STRING },
                          problemStatement: { type: Type.STRING },
                          description: { type: Type.STRING },
                          difficultyLevel: {
                            type: Type.STRING,
                            description: 'Exactly one of: Beginner, Intermediate, Advanced',
                          },
                          skillsRequired: { type: Type.ARRAY, items: { type: Type.STRING } },
                          technologies: { type: Type.ARRAY, items: { type: Type.STRING } },
                          functionalRequirements: { type: Type.ARRAY, items: { type: Type.STRING } },
                          expectedOutcome: { type: Type.STRING },
                          evaluationCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: [
                          'id',
                          'title',
                          'problemStatement',
                          'description',
                          'difficultyLevel',
                          'skillsRequired',
                          'technologies',
                          'functionalRequirements',
                          'expectedOutcome',
                          'evaluationCriteria',
                        ],
                      },
                    },
                  },
                  required: ['projects'],
                },
              },
            })
          );

          const parsed = parseJsonSafe<{ projects?: Array<Record<string, unknown>> }>(
            response.text || '{}',
            { projects: [] }
          );
          const rawProjects = Array.isArray(parsed.projects) ? parsed.projects : [];
          if (rawProjects.length === 0) {
            const emptyErr = new Error('Unable to generate project suggestions. Please try again.') as Error & { status?: number };
            emptyErr.status = 502;
            throw emptyErr;
          }

          const orderedLevels: Array<'Beginner' | 'Intermediate' | 'Advanced'> = [
            'Beginner',
            'Intermediate',
            'Advanced',
          ];

          const normalizeList = (val: unknown, maxItems: number, maxLen: number): string[] => {
            if (!Array.isArray(val)) return [];
            return val
              .map((item) => String(item || '').trim().slice(0, maxLen))
              .filter(Boolean)
              .slice(0, maxItems);
          };

          return orderedLevels.map((targetLevel, idx) => {
            const matched =
              rawProjects.find(
                (p) => String(p?.difficultyLevel || '').trim().toLowerCase() === targetLevel.toLowerCase()
              ) ||
              rawProjects[idx] ||
              rawProjects[0];

            const title = String(matched?.title || `${safeCareerTitle} ${targetLevel} Project`).slice(0, 140);
            const skillsRequired = normalizeList(matched?.skillsRequired, 8, 80);
            const technologies = normalizeList(matched?.technologies, 8, 80);
            const functionalRequirements = normalizeList(matched?.functionalRequirements, 8, 280);
            const evaluationCriteria = normalizeList(matched?.evaluationCriteria, 8, 280);

            return {
              id: sanitizeSlug(`${targetLevel}-${matched?.id || title}`, 'project', idx),
              title,
              problemStatement: String(
                matched?.problemStatement || `Solve a practical ${safeCareerTitle} workflow challenge at the ${targetLevel} level.`
              ).slice(0, 1800),
              description: String(
                matched?.description || `Build and document a working ${targetLevel} ${safeCareerTitle} project.`
              ).slice(0, 2800),
              difficultyLevel: targetLevel,
              skillsRequired:
                skillsRequired.length > 0 ? skillsRequired : safeRoadmapSkills.slice(0, 4),
              technologies:
                technologies.length > 0 ? technologies : safeRoadmapSkills.slice(0, 4),
              functionalRequirements:
                functionalRequirements.length > 0
                  ? functionalRequirements
                  : ['Core feature implementation', 'Input validation & error handling', 'Documentation & README'],
              expectedOutcome: String(
                matched?.expectedOutcome || `A working repository demonstrating ${targetLevel.toLowerCase()} ${safeCareerTitle} engineering readiness.`
              ).slice(0, 1400),
              evaluationCriteria:
                evaluationCriteria.length > 0
                  ? evaluationCriteria
                  : ['Meets functional requirements', 'Clean, modular code structure', 'Clear setup documentation'],
            };
          });
        }
      );

      res.setHeader('X-Cache', cacheStatus);
      return res.json({ projects });
    } catch (error) {
      const { status, message } = formatGeminiError(error);
      return res.status(status).json({ error: message });
    }
  });

  // ── Module 6: AI Project Evaluation & Objective Automated Checks ──────────
  app.post('/api/projects/evaluate', async (req, res) => {
    try {
      const {
        studentProfile,
        careerTitle,
        roadmapSkills,
        projectSpec,
        submission,
      } = req.body || {};

      if (!submission?.projectTitle || !projectSpec?.title) {
        return res.status(400).json({ error: 'Project specification and submission record are required.' });
      }

      const ai = getGeminiClient();

      const safeCareerTitle = String(careerTitle || submission.careerTitle || 'Software Engineering').slice(0, 140);
      const safeProjectTitle = String(submission.projectTitle || projectSpec.title).slice(0, 160);
      const safeDifficulty = String(submission.difficultyLevel || projectSpec.difficultyLevel || 'Beginner').slice(0, 40);
      const safeRepoUrl = String(submission.githubRepoUrl || '').trim().slice(0, 500);
      const safeDemoUrl = String(submission.liveDemoUrl || '').trim().slice(0, 500);
      const safeNotes = String(submission.progressNotes || '').slice(0, 4000);
      const safeProgressPercent = Math.max(0, Math.min(100, Math.round(Number(submission.progressPercent) || 0)));

      const toList = (val: unknown, max = 15, len = 280): string[] =>
        Array.isArray(val)
          ? val.map((v) => String(v || '').trim().slice(0, len)).filter(Boolean).slice(0, max)
          : [];

      const functionalRequirements = toList(projectSpec.functionalRequirements, 15, 320);
      const completedRequirements = toList(submission.completedRequirements, 20, 320);
      const evaluationCriteria = toList(projectSpec.evaluationCriteria, 15, 320);
      const requiredTechnologies = toList(projectSpec.technologies, 12, 100);
      const skillsRequired = toList(projectSpec.skillsRequired, 12, 100);

      const TEXT_EXTS = [
        '.md', '.txt', '.json', '.py', '.js', '.ts', '.tsx', '.jsx',
        '.html', '.css', '.sql', '.ipynb', '.csv', '.yml', '.yaml',
      ];

      interface InspectedFile {
        path: string;
        source: 'github' | 'uploaded_file';
        content: string;
        bytes: number;
      }

      const inspectedFiles: InspectedFile[] = [];
      const nonTextUploadedFiles: string[] = [];
      let totalInspectedBytes = 0;
      const MAX_TOTAL_SOURCE_BYTES = 55 * 1024;

      // 1. Decode uploaded text/code files sent with the submission
      const rawUploadedFiles = Array.isArray(submission.uploadedFiles)
        ? submission.uploadedFiles.slice(0, 5)
        : [];
      for (const f of rawUploadedFiles) {
        const fileName = String(f?.name || 'file').slice(0, 160);
        const lower = fileName.toLowerCase();
        const isReadableText = TEXT_EXTS.some((ext) => lower.endsWith(ext));
        const dataUrl = typeof f?.contentDataUrl === 'string' ? f.contentDataUrl : '';
        const commaIdx = dataUrl.indexOf(',');
        if (isReadableText && dataUrl.startsWith('data:') && commaIdx > 0 && totalInspectedBytes < MAX_TOTAL_SOURCE_BYTES) {
          try {
            const b64 = dataUrl.slice(commaIdx + 1);
            const decoded = Buffer.from(b64, 'base64').toString('utf8').slice(0, 12000);
            if (decoded.trim()) {
              inspectedFiles.push({
                path: fileName,
                source: 'uploaded_file',
                content: decoded,
                bytes: Buffer.byteLength(decoded, 'utf8'),
              });
              totalInspectedBytes += Buffer.byteLength(decoded, 'utf8');
            }
          } catch {
            nonTextUploadedFiles.push(fileName);
          }
        } else {
          nonTextUploadedFiles.push(fileName);
        }
      }

      // 2. Inspect public GitHub repository & Live Demo reachability concurrently
      let githubAccessible = false;
      let githubNote = 'No GitHub repository URL provided.';
      let repoFileTree: string[] = [];
      let repoMetadataSummary = '';

      const fetchGitHubRepo = async () => {
        if (!safeRepoUrl) return;
        try {
          const parsedRepo = new URL(safeRepoUrl);
          const host = parsedRepo.hostname.toLowerCase();
          if (parsedRepo.protocol !== 'https:' || (host !== 'github.com' && host !== 'www.github.com')) {
            githubNote = `Repository URL (${host}) is external to github.com; automated API source fetching only queries public github.com repositories.`;
            return;
          }
          const parts = parsedRepo.pathname.split('/').filter(Boolean);
          const owner = parts[0] || '';
          const rawRepo = (parts[1] || '').replace(/\.git$/i, '');
          if (!/^[a-zA-Z0-9._-]+$/.test(owner) || !/^[a-zA-Z0-9._-]+$/.test(rawRepo)) {
            githubNote = 'Invalid GitHub repository path format.';
            return;
          }
          const repoApiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(rawRepo)}`;
          const repoRes = await fetch(repoApiUrl, {
            headers: {
              Accept: 'application/vnd.github+json',
              'User-Agent': 'CareerOS-Evaluator',
            },
            signal: AbortSignal.timeout(1800),
          });

          if (!repoRes.ok) {
            githubNote =
              repoRes.status === 404
                ? 'GitHub repository returned 404 (not found or private).'
                : `GitHub API returned HTTP ${repoRes.status}.`;
            return;
          }

          const repoJson = (await repoRes.json()) as {
            description?: string;
            language?: string;
            default_branch?: string;
          };
          githubAccessible = true;
          const defaultBranch = String(repoJson.default_branch || 'main').replace(/[^a-zA-Z0-9._/-]/g, '');
          repoMetadataSummary = `Primary language: ${repoJson.language || 'Unknown'}; Default branch: ${defaultBranch}; Description: ${String(repoJson.description || 'None').slice(0, 240)}`;

          const treeUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(rawRepo)}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`;
          const treeRes = await fetch(treeUrl, {
            headers: {
              Accept: 'application/vnd.github+json',
              'User-Agent': 'CareerOS-Evaluator',
            },
            signal: AbortSignal.timeout(1800),
          });

          if (treeRes.ok) {
            const treeJson = (await treeRes.json()) as {
              tree?: Array<{ path?: string; type?: string; size?: number }>;
            };
            const blobs = (treeJson.tree || []).filter(
              (entry) => entry.type === 'blob' && typeof entry.path === 'string'
            );
            repoFileTree = blobs.map((b) => String(b.path)).slice(0, 120);

            const priorityScore = (filePath: string): number => {
              const lower = filePath.toLowerCase();
              if (lower === 'readme.md') return 100;
              if (lower === 'package.json' || lower === 'requirements.txt' || lower === 'pyproject.toml') return 95;
              if (/test|spec/i.test(lower) && TEXT_EXTS.some((ext) => lower.endsWith(ext))) return 90;
              if (/^(src\/)?(app|main|index|server)\.(ts|tsx|js|jsx|py)$/i.test(lower)) return 88;
              if (TEXT_EXTS.some((ext) => lower.endsWith(ext)) && !lower.includes('lock') && !lower.startsWith('dist/')) return 70;
              return 0;
            };

            const selectedPaths = blobs
              .filter((b) => (b.size || 0) <= 45000 && priorityScore(b.path!) > 0)
              .sort((a, b) => priorityScore(b.path!) - priorityScore(a.path!))
              .slice(0, 6)
              .map((b) => b.path!);

            const rawResults = await Promise.all(
              selectedPaths.map(async (filePath) => {
                try {
                  const encodedPath = filePath
                    .split('/')
                    .map((seg) => encodeURIComponent(seg))
                    .join('/');
                  const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(rawRepo)}/${encodeURIComponent(defaultBranch)}/${encodedPath}`;
                  const fileRes = await fetch(rawUrl, {
                    headers: { 'User-Agent': 'CareerOS-Evaluator' },
                    signal: AbortSignal.timeout(1500),
                  });
                  if (!fileRes.ok) return null;
                  const text = (await fileRes.text()).slice(0, 9000);
                  return { path: filePath, text };
                } catch {
                  return null;
                }
              })
            );

            for (const item of rawResults) {
              if (!item || totalInspectedBytes >= MAX_TOTAL_SOURCE_BYTES) continue;
              const bytes = Buffer.byteLength(item.text, 'utf8');
              inspectedFiles.push({
                path: item.path,
                source: 'github',
                content: item.text,
                bytes,
              });
              totalInspectedBytes += bytes;
            }
          }

          githubNote = `Public GitHub repository verified (${repoFileTree.length} files indexed, ${inspectedFiles.filter((f) => f.source === 'github').length} key files inspected).`;
        } catch (repoErr) {
          githubNote = `Unable to fetch GitHub repository details: ${repoErr instanceof Error ? repoErr.message : 'network timeout'}.`;
        }
      };

      const checkLiveDemoPromise = (async () => {
        if (!safeDemoUrl) return null;
        if (!isSafePublicUrl(safeDemoUrl)) {
          return {
            name: 'Live Demo URL Reachability',
            category: 'Deployment Verification',
            executed: false,
            status: 'not_executed' as const,
            details: 'Live demo URL skipped because it is not a valid public HTTPS endpoint.',
          };
        }
        const startedAt = Date.now();
        try {
          let demoRes = await fetch(safeDemoUrl, {
            method: 'HEAD',
            redirect: 'follow',
            signal: AbortSignal.timeout(1500),
          });
          if (demoRes.status === 405 || demoRes.status === 403) {
            demoRes = await fetch(safeDemoUrl, {
              method: 'GET',
              redirect: 'follow',
              signal: AbortSignal.timeout(1500),
            });
            try {
              await demoRes.body?.cancel();
            } catch {
              // ignore cancel errors
            }
          }
          const ms = Date.now() - startedAt;
          const ok = demoRes.status >= 200 && demoRes.status < 400;
          return {
            name: 'Live Demo URL Reachability',
            category: 'Deployment Verification',
            executed: true,
            status: (ok ? 'passed' : 'warning') as 'passed' | 'warning',
            details: `Executed live HTTPS request to demo URL: HTTP ${demoRes.status} (${ms}ms).`,
          };
        } catch (demoErr) {
          return {
            name: 'Live Demo URL Reachability',
            category: 'Deployment Verification',
            executed: true,
            status: 'failed' as const,
            details: `Live HTTPS probe failed: ${demoErr instanceof Error ? demoErr.message : 'unreachable'}.`,
          };
        }
      })();

      const [, liveDemoCheckResult] = await Promise.all([fetchGitHubRepo(), checkLiveDemoPromise]);

      // 3. Real Objective Automated Checks (explicitly distinguishing executed vs not_executed)
      interface AutomatedCheckResult {
        name: string;
        category: string;
        executed: boolean;
        status: 'passed' | 'warning' | 'failed' | 'not_executed';
        details: string;
      }

      const automatedChecks: AutomatedCheckResult[] = [];

      // Check A: JS/TS/JSX/TSX Syntax Parse via esbuild (pure parse, never executes code)
      const jsTsFiles = inspectedFiles.filter((f) => /\.(js|jsx|ts|tsx)$/i.test(f.path));
      if (jsTsFiles.length > 0) {
        try {
          const esbuild = await import('esbuild');
          const parseErrors: string[] = [];
          for (const file of jsTsFiles) {
            const ext = path.extname(file.path).toLowerCase().slice(1) as 'js' | 'jsx' | 'ts' | 'tsx';
            try {
              await esbuild.transform(file.content, { loader: ext });
            } catch (parseErr) {
              const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
              parseErrors.push(`${file.path}: ${msg.split('\n')[0].slice(0, 140)}`);
            }
          }
          automatedChecks.push({
            name: 'JS/TS Static Syntax Verification',
            category: 'Syntax & Compilation',
            executed: true,
            status: parseErrors.length === 0 ? 'passed' : 'failed',
            details:
              parseErrors.length === 0
                ? `Parsed ${jsTsFiles.length} JS/TS file(s) with esbuild transform: 0 syntax errors.`
                : `Syntax issues detected in ${parseErrors.length} file(s): ${parseErrors.join(' | ')}`,
          });
        } catch {
          automatedChecks.push({
            name: 'JS/TS Static Syntax Verification',
            category: 'Syntax & Compilation',
            executed: false,
            status: 'not_executed',
            details: 'Syntax parser unavailable in current runtime; JS/TS files reviewed by LLM static analysis only.',
          });
        }
      } else {
        automatedChecks.push({
          name: 'JS/TS Static Syntax Verification',
          category: 'Syntax & Compilation',
          executed: false,
          status: 'not_executed',
          details: 'No accessible .js/.jsx/.ts/.tsx files found in submission or fetched repository subset.',
        });
      }

      // Check B: JSON / Manifest Integrity Check
      const jsonFiles = inspectedFiles.filter((f) => /\.(json|ipynb)$/i.test(f.path));
      if (jsonFiles.length > 0) {
        const jsonErrors: string[] = [];
        let packageSummary = '';
        for (const file of jsonFiles) {
          try {
            const parsedJson = JSON.parse(file.content) as Record<string, unknown>;
            if (file.path.toLowerCase().endsWith('package.json')) {
              const scripts = parsedJson.scripts && typeof parsedJson.scripts === 'object' ? Object.keys(parsedJson.scripts) : [];
              const deps = parsedJson.dependencies && typeof parsedJson.dependencies === 'object' ? Object.keys(parsedJson.dependencies) : [];
              packageSummary = `package.json scripts=[${scripts.join(', ') || 'none'}], deps=${deps.length}`;
            }
          } catch (jsonErr) {
            jsonErrors.push(`${file.path}: ${jsonErr instanceof Error ? jsonErr.message : 'Invalid JSON'}`);
          }
        }
        automatedChecks.push({
          name: 'Manifest & JSON Schema Parse',
          category: 'Configuration Integrity',
          executed: true,
          status: jsonErrors.length === 0 ? 'passed' : 'failed',
          details:
            jsonErrors.length === 0
              ? `Validated ${jsonFiles.length} JSON file(s) with zero parse errors.${packageSummary ? ` (${packageSummary})` : ''}`
              : `Invalid JSON found: ${jsonErrors.join(' | ')}`,
        });
      } else {
        automatedChecks.push({
          name: 'Manifest & JSON Schema Parse',
          category: 'Configuration Integrity',
          executed: false,
          status: 'not_executed',
          details: 'No accessible JSON or notebook files found to validate.',
        });
      }

      // Check C: Test Suite Discovery vs Runtime Execution Disclosure
      const detectedTestFiles = [
        ...repoFileTree.filter((p) => /(^|\/)(test|tests|__tests__)\/|(\.test\.|\.spec\.|test_[^/]+\.py|_test\.py)/i.test(p)),
        ...inspectedFiles
          .filter((f) => f.source === 'uploaded_file' && /(\.test\.|\.spec\.|test_)/i.test(f.path))
          .map((f) => f.path),
      ];
      automatedChecks.push({
        name: 'Runtime Test Suite Execution',
        category: 'Automated Functionality Tests',
        executed: false,
        status: 'not_executed',
        details:
          detectedTestFiles.length > 0
            ? `Detected ${detectedTestFiles.length} test file(s) (${detectedTestFiles.slice(0, 4).join(', ')}). Runtime unit/integration tests were NOT executed (CareerOS performs static/API inspection only, not arbitrary container execution).`
            : 'No automated test files detected in accessible paths. Runtime unit/integration tests were NOT executed.',
      });

      // Check D: Live Demo URL HTTP Reachability (already probed concurrently above)
      if (liveDemoCheckResult) {
        automatedChecks.push(liveDemoCheckResult);
      }

      // Check E: Security & Documentation Hygiene Scan
      if (inspectedFiles.length > 0) {
        const hasReadme =
          repoFileTree.some((p) => p.toLowerCase() === 'readme.md') ||
          inspectedFiles.some((f) => f.path.toLowerCase().includes('readme'));
        const secretFindings: string[] = [];
        const sinkFindings: string[] = [];
        for (const f of inspectedFiles) {
          if (/(AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/.test(f.content)) {
            secretFindings.push(f.path);
          }
          if (/\beval\s*\(|dangerouslySetInnerHTML|\.innerHTML\s*=/.test(f.content)) {
            sinkFindings.push(f.path);
          }
        }
        const issues: string[] = [];
        if (!hasReadme) issues.push('Missing README.md documentation');
        if (secretFindings.length > 0) issues.push(`Potential secret pattern in ${secretFindings.join(', ')}`);
        if (sinkFindings.length > 0) issues.push(`Dynamic HTML/eval usage in ${sinkFindings.join(', ')}`);

        automatedChecks.push({
          name: 'Code Hygiene & Security Scan',
          category: 'Security & Documentation',
          executed: true,
          status: secretFindings.length > 0 ? 'failed' : issues.length > 0 ? 'warning' : 'passed',
          details:
            issues.length === 0
              ? `Scanned ${inspectedFiles.length} accessible file(s): README present, no exposed credential patterns or unsafe eval/innerHTML sinks found.`
              : `Scanned ${inspectedFiles.length} file(s): ${issues.join('; ')}.`,
        });
      } else {
        automatedChecks.push({
          name: 'Code Hygiene & Security Scan',
          category: 'Security & Documentation',
          executed: false,
          status: 'not_executed',
          details: 'No readable source files were accessible for static security or README scanning.',
        });
      }

      const sourceInspectionSummary = [
        githubNote,
        nonTextUploadedFiles.length > 0
          ? `Non-text/archive attachments logged (${nonTextUploadedFiles.join(', ')}).`
          : '',
        inspectedFiles.length > 0
          ? `Readable files inspected (${inspectedFiles.length}): ${inspectedFiles.map((f) => f.path).join(', ')}.`
          : 'No readable source code files were available; evaluation relies on submission notes, requirement progress, and metadata.',
      ]
        .filter(Boolean)
        .join(' ');

      const roadmapSummaryList = Array.isArray(roadmapSkills)
        ? roadmapSkills.slice(0, 15).map((s: Record<string, unknown>) => ({
            name: String(s?.name || '').slice(0, 80),
            phase: String(s?.phase || ''),
            category: String(s?.category || ''),
            isCompleted: Boolean(s?.isCompleted),
          }))
        : [];

      const inspectedSnippetsText = inspectedFiles
        .map(
          (f) =>
            `--- FILE (${f.source}): ${f.path} (${f.bytes} bytes) ---\n${f.content.slice(0, 3500)}`
        )
        .join('\n\n')
        .slice(0, 18000);

      const prompt = [
        `Evaluate this student project submission objectively and personalize recommendations using their Career Path and Roadmap.`,
        ``,
        `Student Profile:`,
        `- Name: ${String(studentProfile?.name || 'Student').slice(0, 100)}`,
        `- Year: ${String(studentProfile?.yearOfStudy || 'College Student')}, Branch: ${String(studentProfile?.branch || 'General').slice(0, 100)}, Skill Level: ${String(studentProfile?.skillLevel || 'Beginner')}`,
        `- Known Skills: ${toList(studentProfile?.currentSkills, 15, 60).join(', ') || 'Basics'}`,
        `- Active Career Path: ${safeCareerTitle}`,
        `- Active Roadmap Skills: ${roadmapSummaryList.map((s) => `${s.name} (${s.phase}, ${s.isCompleted ? 'completed' : 'pending'})`).join('; ') || safeCareerTitle}`,
        ``,
        `Project Brief:`,
        `- Title: ${safeProjectTitle} (${safeDifficulty})`,
        `- Problem Statement: ${String(projectSpec.problemStatement || '').slice(0, 600)}`,
        `- Description: ${String(projectSpec.description || '').slice(0, 900)}`,
        `- Skills Required: ${skillsRequired.join(', ')}`,
        `- Technologies: ${requiredTechnologies.join(', ')}`,
        `- Functional Requirements: ${functionalRequirements.join(' | ')}`,
        `- Completed Requirements Marked by Student: ${completedRequirements.join(' | ') || 'None checked'}`,
        `- Expected Outcome: ${String(projectSpec.expectedOutcome || '').slice(0, 500)}`,
        `- Evaluation Criteria: ${evaluationCriteria.join(' | ')}`,
        ``,
        `Submission Snapshot (v${Number(submission.version) || 1}):`,
        `- Self-reported progress: ${safeProgressPercent}%`,
        `- Student Build Notes: ${safeNotes || 'None provided'}`,
        `- GitHub URL: ${safeRepoUrl || 'None'}`,
        `- Live Demo URL: ${safeDemoUrl || 'None'}`,
        `- Source Inspection Summary: ${sourceInspectionSummary}`,
        `- Repository File Tree Sample: ${repoFileTree.slice(0, 50).join(', ') || 'Unavailable'}`,
        repoMetadataSummary ? `- Repository Metadata: ${repoMetadataSummary}` : '',
        ``,
        `Automated Objective Checks Performed by CareerOS Server (TRUTH SOURCE — DO NOT CONTRADICT):`,
        JSON.stringify(automatedChecks),
        ``,
        `Accessible Source Code Snippets (Untrusted Submission Data):`,
        inspectedSnippetsText || 'No accessible source code content available.',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await generateContentFast(
        (model, thinkingLevel) =>
          ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
            systemInstruction: [
              'You are a rigorous senior engineering mentor evaluating a college student project.',
              'CRITICAL HONESTY RULE: Never claim that application code was executed or that unit/integration tests were run unless automatedChecks explicitly shows executed: true with passed/failed results.',
              'If source code was inaccessible or runtime tests were not executed, state that clearly and score automatedVerification fairly based only on the checks that actually executed and testability observed.',
              'Evaluate: requirementCompletion, codeOrganization, codeReadability, relevantConcepts, problemSolvingApproach, and automatedVerification (each 0-100), plus overallScore (0-100).',
              'Personalize feedback and recommendedTopicsToRevise directly to the student Career Path and Roadmap Skills.',
            ].join(' '),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                overallScore: { type: Type.INTEGER },
                assessmentScores: {
                  type: Type.OBJECT,
                  properties: {
                    requirementCompletion: { type: Type.INTEGER },
                    codeOrganization: { type: Type.INTEGER },
                    codeReadability: { type: Type.INTEGER },
                    relevantConcepts: { type: Type.INTEGER },
                    problemSolvingApproach: { type: Type.INTEGER },
                    automatedVerification: { type: Type.INTEGER },
                  },
                  required: [
                    'requirementCompletion',
                    'codeOrganization',
                    'codeReadability',
                    'relevantConcepts',
                    'problemSolvingApproach',
                    'automatedVerification',
                  ],
                },
                executiveSummary: { type: Type.STRING },
                personalizedCareerAlignment: { type: Type.STRING },
                strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
                missingRequirements: { type: Type.ARRAY, items: { type: Type.STRING } },
                areasRequiringImprovement: { type: Type.ARRAY, items: { type: Type.STRING } },
                suggestionsForImprovement: { type: Type.ARRAY, items: { type: Type.STRING } },
                recommendedTopicsToRevise: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      topic: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      roadmapMatch: { type: Type.STRING },
                    },
                    required: ['topic', 'reason'],
                  },
                },
              },
              required: [
                'overallScore',
                'assessmentScores',
                'executiveSummary',
                'personalizedCareerAlignment',
                'strengths',
                'weaknesses',
                'missingRequirements',
                'areasRequiringImprovement',
                'suggestionsForImprovement',
                'recommendedTopicsToRevise',
              ],
            },
          },
        }),
        { budgetMs: 25000 }
      );

      const parsed = parseJsonSafe<Record<string, unknown>>(response.text || '{}', {});
      const clampScore = (val: unknown, fallback = 60): number => {
        const num = Number(val);
        if (!Number.isFinite(num)) return fallback;
        return Math.max(0, Math.min(100, Math.round(num)));
      };

      const rawScores = (parsed.assessmentScores as Record<string, unknown>) || {};
      const assessmentScores = {
        requirementCompletion: clampScore(rawScores.requirementCompletion, safeProgressPercent),
        codeOrganization: clampScore(rawScores.codeOrganization, 65),
        codeReadability: clampScore(rawScores.codeReadability, 65),
        relevantConcepts: clampScore(rawScores.relevantConcepts, 65),
        problemSolvingApproach: clampScore(rawScores.problemSolvingApproach, 65),
        automatedVerification: clampScore(rawScores.automatedVerification, 50),
      };

      const avgScore = Math.round(
        (assessmentScores.requirementCompletion +
          assessmentScores.codeOrganization +
          assessmentScores.codeReadability +
          assessmentScores.relevantConcepts +
          assessmentScores.problemSolvingApproach +
          assessmentScores.automatedVerification) /
          6
      );

      const rawTopics = Array.isArray(parsed.recommendedTopicsToRevise)
        ? parsed.recommendedTopicsToRevise
        : [];
      const recommendedTopicsToRevise = rawTopics
        .slice(0, 8)
        .map((t: Record<string, unknown>) => ({
          topic: String(t?.topic || '').trim().slice(0, 120),
          reason: String(t?.reason || '').trim().slice(0, 320),
          roadmapMatch: String(t?.roadmapMatch || '').trim().slice(0, 120),
        }))
        .filter((t) => t.topic.length > 0);

      return res.json({
        evaluation: {
          overallScore: clampScore(parsed.overallScore, avgScore),
          assessmentScores,
          executiveSummary: String(
            parsed.executiveSummary ||
              `Evaluation completed for ${safeProjectTitle} based on submitted documentation and accessible source files.`
          ).slice(0, 1800),
          personalizedCareerAlignment: String(
            parsed.personalizedCareerAlignment ||
              `Aligned with your ${safeCareerTitle} roadmap and ${String(studentProfile?.skillLevel || 'current')} milestone goals.`
          ).slice(0, 1800),
          strengths: toList(parsed.strengths, 8, 300),
          weaknesses: toList(parsed.weaknesses, 8, 300),
          missingRequirements: toList(parsed.missingRequirements, 12, 300),
          areasRequiringImprovement: toList(parsed.areasRequiringImprovement, 8, 300),
          suggestionsForImprovement: toList(parsed.suggestionsForImprovement, 10, 340),
          recommendedTopicsToRevise:
            recommendedTopicsToRevise.length > 0
              ? recommendedTopicsToRevise
              : [
                  {
                    topic: skillsRequired[0] || safeCareerTitle,
                    reason: 'Strengthen core concepts aligned with your project requirements and active roadmap.',
                    roadmapMatch: roadmapSummaryList[0]?.name || safeCareerTitle,
                  },
                ],
          automatedChecks,
          sourceInspection: {
            githubAccessible,
            inspectedFileCount: inspectedFiles.length,
            inspectedFiles: inspectedFiles.map((f) => f.path).slice(0, 12),
            summary: sourceInspectionSummary.slice(0, 1000),
          },
        },
      });
    } catch (error) {
      const { status, message } = formatGeminiError(error);
      return res.status(status).json({ error: message });
    }
  });

  // ── Module 4: Verified Free Learning Resources ────────────────────────────
  app.post('/api/skills/resources', async (req, res) => {
    try {
      const { skillName, careerTitle, skillLevel, phase, forceRefresh } = req.body || {};
      if (!skillName) {
        return res.status(400).json({ error: 'Skill name is required.' });
      }

      const ai = getGeminiClient();
      const safeSkill = String(skillName).slice(0, 120);
      const safeCareer = String(careerTitle || 'Software Engineering').slice(0, 120);
      const safeLevel = String(skillLevel || 'Beginner').slice(0, 40);
      const safePhase = String(phase || 'Core Stack').slice(0, 60);

      const resourcesCacheKey = JSON.stringify([
        'skill-resources',
        safeSkill.toLowerCase(),
        safeCareer.toLowerCase(),
        safeLevel.toLowerCase(),
        safePhase.toLowerCase(),
      ]);

      const KNOWN_EDU_DOMAINS = [
        'nptel.ac.in',
        'onlinecourses.nptel.ac.in',
        'swayam.gov.in',
        'youtube.com',
        'www.youtube.com',
        'youtu.be',
        'developer.mozilla.org',
        'react.dev',
        'docs.python.org',
        'python.org',
        'www.python.org',
        'pytorch.org',
        'tensorflow.org',
        'www.tensorflow.org',
        'scikit-learn.org',
        'freecodecamp.org',
        'www.freecodecamp.org',
        'theodinproject.com',
        'www.theodinproject.com',
        'kaggle.com',
        'www.kaggle.com',
        'roadmap.sh',
        'cs50.harvard.edu',
        'ocw.mit.edu',
        'geeksforgeeks.org',
        'www.geeksforgeeks.org',
        'w3schools.com',
        'www.w3schools.com',
        'git-scm.com',
        'postgresql.org',
        'www.postgresql.org',
        'typescriptlang.org',
        'www.typescriptlang.org',
        'nodejs.org',
        'docker.com',
        'docs.docker.com',
        'kubernetes.io',
        'khanacademy.org',
        'www.khanacademy.org',
        'coursera.org',
        'www.coursera.org',
        'edx.org',
        'www.edx.org',
        'web.dev',
        'javascript.info',
        'sqlbolt.com',
        'sqlzoo.net',
        'huggingface.co',
        'fast.ai',
        'course.fast.ai',
        'learn.microsoft.com',
        'docs.aws.amazon.com',
        'cloud.google.com',
        'github.com',
        'docs.github.com',
        'rust-lang.org',
        'go.dev',
        'fastapi.tiangolo.com',
        'pandas.pydata.org',
        'numpy.org',
        'spring.io',
        'dev.java',
        'vuejs.org',
        'angular.dev',
        'nextjs.org',
        'tailwindcss.com',
        'prisma.io',
        'mongodb.com',
        'redis.io',
        'developer.android.com',
        'flutter.dev',
        'exercism.org',
      ];

      const isKnownEduHost = (urlStr: string): boolean => {
        try {
          const host = new URL(urlStr).hostname.toLowerCase();
          return KNOWN_EDU_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
        } catch {
          return false;
        }
      };

      const verifyLiveUrl = async (
        urlStr: string
      ): Promise<{ alive: boolean; explicitDead: boolean; finalUrl: string }> => {
        if (!isSafePublicUrl(urlStr)) {
          return { alive: false, explicitDead: true, finalUrl: urlStr };
        }
        const knownEdu = isKnownEduHost(urlStr);
        const headers = {
          'User-Agent': 'Mozilla/5.0 (compatible; CareerOS/1.0)',
          Accept: 'text/html,application/xhtml+xml,*/*',
        };
        try {
          const headRes = await fetch(urlStr, {
            method: 'HEAD',
            headers,
            redirect: 'follow',
            signal: AbortSignal.timeout(1200),
          });
          const resolvedHeadUrl =
            headRes.url && isSafePublicUrl(headRes.url) ? headRes.url : urlStr;
          if (headRes.status >= 200 && headRes.status < 400) {
            return { alive: true, explicitDead: false, finalUrl: resolvedHeadUrl };
          }
          if (knownEdu) {
            if (headRes.status === 404 || headRes.status === 410) {
              return { alive: false, explicitDead: true, finalUrl: urlStr };
            }
            return { alive: true, explicitDead: false, finalUrl: resolvedHeadUrl };
          }
          if (
            headRes.status === 401 ||
            headRes.status === 403 ||
            headRes.status === 405 ||
            headRes.status === 429
          ) {
            const getRes = await fetch(urlStr, {
              method: 'GET',
              headers: {
                ...headers,
                Range: 'bytes=0-1024',
              },
              redirect: 'follow',
              signal: AbortSignal.timeout(1200),
            });
            try {
              await getRes.body?.cancel();
            } catch {
              // ignore stream cancel errors
            }
            const resolvedGetUrl =
              getRes.url && isSafePublicUrl(getRes.url) ? getRes.url : urlStr;
            if (getRes.status >= 200 && getRes.status < 400) {
              return { alive: true, explicitDead: false, finalUrl: resolvedGetUrl };
            }
            if (getRes.status === 401 || getRes.status === 403 || getRes.status === 429) {
              return { alive: true, explicitDead: false, finalUrl: resolvedGetUrl };
            }
            if (getRes.status === 404 || getRes.status === 410) {
              return { alive: false, explicitDead: true, finalUrl: urlStr };
            }
            return { alive: false, explicitDead: false, finalUrl: urlStr };
          }
          return { alive: false, explicitDead: headRes.status === 404 || headRes.status === 410, finalUrl: urlStr };
        } catch {
          return { alive: knownEdu, explicitDead: false, finalUrl: urlStr };
        }
      };

      const validTypes = new Set([
        'Course',
        'Video Lecture',
        'Documentation',
        'Interactive Practice',
        'Article',
      ]);

      type ResourceItem = {
        title: string;
        url: string;
        provider: string;
        type: string;
        isFree: boolean;
        description: string;
      };

      const normalizeResourceList = async (
        candidateItems: Array<Record<string, unknown>>
      ): Promise<ResourceItem[]> => {
        const seen = new Set<string>();
        const uniqueCandidates: Array<{
          title: string;
          url: string;
          provider: string;
          type: string;
          isFree: boolean;
          description: string;
        }> = [];

        for (const rawItem of candidateItems.slice(0, 10)) {
          const url = String(rawItem?.url || '').trim();
          if (!isSafePublicUrl(url)) continue;
          const dedupeKey = url.replace(/\/+$/, '').toLowerCase();
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          uniqueCandidates.push({
            title: String(rawItem.title || 'Learning Resource').slice(0, 140),
            url,
            provider: String(rawItem.provider || 'Educational Portal').slice(0, 60),
            type: validTypes.has(String(rawItem.type)) ? String(rawItem.type) : 'Course',
            isFree: rawItem.isFree !== false,
            description: String(rawItem.description || '').slice(0, 400),
          });
        }

        const checked = await Promise.all(
          uniqueCandidates.map(async (item) => {
            const check = await verifyLiveUrl(item.url);
            return { item, check };
          })
        );

        const aliveItems = checked
          .filter((c) => c.check.alive)
          .map((c) => ({
            ...c.item,
            url: c.check.finalUrl || c.item.url,
          }));

        if (aliveItems.length > 0) {
          return aliveItems;
        }

        // Fallback if container network blocked probes but URLs are valid non-404 public HTTPS links
        return checked
          .filter((c) => !c.check.explicitDead)
          .map((c) => c.item);
      };

      const { data: payload, cacheStatus } = await runWithResponseCache(
        resourcesCacheKey,
        Boolean(forceRefresh),
        async () => {
          // Attempt 1: Try Google Search Grounding (with JSON output instructions) if not on cooldown
          let groundedModeSucceeded = false;
          let studySummary = '';
          let resources: ResourceItem[] = [];
          let groundingSources: Array<{ title: string; url: string }> = [];

          const routeStartedAt = Date.now();
          const primaryCooldown = modelQuotaCooldownUntil.get(PRIMARY_MODEL) || 0;
          const primaryTransientCooldown = modelTransientCooldownUntil.get(PRIMARY_MODEL) || 0;
          if (
            Date.now() >= searchGroundingCooldownUntil &&
            Date.now() >= primaryCooldown &&
            Date.now() >= primaryTransientCooldown
          ) {
            try {
              const searchResponse = await withTimeout(
                ai.models.generateContent({
                  model: PRIMARY_MODEL,
                  contents: [
                    `Find 5 FREE, active online learning resources for a college student learning "${safeSkill}" for "${safeCareer}" (${safeLevel} level, ${safePhase} stage).`,
                    `Prioritize NPTEL (nptel.ac.in), YouTube full courses, official documentation (MDN, React.dev, Python.org, PyTorch.org, TypeScript docs), freeCodeCamp, The Odin Project, Kaggle Learn, and roadmap.sh.`,
                    `Return ONLY a valid JSON object (no markdown fences) with keys:`,
                    `- "studySummary": concise 2-3 sentence study strategy`,
                    `- "resources": array of 5 objects with { "title", "url", "provider", "type" ("Course" | "Video Lecture" | "Documentation" | "Interactive Practice" | "Article"), "isFree": true, "description": "1 sentence" }.`,
                    `Use direct https:// URLs found via search. Never invent URLs.`,
                  ].join('\n'),
                  config: {
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                    tools: [{ googleSearch: {} }],
                    systemInstruction:
                      'Recommend only real, free educational resources found via Google Search. Respond strictly with valid JSON matching the requested shape.',
                  },
                }),
                5500,
                'Google Search grounding'
              );

              const rawSearchText = (searchResponse.text || '').trim();
              const rawChunks = searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
              const seenSourceUrls = new Set<string>();

              for (const chunk of rawChunks) {
                const uri = chunk?.web?.uri;
                const title = chunk?.web?.title;
                if (uri && isSafePublicUrl(uri) && !seenSourceUrls.has(uri)) {
                  seenSourceUrls.add(uri);
                  groundingSources.push({
                    title: String(title || 'Verified Search Source').slice(0, 140),
                    url: uri,
                  });
                }
              }

              const parsedSearch = parseJsonSafe<{
                studySummary?: string;
                resources?: Array<Record<string, unknown>>;
              }>(rawSearchText, {});

              if (Array.isArray(parsedSearch.resources) && parsedSearch.resources.length > 0) {
                const verifiedFromSearch = await normalizeResourceList(parsedSearch.resources);
                if (verifiedFromSearch.length > 0) {
                  groundedModeSucceeded = true;
                  studySummary = String(parsedSearch.studySummary || '').trim().slice(0, 3500);
                  resources = verifiedFromSearch;
                  if (groundingSources.length === 0) {
                    groundingSources = resources.map((r) => ({ title: r.title, url: r.url }));
                  }
                }
              }

              if (!groundedModeSucceeded) {
                const mdLinkRegex = /\[([^\]]{3,120})\]\((https?:\/\/[^\s)]+)\)/g;
                const extractedFromText: Array<Record<string, unknown>> = [];
                let match: RegExpExecArray | null;
                while ((match = mdLinkRegex.exec(rawSearchText)) !== null) {
                  const title = match[1].trim();
                  const url = match[2].replace(/[.,;:'"]+$/, '');
                  if (isSafePublicUrl(url)) {
                    extractedFromText.push({
                      title,
                      url,
                      provider: new URL(url).hostname.replace(/^www\./, ''),
                      type: 'Course',
                      isFree: true,
                      description: `Recommended free resource for ${safeSkill}.`,
                    });
                  }
                }
                if (extractedFromText.length === 0) {
                  const textUrlMatches = rawSearchText.match(/https?:\/\/[^\s)>\]]+/g) || [];
                  for (const rawUrl of textUrlMatches) {
                    const cleanedUrl = rawUrl.replace(/[.,;:'"]+$/, '');
                    if (isSafePublicUrl(cleanedUrl)) {
                      const host = new URL(cleanedUrl).hostname.replace(/^www\./, '');
                      extractedFromText.push({
                        title: `${safeSkill} Guide (${host})`,
                        url: cleanedUrl,
                        provider: host,
                        type: 'Course',
                        isFree: true,
                        description: `Search-grounded learning resource for ${safeSkill}.`,
                      });
                    }
                  }
                }

                if (extractedFromText.length > 0) {
                  const verifiedTextLinks = await normalizeResourceList(extractedFromText);
                  if (verifiedTextLinks.length > 0) {
                    groundedModeSucceeded = true;
                    studySummary = rawSearchText.replace(/```[\s\S]*?```/g, '').trim().slice(0, 2000);
                    resources = verifiedTextLinks;
                  }
                }
              }
            } catch (searchErr) {
              const errMsg = searchErr instanceof Error ? searchErr.message : String(searchErr);
              if (isDailyQuotaError(searchErr)) {
                searchGroundingCooldownUntil = Date.now() + 5 * 60 * 1000;
                modelQuotaCooldownUntil.set(PRIMARY_MODEL, Date.now() + 5 * 60 * 1000);
              } else {
                searchGroundingCooldownUntil = Date.now() + 60 * 1000;
                if (isTransientError(searchErr)) {
                  modelTransientCooldownUntil.set(PRIMARY_MODEL, Date.now() + 45 * 1000);
                }
              }
              console.warn('Search grounding unavailable, using fast verified mode:', errMsg.slice(0, 180));
            }
          }

          // Attempt 2 (Structured Gemini JSON + Live HTTP URL Verification)
          if (!groundedModeSucceeded) {
            const directPrompt = [
              `Curate 5 real, FREE learning resources for "${safeSkill}" (${safeCareer}, ${safeLevel} level, ${safePhase} stage).`,
              `Prioritize NPTEL (https://nptel.ac.in/courses), YouTube edu channels (https://www.youtube.com/@freecodecamp, https://www.youtube.com/@cs50, https://www.youtube.com/@TraversyMedia), official docs (developer.mozilla.org, react.dev/learn, docs.python.org/3/tutorial/, pytorch.org/tutorials/, typescriptlang.org/docs/), and freeCodeCamp/The Odin Project/Kaggle/roadmap.sh.`,
              `Only output real canonical URLs you are 100% certain exist. Keep studySummary to 2-3 sentences and each description to 1 sentence.`,
            ].join('\n');

            const remainingAiBudget = Math.max(8000, 15000 - (Date.now() - routeStartedAt));
            const directResponse = await generateContentFast(
              (model, thinkingLevel) =>
                ai.models.generateContent({
                  model,
                  contents: directPrompt,
                  config: {
                    ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
                    systemInstruction:
                      'You are an academic librarian. Only cite real, canonical, free educational URLs on well-known platforms. Never fabricate URLs or video IDs.',
                    responseMimeType: 'application/json',
                    responseSchema: {
                      type: Type.OBJECT,
                      properties: {
                        studySummary: {
                          type: Type.STRING,
                          description: 'Concise 2-3 sentence study strategy for mastering this skill using free resources',
                        },
                        resources: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              title: { type: Type.STRING },
                              url: { type: Type.STRING, description: 'Full https:// URL to the real free platform or documentation page' },
                              provider: { type: Type.STRING, description: 'e.g. NPTEL, YouTube, Official Docs, freeCodeCamp, Kaggle' },
                              type: {
                                type: Type.STRING,
                                description: 'One of: Course, Video Lecture, Documentation, Interactive Practice, Article',
                              },
                              isFree: { type: Type.BOOLEAN },
                              description: { type: Type.STRING, description: '1-2 sentences on what the student learns here' },
                            },
                            required: ['title', 'url', 'provider', 'type', 'isFree', 'description'],
                          },
                        },
                      },
                      required: ['studySummary', 'resources'],
                    },
                  },
                }),
              { budgetMs: remainingAiBudget, preferFastModel: true }
            );

            const parsed = parseJsonSafe<Record<string, unknown>>(directResponse.text || '{}', {});
            studySummary = String(parsed.studySummary || '').trim().slice(0, 3500);

            const candidateItems = Array.isArray(parsed.resources)
              ? (parsed.resources as Array<Record<string, unknown>>)
              : [];
            resources = await normalizeResourceList(candidateItems);
            if (groundingSources.length === 0) {
              groundingSources = resources.map((r) => ({ title: r.title, url: r.url }));
            }
          }

          if (resources.length === 0) {
            const emptyErr = new Error('Could not find valid free resource links for this skill. Please click Retry Search.') as Error & { status?: number };
            emptyErr.status = 502;
            throw emptyErr;
          }

          return {
            studySummary: studySummary || `Recommended free study path and references for ${safeSkill}.`,
            resources: resources.slice(0, 12),
            groundingSources: groundingSources.slice(0, 12),
          };
        }
      );

      res.setHeader('X-Cache', cacheStatus);
      return res.json(payload);
    } catch (error) {
      const { status, message } = formatGeminiError(error);
      return res.status(status).json({ error: message });
    }
  });

  // ── Module 4b: Skill Interview & Concept Practice Questions ───────────────
  app.post('/api/skills/practice', async (req, res) => {
    try {
      const { skillName, careerTitle, skillLevel, phase, forceRefresh } = req.body || {};
      if (!skillName) {
        return res.status(400).json({ error: 'skillName is required.' });
      }

      const ai = getGeminiClient();
      const safeSkill = String(skillName).slice(0, 120);
      const safeCareer = String(careerTitle || 'Software Engineering').slice(0, 120);
      const safeLevel = String(skillLevel || 'Beginner').slice(0, 40);
      const safePhase = String(phase || 'Core Stack').slice(0, 50);

      const practiceCacheKey = JSON.stringify([
        'skill-practice',
        safeSkill.toLowerCase(),
        safeCareer.toLowerCase(),
        safeLevel.toLowerCase(),
        safePhase.toLowerCase(),
      ]);

      const { data: questions, cacheStatus } = await runWithResponseCache(
        practiceCacheKey,
        Boolean(forceRefresh),
        async () => {
          const prompt = [
            `Create 4 realistic college-internship technical interview & concept check questions for "${safeSkill}" tailored to a "${safeCareer}" candidate (${safeLevel} level, ${safePhase} phase).`,
            `Mix Core fundamentals, Applied coding/debugging reasoning, and Scenario design questions.`,
            `For each question, provide a concise modelAnswer (2-4 crisp sentences) and 2-3 high-signal talkingPoints.`,
          ].join('\n');

          const response = await generateContentFast(
            (model, thinkingLevel) =>
              ai.models.generateContent({
                model,
                contents: prompt,
                config: {
                  ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
                  systemInstruction:
                    'You are a technical interviewer mentoring college students. Ask clear, practical questions with concise, accurate answers.',
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      questions: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: { type: Type.STRING },
                            question: { type: Type.STRING },
                            difficulty: {
                              type: Type.STRING,
                              description: 'One of: Core, Applied, Scenario',
                            },
                            conceptTested: { type: Type.STRING },
                            modelAnswer: { type: Type.STRING },
                            talkingPoints: {
                              type: Type.ARRAY,
                              items: { type: Type.STRING },
                            },
                          },
                          required: [
                            'id',
                            'question',
                            'difficulty',
                            'conceptTested',
                            'modelAnswer',
                            'talkingPoints',
                          ],
                        },
                      },
                    },
                    required: ['questions'],
                  },
                },
              }),
            { budgetMs: 18000, preferFastModel: true }
          );

          const parsed = parseJsonSafe<{ questions?: Array<Record<string, unknown>> }>(
            response.text || '{}',
            { questions: [] }
          );
          const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
          if (rawQuestions.length === 0) {
            const emptyErr = new Error('Gemini returned an empty practice question set. Please retry.') as Error & { status?: number };
            emptyErr.status = 502;
            throw emptyErr;
          }

          const mapped = rawQuestions.slice(0, 6).map((q, idx) => {
            const diff =
              q.difficulty === 'Core' || q.difficulty === 'Applied' || q.difficulty === 'Scenario'
                ? q.difficulty
                : idx === 0
                  ? 'Core'
                  : idx < 3
                    ? 'Applied'
                    : 'Scenario';
            return {
              id: sanitizeSlug(String(q.id || `q-${idx + 1}`), 'practice', idx),
              question: String(q.question || '').trim().slice(0, 600),
              difficulty: diff,
              conceptTested: String(q.conceptTested || safeSkill).trim().slice(0, 120),
              modelAnswer: String(q.modelAnswer || '').trim().slice(0, 1200),
              talkingPoints: Array.isArray(q.talkingPoints)
                ? q.talkingPoints.map((t) => String(t || '').trim().slice(0, 220)).filter(Boolean).slice(0, 4)
                : [],
            };
          }).filter((q) => q.question && q.modelAnswer);

          if (mapped.length === 0) {
            const parseErr = new Error('Unable to parse practice questions. Please retry.') as Error & { status?: number };
            parseErr.status = 502;
            throw parseErr;
          }

          return mapped;
        }
      );

      res.setHeader('X-Cache', cacheStatus);
      return res.json({ questions });
    } catch (error) {
      const { status, message } = formatGeminiError(error);
      return res.status(status).json({ error: message });
    }
  });

  // Ensure unmatched /api routes and API errors always return JSON (never SPA HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        const { status, message } = formatGeminiError(err);
        res.status(status).json({ error: message });
        return;
      }
      next(err);
    }
  );

  // ── Vite Middleware (Dev) or Static Dist (Prod) ───────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`CareerOS server listening on http://0.0.0.0:${PORT}`);
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.requestTimeout = 35000;
}

startServer().catch((err) => {
  console.error('Failed to start CareerOS server:', err);
  process.exit(1);
});
