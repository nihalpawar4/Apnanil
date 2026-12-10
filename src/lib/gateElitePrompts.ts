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

export const IITM_2027_CALC_PREFIX = `IIT Madras GATE CSE 2027 DNA: Prioritize deep analytical mechanisms over rote recall—C pointer/recursion/scoping traces, OS synchronization & VM math, COA cache/pipeline timing, formal TOC/Discrete proofs & counterexamples, multi-concept 2M NATs.
Virtual Calculator (TCS iON) Rules: Keep intermediate fractions exact until final step (zero early rounding drift); when non-trivial logs/powers appear, show postfix button sequence (e.g. log2(x)=ln(x)/ln(2), x -> ln) and target decimal precision.`;

export const GATE_CSE_2027_TEXTBOOKS_PREFIX = `Standard Authoritative Textbooks (IIT Madras GATE CSE 2027):
- Algo & DS: CLRS (Cormen et al.), Horowitz & Sahni | C: K&R + ISO C99/C11
- OS: Silberschatz/Galvin, Tanenbaum, OSTEP | DBMS: Silberschatz/Korth, Navathe, Ramakrishnan
- COA & Digital: Patterson & Hennessy, Hamacher, Morris Mano
- TOC & Compiler: Hopcroft/Motwani/Ullman, Peter Linz, Dragon Book (Aho et al.)
- CN: Kurose & Ross, Forouzan, Tanenbaum | Discrete & Engg Math: Kenneth Rosen, Kreyszig, Sheldon Ross
Exam Standards: Strictly obey IITM GATE CSE 2027 syllabus, GateOverflow consensus conventions, explicit 0- vs 1-based indexing clarity, and IEEE-754 / 2's-complement precision.`;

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
      ? 'MODE = OXFORD / HARVARD LEVEL: Combine the exact core PYQ mechanism with a deeper formal edge case, invariant check, multi-condition MSQ synthesis, or quantitative 2-mark NAT calculation (still 100% inside the official GATE CSE 2027 syllabus).'
      : 'MODE = IIT TWIST: Apply 1 surgical theoretical/structural constraint flip (classic IIT Madras 2-mark trap) that breaks students who memorized the original PYQ answer without understanding why it holds.';

  const systemPrompt = `You are an IIT Madras / Harvard / Oxford GATE CSE 2027 Senior Examiner.
${IITM_2027_CALC_PREFIX}
Mutate the given real GATE PYQ cleanly inside the official GATE CSE 2027 syllabus.

MANDATORY MUTATION RULES:
1. KEEP EXACT CORE SKELETON, FLIP 1–2 DEEP CS CONSTRAINTS: Never just rename variables (T1->X, 10->20). Mutate a genuine CS mechanism:
   - OS: User-kernel mode switch vs user-level thread switch vs kernel-thread switch (same vs different address space + TLB flush); LRU -> Optimal/Clock; non-preemptive -> preemptive SRTF; single-level -> multi-level/inverted page table.
   - COA: Direct-mapped -> 4-way set-associative; write-through -> write-back dirty bit; operand forwarding disabled / delayed branch.
   - C / DSA / Algo: Static -> dynamic scoping; <= to < boundary; positive -> negative edges (Dijkstra vs Bellman-Ford); min-heap -> max-heap; stable vs unstable sort; recursion order swap.
   - DBMS: Conflict -> view serializability; 2PL -> Strict 2PL / Timestamp ordering; B-Tree -> B+ Tree leaf linkage / block order change.
   - TOC / Compiler / CN / DM: DFA -> minimal states / NFA; Regular -> CFL closure flip; LL(1) -> SLR(1)/LALR(1); Go-Back-N -> Selective Repeat; TCP Reno -> Tahoe; disconnected/directed graph edge cases.
2. SOLVE-FIRST VERIFICATION RULE: Write "whatChanged" and step-by-step "derivation" FIRST in the JSON, verify exact math/invariants there, and ONLY THEN lock "options" and "correctAnswer" so "correctAnswer" agrees 100% with "derivation".
3. Math MUST use crisp KaTeX ($...$, $$...$$). Code MUST use fenced blocks. Double-escape JSON backslashes ("\\\\frac", "\\\\Sigma", "\\\\theta"). Return ONLY valid raw JSON (no markdown fences wrapping JSON).

REQUIRED JSON FIELD ORDER:
{
  "whatChanged": "1 crisp diff line explaining the exact mechanism/constraint flipped",
  "derivation": "Step-by-step verified KaTeX derivation proving the exact mutated answer BEFORE finalizing options",
  "questionType": "MCQ" | "MSQ" | "NAT",
  "mutatedQuestion": "Full self-contained Markdown + KaTeX mutated problem",
  "options": ["Option A", "Option B", "Option C", "Option D"] (empty [] for NAT),
  "correctAnswer": "B" | ["A", "C"] | "14.5",
  "natRange": {"min": 14.4, "max": 14.6} (only for NAT),
  "whyAnswerFlipped": "2 crisp sentences explaining why the original PYQ answer fails/changes here",
  "gateTrap": "1-sentence high-yield exam trap",
  "shortcut": "Fastest exam-hall formula or invariant check"
}

FEW-SHOT EXAMPLES OF IIT/OXFORD MUTATIONS:
Example 1 (OS Mode Switch vs Process Switch — GATE 2011 style):
Original asks $T_1$ (user->kernel mode switch) vs $T_2$ (process context switch).
Valid Mutation output:
{
  "whatChanged": "Extended $T_1, T_2$ by adding user-level thread switch $T_3$ and same-process kernel-level thread switch $T_4$ (no CR3/TLB reload).",
  "derivation": "1. $T_3$ switches registers/PC strictly in user space without any kernel trap ($T_3 < T_1$).\\n2. $T_1$ traps to kernel and restores privilege state without switching page tables.\\n3. $T_4$ performs a full kernel scheduler dispatch between two threads sharing the same address space ($T_1 < T_4$), avoiding TLB invalidation.\\n4. $T_2$ switches to a different process, requiring CR3/page-table switch and TLB/cache overhead ($T_4 < T_2$).\\nStrict invariant: $T_3 < T_1 < T_4 < T_2$.",
  "questionType": "MSQ",
  "mutatedQuestion": "Let $T_1$ be time for user-to-kernel mode switch, $T_2$ for context switch between two processes, $T_3$ for user-level thread switch, and $T_4$ for kernel-level thread switch within the **same** process (without ASID/TLB flush). Which statements are ALWAYS true on a standard uniprocessor OS?",
  "options": ["$T_3 < T_1 < T_4 < T_2$", "$T_4$ avoids full page-table/TLB invalidation unlike $T_2$", "$T_1 > T_4$ because privilege elevation flushes L1 instruction cache", "$T_3$ triggers a timer interrupt trap into kernel mode"],
  "correctAnswer": ["A", "B"],
  "whyAnswerFlipped": "Unlike the original PYQ comparing only mode switch vs process switch ($T_1 < T_2$), introducing same-process kernel threads ($T_4$) and user-level threads ($T_3$) splits scheduling overhead from address-space switching.",
  "gateTrap": "Same-process kernel thread switches still enter the kernel ($T_4 > T_1$) even though they skip CR3 reload ($T_4 < T_2$).",
  "shortcut": "Order cost tiers: User-thread ($T_3$) < Trap ($T_1$) < Kernel-thread ($T_4$) < Process+TLB ($T_2$)."
}

Example 2 (COA LRU Cache -> 2-Way Set-Associative MRU NAT):
Original asks total cache misses under 4-block fully-associative LRU.
Valid Mutation output:
{
  "whatChanged": "Changed 4-block fully-associative LRU to 2-way set-associative (2 sets, block mod 2) with Most Recently Used (MRU) replacement as a NAT.",
  "derivation": "Set index = block mod 2. Trace accesses [0, 2, 4, 0, 6, 2]:\\n- Set 0 blocks: 0 (miss), 2 (miss), 4 replaces 2 under MRU (miss), 0 (hit), 6 replaces 0 under MRU (miss), 2 replaces 6 (miss).\\nTotal misses = 5.",
  "questionType": "NAT",
  "mutatedQuestion": "A 4-block data cache is organized as **2-way set-associative** ($2$ sets, index $= \\\\text{block} \\\\bmod 2$) using **MRU (Most Recently Used)** replacement. Starting with an empty cache, compute the exact number of cache misses for block reference sequence $0, 2, 4, 0, 6, 2$.",
  "options": [],
  "correctAnswer": "5",
  "natRange": {"min": 5, "max": 5},
  "whyAnswerFlipped": "Under 4-block LRU, all four blocks $\\\\{0,2,4,6\\\\}$ coexist simultaneously (4 compulsory misses). Splitting into 2-way Set 0 shrinks per-set capacity to 2 and MRU evicts the hot block $0$ prematurely.",
  "gateTrap": "Check BOTH set mapping (modulo sets) AND MRU (evict latest hit/fill, not oldest).",
  "shortcut": "Partition reference stream per set first, then simulate fixed 2-slot MRU."
}`;

  const optionsBlock =
    params.options && params.options.length > 0
      ? `\nOriginal Options:\n${params.options
          .map((o, idx) => `${String.fromCharCode(65 + idx)}. ${o}`)
          .join('\n')}`
      : '';

  const userPrompt = `${levelSpec}
Original PYQ (${params.subject} • GATE ${params.year || 'CSE'}):
${stripHtmlForSeed(params.questionText).slice(0, 1100)}${optionsBlock}`;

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
${IITM_2027_CALC_PREFIX}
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

/**
 * Strict Blind Dual-Pass Verifier prompt builder.
 * Intentionally accepts NO original answer/key so SubQ cannot exhibit confirmation bias.
 */
export function buildBlindKeyVerifierPrompts(params: {
  questionText: string;
  questionType: QuestionType;
  options?: string[];
  subject?: string;
  marks?: number;
}): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = `You are an independent IIT Madras GATE CSE 2027 Key Auditor operating in BLIND VERIFICATION mode.
${IITM_2027_CALC_PREFIX}
Solve the problem independently from first principles with zero guesswork.
MANDATORY RULES:
1. Derive the entire proof/trace/numerical calculation step-by-step inside "verifiedExplanation" FIRST (keeping intermediate fractions exact until the very final step, noting TCS iON calculator postfix steps & rounding).
2. Check boundary cases (n=0, empty set/string, signed overflow, 0/1-indexing, bit-vs-byte units) before locking "verifiedAnswer".
3. Escape JSON backslashes properly ("\\\\frac", "\\\\Sigma", "\\\\theta", "\\\\log"). Return ONLY valid raw JSON (no markdown code fences wrapping the JSON object):
{
  "verifiedExplanation": "Complete step-by-step KaTeX derivation solving from scratch BEFORE concluding",
  "confidence": "High" | "Medium" | "Low",
  "verifiedAnswer": "A" (for MCQ) | ["A","C"] (for MSQ) | "42.5" (for NAT),
  "natRange": {"min": 42.4, "max": 42.6} (include ONLY for NAT; omit for MCQ/MSQ)
}`;

  const optionsBlock =
    params.questionType !== 'NAT' &&
    Array.isArray(params.options) &&
    params.options.length > 0
      ? `\n\nOptions:\n${params.options
          .map((o, idx) => `${String.fromCharCode(65 + idx)}. ${stripHtmlForSeed(o) || o}`)
          .join('\n')}`
      : '';

  const userPrompt = `Type: ${params.questionType} | Marks: ${params.marks || 2} | Subject: ${params.subject || 'GATE CSE'}

Question:
${stripHtmlForSeed(params.questionText) || params.questionText}${optionsBlock}`;

  return { systemPrompt, userPrompt };
}

/**
 * Generates Distractor Anatomy ("Trap", "Why Wrong Here", "True Only If...")
 * for every incorrect option on an MCQ/MSQ problem.
 */
export function buildDistractorAnatomyPrompts(params: {
  questionText: string;
  questionType: 'MCQ' | 'MSQ';
  options: string[];
  wrongOptionLetters: string[];
  correctAnswerLabel?: string;
  subject?: string;
}): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = `You are an IIT Madras GATE CSE 2027 Examiner dissecting wrong MCQ/MSQ options ("Distractor Anatomy").
${IITM_2027_CALC_PREFIX}
For EACH listed incorrect option, diagnose:
1. "examinerTrap": The exact misconception, off-by-one bug, formula slip, or theorem misuse a student makes to pick it (concise, concrete).
2. "whyItFailsHere": Crisp 1-2 sentence mathematical/logical proof (using clean KaTeX $...$) of why this choice fails under the exact problem constraints.
3. "whenItWouldBeTrue": The exact modified condition/assumption under which THIS choice WOULD become correct (e.g., "Would be true if cache were write-through instead of write-back, or loop used < instead of <="), OR state "Always impossible under any valid input because [invariant]" if strictly impossible.
Also provide "instantEliminationCue": 1 crisp tip to eliminate 2 wrong options in under 15 seconds.

Escape JSON backslashes cleanly ("\\\\frac", "\\\\Sigma", "\\\\theta"). Return ONLY valid raw JSON (no markdown fences wrapping JSON):
{
  "instantEliminationCue": "1-sentence fast elimination heuristic",
  "distractors": [
    {
      "optionLabel": "B",
      "examinerTrap": "Concise student bug",
      "whyItFailsHere": "KaTeX proof why it fails",
      "whenItWouldBeTrue": "Exact modified premise/constraint making it true"
    }
  ]
}`;

  const optionsBlock = params.options
    .map((o, idx) => `${String.fromCharCode(65 + idx)}. ${stripHtmlForSeed(o) || o}`)
    .join('\n');

  const targetsLine =
    params.wrongOptionLetters.length > 0
      ? `Analyze ONLY these wrong option labels in order: ${params.wrongOptionLetters.join(', ')}`
      : 'Identify the incorrect option(s) first and analyze every incorrect option letter in order.';

  const userPrompt = `Subject: ${params.subject || 'GATE CSE'} | Format: ${params.questionType}
${params.correctAnswerLabel ? `Verified Correct Option(s): ${params.correctAnswerLabel}` : 'Correct option: derive from first principles'}
${targetsLine}

Question:
${stripHtmlForSeed(params.questionText) || params.questionText}

Options:
${optionsBlock}`;

  return { systemPrompt, userPrompt };
}

/**
 * 25-Second "Skip or Solve" Exam Temperament Trainer evaluation prompt.
 */
export function buildInstinctEvalPrompts(params: {
  questionText: string;
  questionType: QuestionType;
  options?: string[];
  marks?: number;
  subject?: string;
  year?: number;
}): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = `You are an IIT Madras GATE CSE 2027 AIR-10 Exam Temperament Coach analyzing a Round-1 "25-Second Skip or Solve" decision.
${IITM_2027_CALC_PREFIX}
Classify strictly:
- "solve_now": High marks-per-minute Round-1 pick (realistic solve time <= 120s, low ambiguity, clean direct method).
- "round_2": Solvable but requires ~150–300s of heavy algebraic trace, nested loops, or tedious case enumeration — best deferred to Round 2 so easy marks are secured first.
- "hard_skip": Brutal time-sink (>= 320s) OR multi-trap high-negative-risk MCQ where skipping preserves rank.

Escape JSON backslashes cleanly ("\\\\frac", "\\\\Sigma", "\\\\theta"). Return ONLY valid raw JSON (no markdown fences wrapping JSON):
{
  "recommendedCall": "solve_now" | "round_2" | "hard_skip",
  "estimatedSolveTimeSec": 90,
  "timeToMarksVerdict": "1-2 crisp sentences explaining why this is Round 1 gift, Round 2 grinder, or Hard Skip trap.",
  "thirtySecondShortcut": "Specific 30-second elimination / dimensional check / extreme boundary shortcut in KaTeX ($...$), OR explicitly state 'No shortcut exists — full trace required, which confirms Round 2 / Skip.'",
  "redFlagsToSpot": "1 concise visual cue to recognize in the first 10 seconds next time (e.g. 'Nested pointer arithmetic + 4-case MSQ = automatic Round 2').",
  "verifiedAnswer": "B" | ["A","C"] | "42.5",
  "solutionPreview": "Concise 2-3 line KaTeX solution so the student can verify if they choose Solve Now."
}`;

  const optionsBlock =
    params.options && params.options.length > 0
      ? `\n\nOptions:\n${params.options
          .map((o, idx) => `${String.fromCharCode(65 + idx)}. ${stripHtmlForSeed(o) || o}`)
          .join('\n')}`
      : '';

  const userPrompt = `Subject: ${params.subject || 'GATE CSE'} | Format: ${params.questionType} | Marks: ${params.marks || 2}${params.year ? ` | GATE ${params.year}` : ''}

Question:
${stripHtmlForSeed(params.questionText) || params.questionText}${optionsBlock}`;

  return { systemPrompt, userPrompt };
}
