import fs from 'node:fs';
import path from 'node:path';
import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import {
  EliteModeKind,
  MutationTwistLevel,
  QuestionType,
  TestDifficulty,
} from '@/types';

interface ServerPyqSeedRecord {
  id: string;
  title: string;
  year: number;
  subject: string;
  topicTags?: string[];
  stemHtml: string;
}

let cachedServerSeeds: ServerPyqSeedRecord[] | null = null;

function stripHtmlForSeed(html: string): string {
  return String(html || '')
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner: string) => ` [code: ${inner.replace(/<[^>]+>/g, ' ')}] `)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function getAllServerPyqSeeds(): ServerPyqSeedRecord[] {
  if (cachedServerSeeds) return cachedServerSeeds;
  const records: ServerPyqSeedRecord[] = [];
  const filePath = path.join(process.cwd(), 'public', 'data', 'gater-pyqs.json');
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, 'utf-8')
      ) as ServerPyqSeedRecord[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.stemHtml && item.subject) {
            records.push(item);
          }
        }
      }
    } catch {
      // fall back cleanly to curated pack
    }
  }

  for (const fallback of VERIFIED_PYQ_FALLBACK_PACK) {
    records.push({
      id: fallback.id,
      title: `GATE ${fallback.year || 2020} ${fallback.questionNumber || ''}`.trim(),
      year: fallback.year || 2020,
      subject: fallback.subject,
      topicTags: [fallback.topic],
      stemHtml: fallback.question,
    });
  }

  cachedServerSeeds = records;
  return records;
}

/**
 * Samples 1-2 authentic GateR PYQs matching requested subject(s) as structural anchors.
 */
export function sampleRealPyqSeeds(
  subjects: string[],
  count = 2,
  seedOffset = 0
): Array<{ year: number; subject: string; topics: string; excerpt: string }> {
  const all = getAllServerPyqSeeds();
  if (all.length === 0) return [];

  const normSubs = subjects
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && !s.includes('all subjects') && !s.includes('mixed'));

  const picked: ServerPyqSeedRecord[] = [];
  if (normSubs.length >= 2) {
    // Pick 1 seed per subject cleanly for Hybrid Crossover
    normSubs.forEach((subLower, i) => {
      const pool = all.filter((r) => r.subject.toLowerCase() === subLower);
      const src = pool.length > 0 ? pool : all;
      const item = src[(seedOffset + i * 7) % src.length];
      if (item) picked.push(item);
    });
  } else if (normSubs.length === 1) {
    const pool = all.filter((r) => r.subject.toLowerCase() === normSubs[0]);
    const src = pool.length > 0 ? pool : all;
    for (let i = 0; i < count; i++) {
      const item = src[(seedOffset * 3 + i * 11) % src.length];
      if (item && !picked.some((p) => p.id === item.id)) picked.push(item);
    }
  } else {
    for (let i = 0; i < count; i++) {
      const item = all[(seedOffset * 5 + i * 29) % all.length];
      if (item && !picked.some((p) => p.id === item.id)) picked.push(item);
    }
  }

  return picked.slice(0, count).map((item) => ({
    year: item.year || 2022,
    subject: item.subject,
    topics: (item.topicTags || []).slice(0, 3).join(', ') || item.subject,
    excerpt: stripHtmlForSeed(item.stemHtml).slice(0, 320),
  }));
}

export function buildPyqMutationPrompts(params: {
  questionText: string;
  options?: string[];
  subject: string;
  year?: number;
  twistLevel: MutationTwistLevel;
}): { systemPrompt: string; userPrompt: string } {
  const levelSpec =
    params.twistLevel === 'harvard_oxford_challenge'
      ? 'OXFORD / HARVARD CHALLENGE: Keep the exact GateR PYQ structural setup, but introduce 2 subtle formal constraints, quantifier flips, or corner-case architecture parameters requiring deep multi-step proof thinking within the GATE CSE 2027 syllabus.'
      : 'IIT MADRAS TWIST: Keep the exact GateR PYQ structural skeleton, mutating 1-2 critical exam parameters (e.g., LRU->Optimal, static->dynamic scoping, <= to <, 2-way->4-way associative cache, positive->negative weights, conflict->view serializability) so the original answer flips.';

  const systemPrompt = `You are an IIT Madras / Harvard / Oxford GATE CSE 2027 examiner.
Mutate the given real GATE PYQ cleanly WITHOUT changing its domain beyond official GATE CSE 2027 syllabus.
Return ONLY valid JSON (escape all LaTeX backslashes: "\\\\frac", "\\\\Sigma", "\\\\theta").
Strict JSON schema:
{
  "mutatedQuestion": "Full self-contained Markdown + KaTeX mutated question statement",
  "questionType": "MCQ" | "MSQ" | "NAT",
  "options": ["Option A", "Option B", "Option C", "Option D"] (omit for NAT),
  "correctAnswer": "B" | ["A","C"] | "24.5",
  "natRange": {"min": 24.4, "max": 24.6} (only for NAT),
  "whatChanged": "1 crisp diff line describing the exact parameter/constraint mutation",
  "whyAnswerFlipped": "2 sentences explaining specifically how this mutation breaks the original PYQ answer",
  "derivation": "Concise 2-4 step KaTeX derivation",
  "gateTrap": "1-sentence high-yield trap note",
  "shortcut": "Core exam-hall formula or mental check"
}`;

  const optionsBlock =
    params.options && params.options.length > 0
      ? `\nOriginal Options:\n${params.options
          .map((o, idx) => `${String.fromCharCode(65 + idx)}. ${o}`)
          .join('\n')}`
      : '';

  const userPrompt = `${levelSpec}
Original PYQ (${params.subject} • GATE ${params.year || 'CSE'}):
${stripHtmlForSeed(params.questionText).slice(0, 1200)}${optionsBlock}`;

  return { systemPrompt, userPrompt };
}

export function buildEliteGeneratePrompts(params: {
  eliteMode: EliteModeKind;
  needed: number;
  batchIndex: number;
  subject: string;
  secondarySubject?: string;
  crossoverTier?: string;
  topicInstruction: string;
  difficultyLabel: string;
  mix: QuestionType[];
  slotAngles: string[];
  avoidStems: string[];
}): { systemPrompt: string; userPrompt: string } {
  const {
    eliteMode,
    needed,
    batchIndex,
    subject,
    secondarySubject,
    crossoverTier,
    topicInstruction,
    difficultyLabel,
    mix,
    slotAngles,
    avoidStems,
  } = params;

  const seedSubjects =
    eliteMode === 'hybrid_crossover' && secondarySubject
      ? [subject, secondarySubject]
      : [subject];
  const seeds = sampleRealPyqSeeds(seedSubjects, 2, batchIndex);
  const seedContext =
    seeds.length > 0
      ? `\nPYQ STRUCTURAL ANCHORS (synthesize fresh variants using this exam DNA — NEVER copy verbatim or invent years):\n${seeds
          .map(
            (s, i) =>
              `Seed ${i + 1} (${s.subject}, ${s.topics}): ${s.excerpt}`
          )
          .join('\n')}`
      : '';

  const syllabusText =
    eliteMode === 'hybrid_crossover' && secondarySubject
      ? `Bridging ${subject} AND ${secondarySubject} strictly inside GATE CSE 2027 syllabus`
      : GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject)?.topics.join(', ') ||
        'GATE CSE 2027 Official 12-Subject Syllabus';

  const avoidBlock =
    avoidStems.length > 0
      ? `\n\nALREADY USED — DO NOT REPEAT OR REPHRASE:\n${avoidStems
          .slice(-20)
          .map((s, idx) => `${idx + 1}. ${s.replace(/\s+/g, ' ').slice(0, 130)}`)
          .join('\n')}`
      : '';

  const baseRules = `You are an IIT Madras + Harvard CS + Oxford-caliber GATE CSE 2027 question setter.
Return ONLY a valid JSON array of EXACTLY ${needed} distinct original question(s).
NEVER copy seeds verbatim, NEVER repeat or rephrase another question, and stay strictly inside official GATE CSE 2027 syllabus.
Escape all JSON backslashes cleanly ("\\\\frac", "\\\\theta", "\\\\Sigma", "\\\\log", "\\\\times"). Keep explanations crisp (2-3 lines).`;

  if (eliteMode === 'counterexample') {
    const systemPrompt = `${baseRules}
MODE: BREAK IT WITH A COUNTEREXAMPLE (MSQ Immunity).
Every question must present a tempting C snippet, recurrence, algorithm claim, CFG/DFA statement, deadlock scenario, or SQL query that holds on normal inputs but fails on a subtle edge case (e.g., epsilon, n=0, self-loops, disconnected graph, NULL, 1-instance deadlock, non-serializable schedule, overflow).
Schema per object:
{
  "type": "MCQ" | "MSQ",
  "subject": "string",
  "topic": "string",
  "marks": 2,
  "question": "Statement/snippet + prompt asking which input(s) break the claim",
  "claimStatement": "Short exact claim/snippet under test",
  "options": ["A input", "B input", "C input", "D input"],
  "correctAnswer": "C" or ["B","D"],
  "acceptedCounterexamples": ["n=0", "0", "empty string"],
  "normalInputsPass": "1-line explanation why ordinary inputs mislead students",
  "counterexampleTrace": "2-line concrete trace showing how the winning input breaks the claim",
  "msqImmunityRule": "1-line rule to prevent false-true traps in MSQs",
  "explanation": "Concise verification summary",
  "wrongOptionReasons": {"A":"...","B":"...","C":"...","D":"..."},
  "gateTrap": "1-sentence trap warning",
  "shortcutFormula": "Edge-case checklist",
  "source": "APNANIL_AI"
}`;

    const userPrompt = `Batch #${batchIndex + 1}: Generate EXACTLY ${needed} Counterexample Breaker questions.
Subject Focus: ${subject} | Topics: ${topicInstruction}
Allowed Format: ${mix.filter((m) => m !== 'NAT').join(', ') || 'MCQ, MSQ'}
Slots:\n${slotAngles.join('\n')}
Syllabus: ${syllabusText}${seedContext}${avoidBlock}`;

    return { systemPrompt, userPrompt };
  }

  if (eliteMode === 'hybrid_crossover') {
    const systemPrompt = `${baseRules}
MODE: IIT CROSSOVER 2-MARK HYBRID (${subject} x ${secondarySubject || 'Computer Architecture'}).
Every question MUST genuinely bridge concepts from BOTH subjects to solve (no artificial stitching). Favor NAT and MSQ 2-mark problems (${crossoverTier || 'IIT 2-Mark Standard'}).
Schema per object:
{
  "type": "NAT" | "MSQ" | "MCQ",
  "subject": "${subject}",
  "secondarySubject": "${secondarySubject || 'Computer Organization & Architecture'}",
  "topic": "Cross-topic bridge title",
  "marks": 2,
  "question": "Crisp Markdown + KaTeX 2-mark crossover problem statement",
  "options": ["A","B","C","D"] (omit for NAT),
  "correctAnswer": "48" or ["A","C"] or "B",
  "natRange": {"min": 47.9, "max": 48.1} (only for NAT),
  "explanation": "Concise 2-3 line cross-domain KaTeX derivation",
  "wrongOptionReasons": {"A":"...","B":"...","C":"...","D":"..."} or common NAT mistake,
  "gateTrap": "1-sentence boundary/interface trap between both subjects",
  "shortcutFormula": "Combined relation bridging both domains",
  "source": "APNANIL_AI"
}`;

    const userPrompt = `Batch #${batchIndex + 1}: Generate EXACTLY ${needed} Hybrid Crossover 2-mark questions bridging "${subject}" and "${secondarySubject}".
Rigour Tier: ${crossoverTier || 'IIT 2-Mark Standard'}
Allowed Formats: ${mix.join(', ')}
Slots:\n${slotAngles.join('\n')}${seedContext}${avoidBlock}`;

    return { systemPrompt, userPrompt };
  }

  if (eliteMode === 'nat_precision') {
    const systemPrompt = `${baseRules}
MODE: NAT UNIT & PRECISION TRAP DRILLS (STRICTLY NAT ONLY).
Target high-frequency IIT GATE killers: 1024 vs 1000, Mbps vs MBps (x8 vs /8), log2 vs ln, 0-based vs 1-based indexing, byte vs word addressing, header overhead, and rounding.
MANDATORY: Include 2-3 realistic "commonWrongTraps" predictions per NAT so client checks diagnose unit/power/index slips instantly.
Schema per object:
{
  "type": "NAT",
  "subject": "string",
  "topic": "string",
  "marks": 2,
  "question": "Numerical problem statement ending clearly with exact target units & decimal rounding instructions",
  "correctAnswer": "137.5",
  "natRange": {"min": 137.4, "max": 137.6},
  "commonWrongTraps": [
    {"wrongValue": 1000, "tolerance": 0.5, "diagnosis": "Method right — used 10^3 (1000) instead of 2^10 (1024)!"},
    {"wrongValue": 17.19, "tolerance": 0.2, "diagnosis": "Unit slip — forgot bits-to-bytes conversion (x8 or /8)!"}
  ],
  "explanation": "Concise 2-3 line unit-verified KaTeX calculation",
  "wrongOptionReasons": "List the top unit/indexing slip traps avoided above.",
  "gateTrap": "1-sentence precision/unit warning",
  "shortcutFormula": "Exact unit-clean formula",
  "source": "APNANIL_AI"
}`;

    const userPrompt = `Batch #${batchIndex + 1}: Generate EXACTLY ${needed} NAT-only Precision Trap questions.
Subject Focus: ${subject} | Topics: ${topicInstruction}
Difficulty: ${difficultyLabel}
Slots:\n${slotAngles.join('\n')}
Syllabus: ${syllabusText}${seedContext}${avoidBlock}`;

    return { systemPrompt, userPrompt };
  }

  if (eliteMode === 'step_lock') {
    const systemPrompt = `${baseRules}
MODE: STEP-LOCK DRY-RUN TRACE CHECKPOINTS.
Targets: C pointers & recursion, fork() process trees, 5-stage RISC pipeline stalls, TCP cwnd/ssthresh, OS paging/scheduling timelines, DP/graph steps.
Put clean monospace code/table/protocol trace in "codeOrScenario", then provide 2-3 sequential "checkpoints" with instant verification strings.
Schema per object:
{
  "type": "MCQ" | "NAT",
  "subject": "string",
  "topic": "string",
  "marks": 2,
  "question": "Short prompt introducing the trace and final target question",
  "codeOrScenario": "Clean monospace trace/C snippet/pipeline table (plain text code inside here)",
  "options": ["A","B","C","D"] (if final answer is MCQ; omit for NAT),
  "correctAnswer": "Final checkpoint expected answer (or option letter)",
  "natRange": {"min": 10, "max": 10} (if NAT),
  "checkpoints": [
    {
      "stepNumber": 1,
      "prompt": "Checkpoint 1 question at early step",
      "options": ["Choice 1", "Choice 2", "Choice 3", "Choice 4"] (optional concise choices or omit for numeric/short text input),
      "expectedAnswer": "exact short answer (or Choice text)",
      "acceptAlternatives": ["alt formatting"],
      "catchBugMessage": "Exact execution bug explanation if student misses this step",
      "stateSummaryAfterStep": "True state entering Step 2"
    },
    {
      "stepNumber": 2,
      "prompt": "Checkpoint 2 final execution question",
      "expectedAnswer": "final exact value",
      "acceptAlternatives": [],
      "catchBugMessage": "Exact bug explanation at Step 2",
      "stateSummaryAfterStep": "Final execution state"
    }
  ],
  "explanation": "Concise 2-line end-to-end execution summary",
  "wrongOptionReasons": "Common off-by-one / aliasing trace error",
  "gateTrap": "1-sentence execution trap",
  "shortcutFormula": "Invariant check",
  "source": "APNANIL_AI"
}`;

    const userPrompt = `Batch #${batchIndex + 1}: Generate EXACTLY ${needed} Step-Lock Dry-Run checkpoint questions.
Domain Focus: ${subject} | Topics: ${topicInstruction}
Slots:\n${slotAngles.join('\n')}
Syllabus: ${syllabusText}${seedContext}${avoidBlock}`;

    return { systemPrompt, userPrompt };
  }

  // Standard / Custom Test enhanced with PYQ Structural Anchors + IIT/Harvard/Oxford clarity
  const systemPrompt = `${baseRules}
Schema per object:
{
  "type": "MCQ" | "MSQ" | "NAT",
  "subject": "string",
  "topic": "string",
  "marks": 1 | 2,
  "question": "Crisp Markdown + KaTeX ($...$, $$...$$) problem statement",
  "options": ["A text", "B text", "C text", "D text"] (omit for NAT),
  "correctAnswer": "A" | ["A","C"] | "42.5",
  "natRange": {"min": 42.4, "max": 42.6} (only for NAT),
  "explanation": "Concise 2-line KaTeX solution",
  "wrongOptionReasons": {"A": "Brief note", "B": "Brief note", "C": "Brief note", "D": "Brief note"} (or brief NAT note),
  "gateTrap": "1-sentence GATE trap warning",
  "shortcutFormula": "Core formula + quick check",
  "source": "APNANIL_AI"
}`;

  const userPrompt = `Batch #${batchIndex + 1} — Generate EXACTLY ${needed} UNIQUE question(s).
Subject: ${subject} | Topics: ${topicInstruction}
Difficulty: ${difficultyLabel}
Allowed Formats: ${mix.join(', ')}
Distinct Slot Assignments:\n${slotAngles.join('\n')}
Syllabus: ${syllabusText}${seedContext}${avoidBlock}`;

  return { systemPrompt, userPrompt };
}
