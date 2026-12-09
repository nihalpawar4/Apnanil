import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import { buildEliteGeneratePrompts } from '@/lib/gateElitePrompts';
import { sanitizeAndParseQuestionArray } from '@/lib/jsonRepair';
import {
  createUniqueQuestionId,
  isDuplicateQuestionStem,
} from '@/lib/questionDedupe';
import {
  EliteModeKind,
  NatWrongTrap,
  Question,
  QuestionType,
  StepLockCheckpoint,
  TestDifficulty,
} from '@/types';

export interface GenerateBatchBody {
  mode: string;
  eliteMode?: EliteModeKind;
  subject: string;
  secondarySubject?: string;
  crossoverTier?: string;
  topic: string;
  selectedTopics?: string[];
  customTopic?: string;
  difficulty?: TestDifficulty;
  mix: QuestionType[];
  batchIndex: number;
  batchSize: number;
  testId?: string;
  startNumber?: number;
  avoidStems?: string[];
}

export interface RawAiQuestion {
  type?: string;
  subject?: string;
  secondarySubject?: string;
  topic?: string;
  marks?: number;
  question?: string;
  options?: string[];
  correctAnswer?: string | string[];
  natRange?: { min?: number; max?: number };
  explanation?: string;
  wrongOptionReasons?: string | Record<string, string>;
  gateTrap?: string;
  shortcutFormula?: string;
  mermaidCode?: string;
  twistNote?: string;
  claimStatement?: string;
  normalInputsPass?: string;
  counterexampleTrace?: string;
  acceptedCounterexamples?: string[];
  msqImmunityRule?: string;
  commonWrongTraps?: NatWrongTrap[];
  codeOrScenario?: string;
  checkpoints?: StepLockCheckpoint[];
}

export function resolveSubqModel(): string {
  const raw = (process.env.SUBQ_MODEL || 'subq-savant-1.4').trim();
  if (!raw || /subq-savant-latest/i.test(raw)) return 'subq-savant-1.4';
  return raw;
}

export function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.subq.ai/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

export function resolveEliteMode(body: GenerateBatchBody): EliteModeKind {
  if (body.eliteMode) return body.eliteMode;
  const m = String(body.mode || '').toLowerCase();
  if (m.includes('counterexample') || m.includes('break')) return 'counterexample';
  if (m.includes('hybrid') || m.includes('crossover')) return 'hybrid_crossover';
  if (m.includes('nat') || m.includes('precision')) return 'nat_precision';
  if (m.includes('step') || m.includes('dry')) return 'step_lock';
  return 'standard';
}

export function normalizeAiQuestion(
  raw: RawAiQuestion,
  fallbackSubject: string,
  fallbackTopic: string,
  testId: string,
  zeroBasedIndex: number,
  eliteMode: EliteModeKind,
  fallbackSecondary?: string,
  forcedMarks?: 1 | 2
): Question {
  const rawType = String(raw.type || (eliteMode === 'nat_precision' ? 'NAT' : 'MCQ')).toUpperCase();
  let type: QuestionType =
    rawType === 'MSQ' || rawType === 'NAT' ? rawType : 'MCQ';
  if (eliteMode === 'nat_precision') type = 'NAT';
  if (eliteMode === 'counterexample' && type === 'NAT') type = 'MCQ';

  const marks: 1 | 2 =
    forcedMarks === 1 || forcedMarks === 2
      ? forcedMarks
      : raw.marks === 1 && eliteMode === 'standard'
        ? 1
        : 2;

  const cleanOptions =
    type === 'NAT'
      ? undefined
      : Array.isArray(raw.options) && raw.options.length >= 2
        ? raw.options.slice(0, 4).map(String)
        : ['Option A', 'Option B', 'Option C', 'Option D'];

  const correctAnswer =
    type === 'MSQ'
      ? Array.isArray(raw.correctAnswer)
        ? raw.correctAnswer
            .flatMap((s) => String(s).split(/[\s,;]+/))
            .map((s) => s.trim().toUpperCase())
            .filter((s) => /^[A-D]$/.test(s))
        : String(raw.correctAnswer || 'A')
            .split(/[\s,;]+/)
            .map((s) => s.trim().toUpperCase())
            .filter((s) => /^[A-D]$/.test(s))
      : String(raw.correctAnswer ?? (type === 'NAT' ? '0' : 'A')).trim();

  if (Array.isArray(correctAnswer) && correctAnswer.length === 0) {
    correctAnswer.push('A');
  }

  const natRange =
    type === 'NAT' &&
    raw.natRange &&
    typeof raw.natRange.min === 'number' &&
    typeof raw.natRange.max === 'number'
      ? { min: raw.natRange.min, max: raw.natRange.max }
      : undefined;

  const checkpoints = Array.isArray(raw.checkpoints)
    ? raw.checkpoints.map((cp, idx) => ({
        stepNumber: Number(cp.stepNumber) || idx + 1,
        prompt: String(cp.prompt || `Checkpoint ${idx + 1}`),
        expectedAnswer: String(cp.expectedAnswer ?? ''),
        options: Array.isArray(cp.options) ? cp.options.map(String) : undefined,
        acceptAlternatives: Array.isArray(cp.acceptAlternatives)
          ? cp.acceptAlternatives.map(String)
          : undefined,
        catchBugMessage: String(
          cp.catchBugMessage || 'Check the state transition carefully at this step.'
        ),
        stateSummaryAfterStep: String(cp.stateSummaryAfterStep || ''),
      }))
    : undefined;

  const commonWrongTraps = Array.isArray(raw.commonWrongTraps)
    ? raw.commonWrongTraps
        .filter((t) => typeof t.wrongValue === 'number')
        .map((t) => ({
          wrongValue: Number(t.wrongValue),
          tolerance: Math.max(0.001, Number(t.tolerance) || 0.1),
          diagnosis: String(t.diagnosis || 'Check unit/power conversion.'),
        }))
    : undefined;

  return {
    id: createUniqueQuestionId(testId, zeroBasedIndex),
    questionNumber: String(zeroBasedIndex + 1),
    type,
    subject: raw.subject || fallbackSubject,
    secondarySubject:
      eliteMode === 'hybrid_crossover'
        ? raw.secondarySubject || fallbackSecondary
        : undefined,
    topic: raw.topic || fallbackTopic,
    marks,
    question: String(raw.question || '').trim(),
    options: cleanOptions,
    correctAnswer,
    natRange,
    explanation: String(
      raw.explanation || 'Apply first-principles GATE CSE derivation cleanly.'
    ),
    wrongOptionReasons:
      raw.wrongOptionReasons ||
      'Verify boundary conditions, quantifier scope, and units.',
    gateTrap: String(raw.gateTrap || 'Verify units and boundary constraints.'),
    shortcutFormula: String(
      raw.shortcutFormula || 'Check standard theorem preconditions.'
    ),
    mermaidCode: raw.mermaidCode ? String(raw.mermaidCode) : undefined,
    source: 'APNANIL_AI',
    createdAt: new Date().toISOString(),
    eliteMode: eliteMode !== 'standard' ? eliteMode : undefined,
    twistNote: raw.twistNote ? String(raw.twistNote) : undefined,
    claimStatement: raw.claimStatement ? String(raw.claimStatement) : undefined,
    normalInputsPass: raw.normalInputsPass ? String(raw.normalInputsPass) : undefined,
    counterexampleTrace: raw.counterexampleTrace
      ? String(raw.counterexampleTrace)
      : undefined,
    acceptedCounterexamples: Array.isArray(raw.acceptedCounterexamples)
      ? raw.acceptedCounterexamples.map(String)
      : undefined,
    msqImmunityRule: raw.msqImmunityRule ? String(raw.msqImmunityRule) : undefined,
    commonWrongTraps,
    codeOrScenario: raw.codeOrScenario ? String(raw.codeOrScenario) : undefined,
    checkpoints,
  };
}

const ELITE_FALLBACKS: Record<Exclude<EliteModeKind, 'standard'>, Question[]> = {
  counterexample: [
    {
      id: 'ce-1',
      type: 'MCQ',
      subject: 'Algorithms',
      topic: 'Dijkstra Negative Weight Counterexample',
      marks: 2,
      eliteMode: 'counterexample',
      question:
        'Claim: *"If graph $G$ has no negative-weight cycles, Dijkstra\'s greedy algorithm computes correct shortest paths from source $s$ even when some edges have negative weight."* Which input breaks this claim?',
      claimStatement: 'Dijkstra holds on any graph without negative cycles.',
      options: [
        '$V=\\{s,a,b\\}$, edges $s\\to a(4), s\\to b(2), a\\to b(-5)$',
        'A DAG with all positive edge weights',
        'An undirected weighted tree with positive weights',
        'Complete graph $K_3$ with all weights equal to $+1$',
      ],
      correctAnswer: 'A',
      acceptedCounterexamples: ['negative edge', 's->a->b', 'a->b(-5)'],
      normalInputsPass:
        'When the shortest path goes through shorter positive edges directly, Dijkstra never needs to reopen finalized vertices.',
      counterexampleTrace:
        'Dijkstra pops $b$ first with distance $2$ and locks it permanently, missing $s\\to a\\to b$ of total weight $4 + (-5) = -1$.',
      msqImmunityRule:
        'Always test a 3-vertex diamond/triangle with a negative relaxation edge behind a heavier positive prefix.',
      explanation:
        'Once $b$ is extracted from the min-priority queue at distance $2$, Dijkstra never updates it even though path $s\\to a\\to b$ yields $-1$.',
      wrongOptionReasons: {
        A: 'Breaks Dijkstra: finalizes b at 2 before finding 4-5=-1.',
        B: 'All weights positive — Dijkstra is valid.',
        C: 'Positive tree weights — Dijkstra is valid.',
        D: 'Uniform positive weights — Dijkstra reduces to BFS cleanly.',
      },
      gateTrap: 'Absence of negative cycles does NOT rescue Dijkstra from negative edges.',
      shortcutFormula: 'Look for heavy prefix + negative suffix bypassing greedy lock.',
      source: 'APNANIL_AI',
    },
    {
      id: 'ce-2',
      type: 'MCQ',
      subject: 'Theory of Computation',
      topic: 'CFG / Regular Closure Edge Cases',
      marks: 2,
      eliteMode: 'counterexample',
      question:
        'Claim: *"In every minimal DFA without unreachable states, adding a single self-loop on the start state accepts $\\epsilon$ and makes the language infinite."* Which minimal DFA breaks this?',
      options: [
        'A 1-state DFA accepting $\\Sigma^*$ with start state already accepting',
        'A 2-state DFA accepting strings starting with $a$',
        'A 3-state DFA accepting strings of even length',
        'A 2-state DFA over $\\{a\\}$ accepting $\{a\}$',
      ],
      correctAnswer: 'A',
      acceptedCounterexamples: ['sigma*', 'single accepting state', 'q0 final'],
      normalInputsPass:
        'On finite-language DFAs without cycles, adding a self-loop creates infinitely many accepted strings.',
      counterexampleTrace:
        'If the minimal DFA already accepts $\\Sigma^*$, a self-loop on ALL symbols changes nothing extra or on one symbol keeps $\\Sigma^*$ identical; also if start state cannot reach any accepting state ($L=\\emptyset$), self-loop on dead state STILL accepts $\\emptyset$ (finite)!',
      msqImmunityRule:
        'Test $\\emptyset$ (unreachable final / dead trap) and $\\Sigma^*$ whenever universal language claims appear.',
      explanation:
        'Empty-language minimal DFA (1 non-final trap state) with a self-loop still accepts zero strings (neither $\\epsilon$ nor infinite).',
      wrongOptionReasons: {
        A: 'Breaks the claim: language/loops already span $\\Sigma^*$ or trap case.',
        B: 'Adds arbitrary prefix loops if start state loops.',
        C: 'Creates odd/even transitions.',
        D: 'Produces $a^*$ which is infinite and contains $\\epsilon$.',
      },
      gateTrap: 'Edge languages $\\emptyset$ and $\\Sigma^*$ break 70% of TOC "always infinite" claims.',
      shortcutFormula: 'Test $\\emptyset$, $\\{\\epsilon\\}$, and $\\Sigma^*$ immediately.',
      source: 'APNANIL_AI',
    },
  ],
  hybrid_crossover: [
    {
      id: 'hyb-1',
      type: 'NAT',
      subject: 'Operating Systems',
      secondarySubject: 'Computer Organization & Architecture',
      topic: 'VIPT Cache × Virtual Paging Page-Coloring',
      marks: 2,
      eliteMode: 'hybrid_crossover',
      question:
        'A 32-bit byte-addressable CPU uses **4 KB pages** ($2^{12}$ bytes) and a virtually indexed, physically tagged (VIPT) **L1 data cache** with 64-byte blocks. For synonym-free VIPT indexing WITHOUT OS page coloring, what is the **minimum associativity** $k$ required if total L1 cache size is **32 KB**?',
      correctAnswer: '8',
      natRange: { min: 8, max: 8 },
      explanation:
        'For alias-free VIPT without page coloring, cache index bits + offset bits must fit inside page offset ($\\le 12$ bits), i.e., **Way size $\\le$ Page size ($4\\text{ KB}$)**.\n$$k = \\frac{32\\text{ KB}}{4\\text{ KB}} = 8$$',
      wrongOptionReasons:
        'Common mistakes: forgetting $2^{12} = 4\\text{ KB}$ way limit ($32/4=8$) or dividing by 64B blocks.',
      gateTrap:
        'VIPT alias avoidance condition links OS page size ($2^p$) directly to COA cache way size: $\\text{Cache Size} / k \\le \\text{Page Size}$.',
      shortcutFormula: '$$k_{\\min} = \\frac{\\text{Cache Size}}{\\text{Page Size}}$$',
      source: 'APNANIL_AI',
    },
    {
      id: 'hyb-2',
      type: 'NAT',
      subject: 'Programming & Data Structures',
      secondarySubject: 'Computer Organization & Architecture',
      topic: '2D Array Row-Major Stride × Direct-Mapped Cache Misses',
      marks: 2,
      eliteMode: 'hybrid_crossover',
      question:
        'An `int A[16][16]` array (`sizeof(int) = 4` bytes) is stored in **row-major** order starting at aligned address `0x0000`. It feeds a **direct-mapped 256-byte cache** with **32-byte blocks**. How many **cache misses** occur during a cold **column-major** traversal of all 256 elements?',
      correctAnswer: '256',
      natRange: { min: 256, max: 256 },
      explanation:
        'Each row is $16 \\times 4 = 64$ bytes. Every vertical column access steps by $+64$ bytes $= 2$ cache blocks! Wait: $16 \\times 64 = 1024$ bytes spans $4$ times the 256-byte cache ($1024 / 256 = 4$), so elements in rows $0, 4, 8, 12$ map to the SAME cache set and evict each other every column sweep — yielding **100% miss rate = 256 misses**!',
      wrongOptionReasons:
        'Answering 32 misses assumes spatial locality hits within a row, failing to see that column stride ($64$B) and array wrap ($1024$B > $256$B cache) evict every cached block before the next column begins.',
      gateTrap:
        'Verify BOTH spatial stride (`64B > 32B block`) AND conflict capacity across rows (`1024B > 256B` direct-mapped cache).',
      shortcutFormula: 'Conflict evicts block whenever row size $\\times$ rows $\\gg$ cache size in column traversal.',
      source: 'APNANIL_AI',
    },
  ],
  nat_precision: [
    {
      id: 'nat-p-1',
      type: 'NAT',
      subject: 'Computer Networks',
      topic: 'Throughput Mbps vs MBps × 1000 vs 1024 Conversion',
      marks: 2,
      eliteMode: 'nat_precision',
      question:
        'A network link operates at **$80\\text{ Mbps}$** ($80 \\times 10^6\\text{ bits/s}$) with zero protocol overhead. How many seconds does it take to transmit a file of exact size **$20\\text{ MiB}$** ($20 \\times 2^{20}\\text{ bytes}$)? (Round to 2 decimal places)',
      correctAnswer: '2.10',
      natRange: { min: 2.08, max: 2.11 },
      commonWrongTraps: [
        {
          wrongValue: 2.0,
          tolerance: 0.05,
          diagnosis: 'Method right — you used 10^6 instead of 2^20 (MiB binary bytes)!',
        },
        {
          wrongValue: 0.26,
          tolerance: 0.03,
          diagnosis: 'Unit slip — you forgot Bytes-to-bits conversion (x8)!',
        },
        {
          wrongValue: 16.78,
          tolerance: 0.2,
          diagnosis: 'Divided bits by bytes incorrectly instead of x8 on size.',
        },
      ],
      explanation:
        'Size in bits $= 20 \\times 2^{20} \\times 8 = 167,772,160\\text{ bits}$.\nTime $= \\frac{167,772,160}{80 \\times 10^6} = 2.097152 \\approx 2.10\\text{ s}$.',
      wrongOptionReasons:
        'Using $10^6$ for file size gives $2.00\\text{ s}$; omitting $\\times 8$ gives $0.26\\text{ s}$.',
      gateTrap:
        'In Networking/OS GATE questions, bandwidth (`Mbps`) uses decimal $10^6$ while memory/file size (`MB`/`MiB`) frequently uses $2^{20}$ — check Units carefully!',
      shortcutFormula: '$$t = \\frac{20 \\times 1.048576 \\times 8}{80} = 2.097\\text{ s}$$',
      source: 'APNANIL_AI',
    },
    {
      id: 'nat-p-2',
      type: 'NAT',
      subject: 'Operating Systems',
      topic: 'Byte vs Word Addressing × EMAT ms vs ns Trap',
      marks: 2,
      eliteMode: 'nat_precision',
      question:
        'A demand-paged system has TLB search time $t_{\\text{tlb}} = 10\\text{ ns}$, RAM access time $t_m = 100\\text{ ns}$, TLB hit ratio $h = 0.80$, and page fault rate $p = 0.0001$ ($0.01\\%$). Page fault service time is **$2\\text{ ms}$** ($2{,}000{,}000\\text{ ns}$). Compute EMAT in **nanoseconds** (exact integer).',
      correctAnswer: '330',
      natRange: { min: 329.5, max: 330.5 },
      commonWrongTraps: [
        {
          wrongValue: 130.2,
          tolerance: 1,
          diagnosis: 'Unit slip — used page fault time in ms (2) instead of ns (2,000,000)!',
        },
        {
          wrongValue: 320,
          tolerance: 2,
          diagnosis: 'Missed TLB time (+10 ns) on the miss path!',
        },
      ],
      explanation:
        'Normal memory time without page fault $= 0.8(10+100) + 0.2(10+200) = 88 + 42 = 130\\text{ ns}$.\nAdding page fault cost: $(1 - 0.0001)(130) + 0.0001 \\times 2{,}000{,}000 \\approx 130 + 200 = 330\\text{ ns}$.',
      wrongOptionReasons:
        'Forgetting `1 ms = 10^6 ns` drops the answer down to `130 ns`.',
      gateTrap: 'Always convert `ms` to `ns` (`× 10^6`) before computing EMAT!',
      shortcutFormula: '$$\\text{EMAT} = (1-p)\\text{EMAT}_{\\text{mem}} + p \\cdot t_{\\text{pf}}$$',
      source: 'APNANIL_AI',
    },
  ],
  step_lock: [
    {
      id: 'sl-1',
      type: 'NAT',
      subject: 'Programming & Data Structures',
      topic: 'C Double Pointers & Post-Increment Precedence Dry-Run',
      marks: 2,
      eliteMode: 'step_lock',
      question:
        'Trace the C program below step-by-step and enter the **final printed sum** of `a + *p + **pp`.',
      codeOrScenario: `int arr[] = {10, 20, 30, 40};
int *p = arr;
int **pp = &p;
int a = *(*pp)++;   // Checkpoint 1
int b = ++(**pp);   // Checkpoint 2
printf("%d", a + *p + **pp);`,
      correctAnswer: '52',
      natRange: { min: 52, max: 52 },
      checkpoints: [
        {
          stepNumber: 1,
          prompt: 'Checkpoint 1: After `int a = *(*pp)++;`, what are `(a, *p)`?',
          options: ['a = 10, *p = 20', 'a = 20, *p = 20', 'a = 11, *p = 11', 'a = 10, *p = 11'],
          expectedAnswer: 'a = 10, *p = 20',
          acceptAlternatives: ['10, 20', '10,20'],
          catchBugMessage:
            'Bug caught at Checkpoint 1: Postfix `++` binds tighter than prefix `*`, so `(*pp)++` increments `p` AFTER returning the old pointer to `arr[0]` (`10`)!',
          stateSummaryAfterStep: 'a = 10, p now points to arr[1] (value 20).',
        },
        {
          stepNumber: 2,
          prompt: 'Checkpoint 2: After `int b = ++(**pp);`, what is `**pp`?',
          expectedAnswer: '21',
          acceptAlternatives: ['21'],
          catchBugMessage:
            'Bug caught at Checkpoint 2: `++(**pp)` pre-increments `arr[1]` directly in place (`20 -> 21`), NOT the pointer `p`!',
          stateSummaryAfterStep: 'arr = {10, 21, 30, 40}, *p = 21, **pp = 21.',
        },
        {
          stepNumber: 3,
          prompt: 'Checkpoint 3: Final printed value `a + *p + **pp`?',
          expectedAnswer: '52',
          acceptAlternatives: ['52'],
          catchBugMessage:
            'Addition check: `a (10) + *p (21) + **pp (21) = 52`.',
          stateSummaryAfterStep: 'Prints 52 cleanly.',
        },
      ],
      explanation:
        '`*(*pp)++` saves `a = 10` and moves `p` to `&arr[1]`. `++(**pp)` increments `arr[1]` from `20` to `21`. Sum $= 10 + 21 + 21 = 52$.',
      wrongOptionReasons:
        'Incrementing `*p` before moving `p` or misreading `(*pp)++` vs `++(**pp)` gives wrong sums.',
      gateTrap: 'Postfix `++` has higher precedence than unary dereference `*`!',
      shortcutFormula: '`*p++` moves `p`; `++(*p)` modifies target.',
      source: 'APNANIL_AI',
    },
    {
      id: 'sl-2',
      type: 'NAT',
      subject: 'Computer Networks',
      topic: 'TCP Reno Congestion Window AIMD + Triple Dup-ACK Trace',
      marks: 2,
      eliteMode: 'step_lock',
      question:
        'A TCP Reno sender starts with `cwnd = 1 MSS` and `ssthresh = 8 MSS` at RTT 0. Follow the RTT events and determine `cwnd` (in MSS) right after **RTT 5**.',
      codeOrScenario: `RTT 0: cwnd = 1, ssthresh = 8 (Slow Start)
RTT 1..3: All ACKs succeed cleanly
RTT 4: 3 Duplicate ACKs trigger Fast Recovery (no timeout)
RTT 5: 1 new full ACK exits Fast Recovery`,
      correctAnswer: '4',
      natRange: { min: 4, max: 4 },
      checkpoints: [
        {
          stepNumber: 1,
          prompt: 'Checkpoint 1: What is `cwnd` (in MSS) at the end of RTT 3?',
          options: ['4', '6', '8', '9'],
          expectedAnswer: '8',
          acceptAlternatives: ['8', '8 MSS'],
          catchBugMessage:
            'Bug caught at RTT 3: Slow Start doubles `cwnd` every RTT up to `ssthresh` (`1 -> 2 -> 4 -> 8`)!',
          stateSummaryAfterStep: 'Entering RTT 4: cwnd = 8, ssthresh = 8.',
        },
        {
          stepNumber: 2,
          prompt: 'Checkpoint 2: After 3 Duplicate ACKs (Fast Retransmit) at RTT 4, what is the new `ssthresh`?',
          expectedAnswer: '4',
          acceptAlternatives: ['4', '4 MSS'],
          catchBugMessage:
            'Bug caught at RTT 4: 3 Dup-ACKs cut `ssthresh = cwnd / 2 = 8 / 2 = 4` (TCP Reno sets `cwnd = ssthresh = 4` after exiting Fast Recovery, NOT `1`!).',
          stateSummaryAfterStep: 'ssthresh = 4; exits Fast Recovery into Congestion Avoidance at cwnd = 4.',
        },
      ],
      explanation:
        'Slow start: `1 -> 2 -> 4 -> 8` at RTT 3. Triple Dup-ACK halves threshold to `4` (not reset to `1`), so after exiting Fast Recovery at RTT 5, `cwnd = 4 MSS`.',
      wrongOptionReasons:
        'Resetting `cwnd = 1` confuses Triple Dup-ACK (TCP Reno) with Retransmission Timeout!',
      gateTrap: 'RTO drops `cwnd` to `1`, whereas 3 Duplicate ACKs halve `cwnd` to `ssthresh`!',
      shortcutFormula: '3 Dup-ACK: $\\text{ssthresh} = \\lfloor\\text{cwnd}/2\\rfloor$.',
      source: 'APNANIL_AI',
    },
  ],
};

export function buildStrictUniqueFallback(
  eliteMode: EliteModeKind,
  subject: string,
  secondarySubject: string | undefined,
  mix: QuestionType[],
  needed: number,
  usedStems: string[],
  testId: string,
  startZeroIndex: number,
  customTopic?: string
): Question[] {
  const sourcePool =
    eliteMode !== 'standard'
      ? [...ELITE_FALLBACKS[eliteMode], ...VERIFIED_PYQ_FALLBACK_PACK]
      : VERIFIED_PYQ_FALLBACK_PACK;

  const bySubject =
    subject === 'All Subjects (Full Mock)' || subject.includes('Mixed')
      ? sourcePool
      : [
          ...sourcePool.filter(
            (q) => q.subject.toLowerCase() === subject.toLowerCase()
          ),
          ...sourcePool.filter(
            (q) => q.subject.toLowerCase() !== subject.toLowerCase()
          ),
        ];

  const mixFiltered =
    eliteMode === 'nat_precision'
      ? bySubject.filter((q) => q.type === 'NAT')
      : bySubject.filter((q) => mix.includes(q.type));
  const pool = [...mixFiltered, ...bySubject.filter((q) => !mixFiltered.includes(q))];

  const out: Question[] = [];
  for (const base of pool) {
    if (out.length >= needed) break;
    if (isDuplicateQuestionStem(base.question, usedStems, 0.65)) continue;

    usedStems.push(base.question);
    const idx = startZeroIndex + out.length;
    out.push({
      ...base,
      id: createUniqueQuestionId(testId, idx),
      questionNumber: String(idx + 1),
      eliteMode: eliteMode !== 'standard' ? eliteMode : base.eliteMode,
      secondarySubject:
        eliteMode === 'hybrid_crossover'
          ? base.secondarySubject || secondarySubject
          : undefined,
      topic: customTopic?.trim() ? `${customTopic.trim()} (${base.topic})` : base.topic,
      source: 'APNANIL_AI',
      year: undefined,
      paperSet: undefined,
      gateOverflowLink: undefined,
      createdAt: new Date().toISOString(),
    });
  }
  return out;
}

export function describeDifficulty(difficulty: TestDifficulty): string {
  switch (difficulty) {
    case 'Fundamentals':
      return 'Level 1 Fundamentals: clear conceptual checks and direct numericals.';
    case 'GATE Standard':
      return 'Level 2 GATE Standard: authentic IIT Madras GATE CSE exam difficulty.';
    case 'Hard / Tricky':
      return 'Level 3 Hard / Tricky: multi-concept synthesis and subtle edge cases.';
    case 'IIT Tough (AIR 1–10)':
      return 'Level 4 IIT Tough (AIR 1–10): Harvard/Oxford/IIT rank-decider problems.';
    default:
      return 'Mixed: balanced 1-mark and 2-mark GATE CSE distribution.';
  }
}

function buildSlotAngles(
  subject: string,
  selectedTopics: string[],
  customTopic: string,
  topicFallback: string,
  batchIndex: number,
  needed: number
): string[] {
  const subObj = GATE_CSE_2027_SUBJECTS.find((s) => s.name === subject);
  const allSubjectPool =
    subject === 'All Subjects (Full Mock)' || subject.includes('Mixed')
      ? GATE_CSE_2027_SUBJECTS.flatMap((s) =>
          s.topics.slice(0, 2).map((t) => `${s.name}: ${t}`)
        )
      : subObj?.topics || [topicFallback];

  const baseAngles =
    selectedTopics.length > 0
      ? selectedTopics
      : customTopic.trim()
        ? [
            `${customTopic.trim()} — Core Definition & Intuition`,
            `${customTopic.trim()} — Edge Case / Boundary Analysis`,
            `${customTopic.trim()} — Quantitative Calculation`,
            `${customTopic.trim()} — Multi-Concept Tradeoff`,
            `${customTopic.trim()} — Common Examiner Trap`,
          ]
        : allSubjectPool;

  const angles: string[] = [];
  for (let i = 0; i < needed; i++) {
    const idx = (batchIndex * 5 + i) % baseAngles.length;
    angles.push(
      `Q${i + 1} Angle: Focus on "${baseAngles[idx]}" with distinct scenario #${
        batchIndex * 5 + i + 1
      }`
    );
  }
  return angles;
}

export async function generateTestBatch(body: GenerateBatchBody): Promise<{
  status: number;
  payload: Record<string, unknown>;
}> {
  const {
    subject = 'Operating Systems',
    secondarySubject,
    crossoverTier,
    topic = 'All Topics',
    selectedTopics = [],
    customTopic = '',
    difficulty = 'GATE Standard',
    mix = ['MCQ', 'MSQ', 'NAT'],
    batchIndex = 0,
    batchSize = 5,
    testId = `t${Date.now()}`,
    startNumber = batchIndex * 5 + 1,
    avoidStems = [],
  } = body;

  const eliteMode = resolveEliteMode(body);
  const exactCount = Math.min(5, Math.max(1, Number(batchSize) || 1));
  const apiKey = (process.env.SUBQ_API_KEY || '').trim();
  const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
  const model = resolveSubqModel();

  const usedStems = [...(Array.isArray(avoidStems) ? avoidStems : [])];

  if (!apiKey) {
    const offlineUnique = buildStrictUniqueFallback(
      eliteMode,
      subject,
      secondarySubject,
      mix,
      exactCount,
      usedStems,
      testId,
      startNumber - 1,
      customTopic
    );
    if (offlineUnique.length === 0) {
      return {
        status: 503,
        payload: {
          error: 'SUBQ_API_KEY missing and unique offline pack exhausted.',
        },
      };
    }
    return { status: 200, payload: { questions: offlineUnique, fallback: true } };
  }

  const focusedTopics = [
    ...(selectedTopics || []),
    ...(customTopic?.trim() ? [`Custom Focus: ${customTopic.trim()}`] : []),
  ];
  const topicInstruction =
    focusedTopics.length > 0 ? focusedTopics.join('; ') : topic;

  const endpoint = normalizeEndpoint(baseUrl);
  const accepted: Question[] = [];

  for (let pass = 0; pass < 3 && accepted.length < exactCount; pass++) {
    const needed = exactCount - accepted.length;
    const slotAngles = buildSlotAngles(
      subject,
      selectedTopics,
      customTopic,
      topic,
      batchIndex + pass,
      needed
    );

    const { systemPrompt, userPrompt } = buildEliteGeneratePrompts({
      eliteMode,
      needed,
      batchIndex: batchIndex + pass,
      subject,
      secondarySubject,
      crossoverTier,
      topicInstruction,
      difficultyLabel: describeDifficulty(difficulty),
      mix,
      slotAngles,
      avoidStems: usedStems,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      // SubQ reasoning model requirement: omit temperature, top_p, frequency_penalty, presence_penalty
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          reasoning_effort: 'low',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      clearTimeout(timeout);

      if (response.status === 429 || response.status >= 500) {
        await new Promise((r) => setTimeout(r, 450 * Math.pow(2, pass)));
        continue;
      }
      if (!response.ok) {
        const errDetail = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}: ${errDetail.slice(0, 120)}`);
      }

      const json = await response.json();
      const rawContent = json?.choices?.[0]?.message?.content || '';
      const parsed = sanitizeAndParseQuestionArray<RawAiQuestion>(rawContent);

      for (const item of parsed) {
        if (accepted.length >= exactCount) break;
        const candidateStem = String(item.question || '').trim();
        if (!candidateStem || candidateStem.length < 15) continue;
        if (isDuplicateQuestionStem(candidateStem, usedStems, 0.65)) continue;

        usedStems.push(candidateStem);
        const zeroIdx = startNumber - 1 + accepted.length;
        accepted.push(
          normalizeAiQuestion(
            item,
            subject,
            customTopic?.trim() || selectedTopics?.[0] || topic,
            testId,
            zeroIdx,
            eliteMode,
            secondarySubject
          )
        );
      }
    } catch {
      clearTimeout(timeout);
      if (pass < 2) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, pass)));
      }
    }
  }

  if (accepted.length === 0) {
    return {
      status: 502,
      payload: {
        error:
          'SubQ could not generate unique non-duplicate questions right now. Please retry.',
      },
    };
  }

  return {
    status: 200,
    payload: {
      questions: accepted.slice(0, exactCount),
      requestedCount: exactCount,
      generatedCount: Math.min(accepted.length, exactCount),
      fallback: false,
    },
  };
}
