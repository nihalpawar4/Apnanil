import { GATE_CSE_2027_SUBJECTS } from '@/data/gateSyllabus';
import {
  EliteModeKind,
  MicroBatchSpec,
  QuestionType,
  SlotSpec,
  TestConfig,
} from '@/types';

const OFFICIAL_CS_DISTRIBUTION: Array<{
  subject: string;
  oneMarkCount: number;
  twoMarkCount: number;
}> = [
  { subject: 'Engineering Mathematics', oneMarkCount: 3, twoMarkCount: 3 },
  { subject: 'Discrete Mathematics', oneMarkCount: 3, twoMarkCount: 3 },
  { subject: 'Digital Logic', oneMarkCount: 2, twoMarkCount: 2 },
  {
    subject: 'Computer Organization & Architecture',
    oneMarkCount: 2,
    twoMarkCount: 4,
  },
  { subject: 'Programming & Data Structures', oneMarkCount: 3, twoMarkCount: 3 },
  { subject: 'Algorithms', oneMarkCount: 2, twoMarkCount: 3 },
  { subject: 'Theory of Computation', oneMarkCount: 2, twoMarkCount: 3 },
  { subject: 'Compiler Design', oneMarkCount: 2, twoMarkCount: 1 },
  { subject: 'Operating Systems', oneMarkCount: 2, twoMarkCount: 3 },
  { subject: 'Databases', oneMarkCount: 2, twoMarkCount: 3 },
  { subject: 'Computer Networks', oneMarkCount: 2, twoMarkCount: 2 },
];

const COUNTEREXAMPLE_FAMILIES = [
  'Empty string / epsilon / zero-length sequence boundary',
  'Disconnected / single-vertex / isolated graph structure',
  'Negative weights behind heavy positive prefix / self-loops',
  'C pointer aliasing, NULL pointers, or zero-trip boundary',
  'Single-instance resource deadlock or FIFO Belady frame trap',
  'View vs Conflict non-serializable interleaved schedule / SQL NULL UNKNOWN',
  'Signed/unsigned integer overflow or quantifier negation order swap',
] as const;

const NAT_TRAP_FAMILIES = [
  'Binary 2^10 (1024) vs Decimal 10^3 (1000) memory/capacity conversion',
  'Mbps (decimal bits/s) vs MBps / MiB (bytes x8) throughput calculation',
  'log_2 vs natural log (ln) or ceil vs floor exact integer bound',
  '0-based vs 1-based indexing or inclusive vs exclusive loop/range fencepost',
  'Byte-addressable vs word-addressable offset & cache tag bit precision',
  'EMAT millisecond-to-nanosecond (10^6) & 2-decimal rounding exactness',
] as const;

const STEP_LOCK_FAMILIES = [
  'C pointer arithmetic, double pointers & static recursion execution',
  'POSIX fork() process tree count & stdout buffer flush tracing',
  '5-stage RISC pipeline stall cycles with/without operand forwarding',
  'TCP Reno cwnd & ssthresh Slow Start + Triple Dup-ACK RTT trace',
  'OS page replacement (LRU vs FIFO) & SRTF preemption timeline',
  'Dynamic Programming table fill / Bellman-Ford / DFS finish-time trace',
] as const;

const HYBRID_ANGLES = [
  'Hardware-OS interface (cache indexing/tag bits vs virtual page size)',
  'Instruction/Algorithm complexity coupled with memory hierarchy stride/TLB',
  'Automata/Grammar structural properties analyzed via graph/combinatorial invariants',
  'B+ tree / index layout coupled with disk block size & OS I/O latency',
  'Bit-level / IEEE-754 representation impacting C control flow & loop bounds',
] as const;

function getSubjectTopics(subjectName: string): string[] {
  const found = GATE_CSE_2027_SUBJECTS.find(
    (s) => s.name.toLowerCase() === subjectName.toLowerCase()
  );
  return found ? found.topics : ['Core GATE CSE Concepts'];
}

/**
 * Exact 65-Question Official GATE CSE 2027 Exam Blueprint:
 * - Slots 1..10: General Aptitude (5x1M + 5x2M = 15 Marks)
 * - Slots 11..65: 11 Core CS & Math Subjects (25x1M + 30x2M = 85 Marks; Total 100 Marks)
 */
export function buildOfficial65Blueprint(): SlotSpec[] {
  const slots: SlotSpec[] = [];
  const gaTopics = getSubjectTopics('General Aptitude');

  // Slots 1-10: General Aptitude (5 x 1M, 5 x 2M)
  for (let i = 0; i < 10; i++) {
    const marks: 1 | 2 = i < 5 ? 1 : 2;
    const type: QuestionType = i === 4 || i === 9 ? 'NAT' : 'MCQ';
    const topic = gaTopics[i % gaTopics.length];
    slots.push({
      slotNumber: slots.length + 1,
      section: 'GA',
      subject: 'General Aptitude',
      topic,
      marks,
      type,
      eliteMode: 'standard',
      angleHint: `GA ${marks}M (${type}): ${topic} — distinct reasoning pattern #${i + 1}`,
    });
  }

  // Slots 11-65: 55 Core CS + Engg Math slots distributed proportionally
  // Deterministic CS type pattern matching ~55% MCQ (30), ~20% MSQ (11), ~25% NAT (14)
  let csIdx = 0;
  for (const entry of OFFICIAL_CS_DISTRIBUTION) {
    const topics = getSubjectTopics(entry.subject);
    const totalSub = entry.oneMarkCount + entry.twoMarkCount;
    for (let k = 0; k < totalSub; k++) {
      const marks: 1 | 2 = k < entry.oneMarkCount ? 1 : 2;
      const mod = csIdx % 20;
      const type: QuestionType =
        mod === 2 || mod === 6 || mod === 11 || mod === 16 || mod === 19
          ? 'NAT'
          : mod === 3 || mod === 8 || mod === 13 || mod === 17
            ? 'MSQ'
            : 'MCQ';
      const topic = topics[(k + csIdx) % topics.length];
      slots.push({
        slotNumber: slots.length + 1,
        section: 'CS',
        subject: entry.subject,
        topic,
        marks,
        type,
        eliteMode: 'standard',
        angleHint: `Core ${marks}M (${type}): ${topic} — distinct scenario #${csIdx + 1}`,
      });
      csIdx++;
    }
  }

  return slots;
}

export function resolveBlueprintMode(config: TestConfig): EliteModeKind {
  if (config.eliteMode) return config.eliteMode;
  const m = String(config.mode || '').toLowerCase();
  if (m.includes('counterexample') || m.includes('break')) return 'counterexample';
  if (m.includes('hybrid') || m.includes('crossover')) return 'hybrid_crossover';
  if (m.includes('nat') || m.includes('precision')) return 'nat_precision';
  if (m.includes('step') || m.includes('dry')) return 'step_lock';
  if (m.includes('cure') || m.includes('trap')) return 'cure_traps';
  return 'standard';
}

/**
 * Deterministically plans ALL 1..N (up to 65) slots upfront so parallel wave workers
 * target strictly disjoint subtopics, marks, formats, and edge-case angles.
 */
export function buildTestBlueprint(config: TestConfig): SlotSpec[] {
  const count = Math.min(65, Math.max(1, Math.round(config.questionCount) || 1));
  const eliteMode = resolveBlueprintMode(config);
  const allowedMix: QuestionType[] =
    eliteMode === 'nat_precision'
      ? ['NAT']
      : eliteMode === 'counterexample'
        ? (config.questionMix || ['MCQ', 'MSQ']).filter((t) => t !== 'NAT')
        : config.questionMix?.length
          ? config.questionMix
          : ['MCQ', 'MSQ', 'NAT'];

  const safeMix: QuestionType[] =
    allowedMix.length > 0 ? allowedMix : ['MCQ'];

  const isOfficialFullMock =
    eliteMode === 'standard' &&
    count === 65 &&
    (config.mode === 'Full Mock' ||
      config.mode === 'Full Mock 65Q' ||
      config.subject === 'All Subjects (Full Mock)');

  if (isOfficialFullMock) {
    return buildOfficial65Blueprint();
  }

  const allSubjects = GATE_CSE_2027_SUBJECTS;
  const isMixedSubjects =
    config.subject === 'All Subjects (Full Mock)' ||
    config.subject.includes('Mixed');

  const slots: SlotSpec[] = [];
  for (let i = 0; i < count; i++) {
    const slotNum = i + 1;
    const type = safeMix[i % safeMix.length];
    const marks: 1 | 2 =
      eliteMode !== 'standard' ? 2 : i % 3 === 0 && count > 3 ? 1 : 2;

    if (eliteMode === 'hybrid_crossover') {
      const subA = isMixedSubjects ? 'Operating Systems' : config.subject;
      const subB = config.secondarySubject || 'Computer Organization & Architecture';
      const topicsA = getSubjectTopics(subA);
      const topicsB = getSubjectTopics(subB);
      const angle = HYBRID_ANGLES[i % HYBRID_ANGLES.length];
      slots.push({
        slotNumber: slotNum,
        section: 'CS',
        subject: subA,
        secondarySubject: subB,
        topic: `${topicsA[i % topicsA.length]} × ${topicsB[i % topicsB.length]}`,
        marks: 2,
        type,
        eliteMode: 'hybrid_crossover',
        angleHint: `${angle} — Slot #${slotNum}`,
      });
      continue;
    }

    if (eliteMode === 'counterexample') {
      const subObj = isMixedSubjects
        ? allSubjects[(i + 2) % allSubjects.length]
        : allSubjects.find((s) => s.name === config.subject) || allSubjects[5];
      const family = COUNTEREXAMPLE_FAMILIES[i % COUNTEREXAMPLE_FAMILIES.length];
      slots.push({
        slotNumber: slotNum,
        section: subObj.id === 'general-aptitude' ? 'GA' : 'CS',
        subject: subObj.name,
        topic: subObj.topics[i % subObj.topics.length],
        marks: 2,
        type,
        eliteMode: 'counterexample',
        angleHint: `Refutation family: ${family} — Slot #${slotNum}`,
      });
      continue;
    }

    if (eliteMode === 'nat_precision') {
      const natSubjects = [
        'Computer Networks',
        'Operating Systems',
        'Computer Organization & Architecture',
        'Databases',
        'Digital Logic',
        'Algorithms',
      ];
      const targetSub = isMixedSubjects
        ? natSubjects[i % natSubjects.length]
        : config.subject;
      const topics = getSubjectTopics(targetSub);
      const trapFamily = NAT_TRAP_FAMILIES[i % NAT_TRAP_FAMILIES.length];
      slots.push({
        slotNumber: slotNum,
        section: targetSub === 'General Aptitude' ? 'GA' : 'CS',
        subject: targetSub,
        topic: topics[i % topics.length],
        marks: 2,
        type: 'NAT',
        eliteMode: 'nat_precision',
        angleHint: `NAT Trap family: ${trapFamily} — Slot #${slotNum}`,
      });
      continue;
    }

    if (eliteMode === 'cure_traps') {
      const targets = Array.isArray(config.trapTargets) ? config.trapTargets : [];
      const fallbackSub = allSubjects[(i + 3) % allSubjects.length];
      const target = targets.length > 0 ? targets[i % targets.length] : null;
      const targetSub = target?.subject || fallbackSub.name;
      const targetTopic =
        target?.topic || fallbackSub.topics[i % fallbackSub.topics.length];
      const trapHint = target?.trapSummary || `Core trap scenario in ${targetTopic}`;
      slots.push({
        slotNumber: slotNum,
        section: targetSub === 'General Aptitude' ? 'GA' : 'CS',
        subject: targetSub,
        topic: targetTopic,
        marks: 2,
        type,
        eliteMode: 'cure_traps',
        sourceTrapId: target?.trapId,
        trapSummary: trapHint,
        trapQuestionExcerpt: target?.sourceQuestionText?.slice(0, 260),
        angleHint: `Fresh mutated variant #${slotNum} targeting trap "${trapHint.slice(0, 85)}" — NEW numbers/variables, NEVER copy verbatim`,
      });
      continue;
    }

    if (eliteMode === 'step_lock') {
      const traceSubjects = [
        'Programming & Data Structures',
        'Operating Systems',
        'Computer Organization & Architecture',
        'Computer Networks',
        'Algorithms',
      ];
      const targetSub = isMixedSubjects
        ? traceSubjects[i % traceSubjects.length]
        : config.subject;
      const topics = getSubjectTopics(targetSub);
      const traceFamily = STEP_LOCK_FAMILIES[i % STEP_LOCK_FAMILIES.length];
      slots.push({
        slotNumber: slotNum,
        section: 'CS',
        subject: targetSub,
        topic: topics[i % topics.length],
        marks: 2,
        type: type === 'MSQ' ? 'MCQ' : type,
        eliteMode: 'step_lock',
        angleHint: `Trace checkpoint family: ${traceFamily} — Slot #${slotNum}`,
      });
      continue;
    }

    // Standard / Full Mock (<65) / Subject-Wise / Topic-Wise
    const targetSubObj = isMixedSubjects
      ? allSubjects[i % allSubjects.length]
      : allSubjects.find((s) => s.name === config.subject);

    const resolvedSubject = targetSubObj?.name || config.subject;
    const selectedPool = config.selectedTopics?.length
      ? config.selectedTopics
      : targetSubObj?.topics || [config.topic || 'GATE CSE Core'];

    const resolvedTopic = config.customTopic?.trim()
      ? `${config.customTopic.trim()} (${selectedPool[i % selectedPool.length].split(':')[0]})`
      : selectedPool[i % selectedPool.length];

    slots.push({
      slotNumber: slotNum,
      section: resolvedSubject === 'General Aptitude' ? 'GA' : 'CS',
      subject: resolvedSubject,
      topic: resolvedTopic,
      marks,
      type,
      eliteMode: 'standard',
      angleHint: `Distinct ${marks}M ${type} scenario on "${resolvedTopic}" (#${slotNum})`,
    });
  }

  return slots;
}

/**
 * Q1-First Fast-Unlock Chunking:
 * - Always launches Slot 1 as a solo 1-question fast worker so Q1 finishes in ~5-10s,
 *   immediately moving progress off 0% and unlocking Start Now.
 * - Splits remaining slots into 2-question workers:
 *   - 5Q  -> [1, 2, 2]
 *   - 10Q -> [1, 2, 2, 2, 2, 1]
 *   - 65Q -> [1, 2, 2, ..., 2] (33 chunks)
 */
export function groupBlueprintIntoMicroBatches(
  slots: SlotSpec[],
  _eliteMode?: EliteModeKind
): MicroBatchSpec[] {
  if (slots.length === 0) return [];

  const chunks: SlotSpec[][] = [[slots[0]]];
  for (let i = 1; i < slots.length; i += 2) {
    chunks.push(slots.slice(i, i + 2));
  }

  return chunks.map((chunk, idx) => {
    const workerTopicHint = chunk
      .map(
        (s) =>
          `Slot#${s.slotNumber} (${s.subject}: ${s.topic} — ${s.angleHint.slice(0, 60)})`
      )
      .join(' | ');
    return {
      batchId: `wb-${idx + 1}-${chunk[0].slotNumber}`,
      batchIndex: idx,
      workerTopicHint,
      slots: chunk,
    };
  });
}
