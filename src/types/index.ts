export type QuestionType = 'MCQ' | 'MSQ' | 'NAT';

export type QuestionSource = 'VERIFIED_PYQ' | 'APNANIL_AI';

export type MistakeCategory = 'Conceptual' | 'Calculation' | 'Guessing';

export type EliteModeKind =
  | 'standard'
  | 'hybrid_crossover'
  | 'counterexample'
  | 'nat_precision'
  | 'step_lock'
  | 'cure_traps';

export type MutationTwistLevel = 'iit_twist' | 'harvard_oxford_challenge';

export interface NatWrongTrap {
  wrongValue: number;
  tolerance: number;
  diagnosis: string;
}

export interface StepLockCheckpoint {
  stepNumber: number;
  prompt: string;
  expectedAnswer: string;
  options?: string[];
  acceptAlternatives?: string[];
  catchBugMessage: string;
  stateSummaryAfterStep: string;
}

export interface KeyVerificationResult {
  status: 'confirmed' | 'corrected';
  originalAnswer: string | string[];
  verifiedAnswer: string | string[];
  verifiedNatRange?: { min: number; max: number };
  confidence: 'High' | 'Medium' | 'Low';
  verifiedExplanation: string;
  keyApplied?: boolean;
  verifiedAt: string;
}

export type TestDifficulty =
  | 'Fundamentals'
  | 'GATE Standard'
  | 'Hard / Tricky'
  | 'IIT Tough (AIR 1–10)'
  | 'Mixed';

export interface Question {
  id: string;
  type: QuestionType;
  subject: string;
  topic: string;
  marks: 1 | 2;
  question: string;
  options?: string[];
  correctAnswer: string | string[];
  natRange?: { min: number; max: number };
  explanation: string;
  wrongOptionReasons: string | Record<string, string>;
  gateTrap: string;
  shortcutFormula: string;
  mermaidCode?: string;
  source: QuestionSource;
  year?: number;
  paperSet?: string;
  questionNumber?: string;
  gateOverflowLink?: string;
  bookmarked?: boolean;
  createdAt?: string;
  // Elite Modes Metadata
  eliteMode?: EliteModeKind;
  secondarySubject?: string;
  twistNote?: string;
  claimStatement?: string;
  normalInputsPass?: string;
  counterexampleTrace?: string;
  acceptedCounterexamples?: string[];
  msqImmunityRule?: string;
  commonWrongTraps?: NatWrongTrap[];
  codeOrScenario?: string;
  checkpoints?: StepLockCheckpoint[];
  deepVerified?: boolean;
  keyVerification?: KeyVerificationResult;
  sourceTrapId?: string;
}

export interface DistractorAnatomyItem {
  optionLabel: string;
  examinerTrap: string;
  whyItFailsHere: string;
  whenItWouldBeTrue: string;
}

export interface DistractorAnatomyResult {
  questionId: string;
  instantEliminationCue: string;
  distractors: DistractorAnatomyItem[];
  cachedAt: string;
}

export interface TrapRecord {
  id: string;
  subject: string;
  topic: string;
  trapSummary: string;
  sourceQuestionText: string;
  sourceKind: 'pyq' | 'test' | 'vault_note';
  sourceRefId?: string;
  status: 'active' | 'cured';
  passCount: number;
  passedDates: string[]; // IST YYYY-MM-DD
  lastTestedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrapTargetSpec {
  trapId: string;
  subject: string;
  topic: string;
  trapSummary: string;
  sourceQuestionText: string;
}

export interface TrapCureSummaryItem {
  trapId: string;
  subject: string;
  topic: string;
  outcome:
    | 'cured_now'
    | 'progress_day1'
    | 'still_same_day'
    | 'reset_failed'
    | 'already_cured';
  daysCompleted: number;
}

export interface MutatedPyqResult {
  cacheKey: string;
  pyqId: string;
  twistLevel: MutationTwistLevel;
  mutatedQuestion: string;
  questionType: QuestionType;
  options?: string[];
  correctAnswer: string | string[];
  natRange?: { min: number; max: number };
  whatChanged: string;
  whyAnswerFlipped: string;
  derivation: string;
  gateTrap: string;
  shortcut: string;
  subject: string;
  originalYear?: number;
  createdAt: string;
}

export interface PyqSolution {
  pyqId: string;
  finalAnswer: string;
  stepByStepSolution: string;
  wrongOptionReasons: string | Record<string, string>;
  gateTrapAlert: string;
  shortcutTrickAndFormula: string;
  shortRevisionNote: string;
  solvedAt: string;
}

export type MasteryStage =
  | 'Not Started'
  | 'Fundamentals'
  | 'Theory'
  | 'Examples'
  | 'PYQs'
  | 'Advanced'
  | 'Revision'
  | 'Mastered';

export const MASTERY_STAGES: MasteryStage[] = [
  'Not Started',
  'Fundamentals',
  'Theory',
  'Examples',
  'PYQs',
  'Advanced',
  'Revision',
  'Mastered',
];

export type TestMode =
  | 'Full Mock'
  | 'Subject-Wise'
  | 'Topic-Wise'
  | 'Full Mock 65Q'
  | 'Subject Test 25Q'
  | 'Topic Drill 15Q'
  | 'Verified PYQ Test'
  | 'Saved Bank Revision'
  | 'Wrong-Only Retake'
  | 'Hybrid Crossover'
  | 'Break It (Counterexample)'
  | 'NAT Precision Traps'
  | 'Step-Lock Dry-Run'
  | 'Cure My Traps';

export interface TestConfig {
  mode: TestMode;
  title: string;
  subject: string;
  topic: string;
  selectedTopics?: string[];
  customTopic?: string;
  difficulty?: TestDifficulty;
  eliteMode?: EliteModeKind;
  secondarySubject?: string;
  crossoverTier?: 'IIT 2-Mark Standard' | 'Oxford / Harvard Elite';
  trapTargets?: TrapTargetSpec[];
  questionCount: number;
  questionMix: QuestionType[];
  durationMinutes: number;
  untimed?: boolean;
  pyqYear?: number | 'ALL';
}

export interface TestAttempt {
  id: string;
  title: string;
  mode: TestMode;
  subject: string;
  topic?: string;
  status: 'in_progress' | 'completed';
  score: number;
  maxScore: number;
  accuracy: number;
  correctCount: number;
  attemptedCount: number;
  totalQuestions: number;
  timeTakenSec: number;
  dayNumber: number;
  questions: Question[];
  answers: Record<string, string | string[]>;
  questionTimes: Record<string, number>;
  markedForReview: string[];
  mistakeTags: Record<string, MistakeCategory>;
  currentIndex?: number;
  remainingSec?: number;
  evaluationStatus?: 'evaluating' | 'completed';
  evaluatedCount?: number;
  totalToEvaluate?: number;
  evaluatedQuestionIds?: string[];
  trapCureSummary?: TrapCureSummaryItem[];
  createdAt: string;
  updatedAt?: string;
}

export type SkillColorTone = 'ice' | 'lavender' | 'blush' | 'slate';

export interface AISkill {
  id: string;
  name: string;
  description: string;
  prompt: string;
  colorTone: SkillColorTone;
  isCustom?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  skillId: string;
  subject: string;
  messageCount: number;
  lastMessagePreview: string;
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

export type ScheduledTaskType = 'revision_notes' | 'generate_test' | 'reminder';
export type ScheduledTaskStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface ChatScheduledTaskSpec {
  title: string;
  taskType: ScheduledTaskType;
  subject: string;
  topic: string;
  scheduledFor: string;
  instructions: string;
  questionCount?: number;
}

export interface ScheduledTask extends ChatScheduledTaskSpec {
  id: string;
  status: ScheduledTaskStatus;
  resultContent?: string;
  resultTestId?: string;
  vaultItemId?: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
  notified: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinkingTrace?: string;
  thoughtDurationSec?: number;
  thoughtDepthLabel?: string;
  chatMode?: AiChatMode;
  imageDataUrl?: string;
  imageDataUrls?: string[];
  trapAlert?: string;
  formulaBlock?: string;
  shortcutLabel?: string;
  syllabusTag?: string;
  revisionNote?: string;
  mermaidCode?: string;
  skillName?: string;
  sourceLabel?: string;
  isAutoQuestion?: boolean;
  scheduledTaskId?: string;
  scheduledTaskSpec?: ChatScheduledTaskSpec;
  createdAt: string;
}

export interface AiReturnTarget {
  tab: AppTab;
  reviewTestId?: string;
  questionIndex?: number;
  pyqId?: string;
  resumeExam?: boolean;
}

export interface PendingAiQuestion {
  requestId: string;
  source: 'review' | 'test' | 'pyq';
  subject: string;
  topic?: string;
  year?: number;
  questionType: QuestionType;
  questionText: string;
  options?: string[];
  userAnswer?: string | string[];
  correctAnswer?: string | string[];
  returnTarget: AiReturnTarget;
}

export type NoteCategory = 'Note' | 'Trap' | 'Formula' | 'Recall';

export interface SavedNote {
  id: string;
  title: string;
  category: NoteCategory;
  subject: string;
  topic: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiMemorySessionSummary {
  chatId: string;
  date: string;
  topic: string;
  summary: string;
  unresolvedDoubt?: string;
  updatedAt: string;
}

export interface AiMemoryDocument {
  facts: string[];
  recentSessions: AiMemorySessionSummary[];
  lastStudyGoal?: string;
  updatedAt: string;
}

export type LanguageMode = 'English' | 'Hinglish';
export type ResponseMode = 'AIR 10 Professor' | 'Sprint Fast';
export type DiagramMode = 'Visual Diagrams ON' | 'Skip Diagrams';
export type ReasoningLevel = 'low' | 'high' | 'max';
export type ThinkPreset = 'turbo' | 'deep' | 'max';
export type SubqReasoningEffort = 'low' | 'medium' | 'high';
export type AiChatMode = 'air10' | 'shortcuts' | 'socratic' | 'debugger';

export type PracticeQuestionType = 'MIX' | 'MCQ' | 'MSQ' | 'NAT';
export type PracticeMarksFilter = 'MIX' | 1 | 2;

export interface ChatPracticeConfig {
  enabled: boolean;
  questionType: PracticeQuestionType;
  marks: PracticeMarksFilter;
}

export interface ChatQuizCardSpec {
  id?: string;
  type: QuestionType;
  marks: 1 | 2;
  subject: string;
  topic: string;
  question: string;
  options?: string[];
  solution: string;
  correctAnswer: string | string[];
  tolerance?: number;
  gateTrap?: string;
}

export interface SlotSpec {
  slotNumber: number;
  section: 'GA' | 'CS';
  subject: string;
  secondarySubject?: string;
  topic: string;
  marks: 1 | 2;
  type: QuestionType;
  eliteMode: EliteModeKind;
  angleHint: string;
  sourceTrapId?: string;
  trapSummary?: string;
  trapQuestionExcerpt?: string;
}

export interface MicroBatchSpec {
  batchId: string;
  batchIndex: number;
  workerTopicHint?: string;
  slots: SlotSpec[];
}

export interface UserProfile {
  displayName: string;
  email: string;
  avatarUrl?: string;
  userPhotoUrl?: string;
  sprintStartDate: string;
  sprintDay: number;
  streakCount: number;
  dailyGoalHours: number;
  targetRank: string;
  language: LanguageMode;
  weakSubjects: string[];
  responseMode: ResponseMode;
  diagramMode: DiagramMode;
  reasoningLevel?: ReasoningLevel;
  focusSubject: string;
  lastActiveDate: string;
  activityDates?: string[];
  solvedPyqIds?: string[];
}

export interface CompletedPyqRecord {
  pyqId: string;
  subject: string;
  year: number;
  questionType: QuestionType;
  isCorrect: boolean | null;
  userAnswer?: string | string[];
  completedAt: string;
  attempts: number;
}

export type InstinctDecision =
  | 'solve_now'
  | 'round_2'
  | 'hard_skip'
  | 'timed_out';

export interface InstinctEvaluation {
  questionId: string;
  recommendedCall: 'solve_now' | 'round_2' | 'hard_skip';
  estimatedSolveTimeSec: number;
  timeToMarksVerdict: string;
  thirtySecondShortcut: string;
  redFlagsToSpot: string;
  verifiedAnswer?: string | string[];
  solutionPreview?: string;
  cachedAt: string;
}

export interface InstinctDrillCard {
  id: string;
  title: string;
  subject: string;
  year?: number;
  marks: 1 | 2;
  questionType: QuestionType;
  questionContent: string;
  isHtml?: boolean;
  options?: string[];
  link?: string;
}

export interface InstinctDrillCardResult {
  questionId: string;
  subject: string;
  marks: 1 | 2;
  questionType: QuestionType;
  userCall: InstinctDecision;
  recommendedCall: 'solve_now' | 'round_2' | 'hard_skip';
  decisionTimeSec: number;
  estimatedSolveTimeSec: number;
  verdictLabel:
    | 'Spot-On Call'
    | 'Over-Committed Trap'
    | 'Too Cautious'
    | 'Timed Out';
  minutesSaved: number;
}

export interface InstinctSessionRecord {
  id: string;
  subject: string;
  source: 'gater_pyqs' | 'ai_iitm';
  totalCards: number;
  correctCalls: number;
  instinctAccuracyPct: number;
  trapAvoidancePct: number;
  estimatedMinutesSaved: number;
  overCommitCount: number;
  tooCautiousCount: number;
  timedOutCount: number;
  cards: InstinctDrillCardResult[];
  createdAt: string;
}

export type AppTab = 'home' | 'tests' | 'pyqs' | 'ai' | 'vault';

export type BackgroundJobType =
  | 'test_generation'
  | 'pyq_evaluation'
  | 'ai_chat';

export type BackgroundJobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface BackgroundJob {
  id: string;
  type: BackgroundJobType;
  title: string;
  status: BackgroundJobStatus;
  completedCount: number;
  totalCount: number;
  progressPercent: number;
  statusNotice?: string;
  resultId?: string;
  targetTab?: AppTab;
  payload?: Record<string, unknown>;
  error?: string;
  createdAt: string;
  updatedAt: string;
}
