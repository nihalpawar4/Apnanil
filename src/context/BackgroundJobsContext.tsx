'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { User } from 'firebase/auth';
import {
  AISkill,
  AiChatMode,
  AppTab,
  BackgroundJob,
  ChatMessage,
  ChatThread,
  MasteryStage,
  MistakeCategory,
  MutatedPyqResult,
  MutationTwistLevel,
  PendingAiQuestion,
  PyqSolution,
  Question,
  SavedNote,
  ScheduledTask,
  SlotSpec,
  SubqReasoningEffort,
  TestAttempt,
  TestConfig,
  ThinkPreset,
  UserProfile,
} from '@/types';
import { subscribeAuthState, signOutUser } from '@/lib/firebase';
import { fetchWithFirebaseAuth } from '@/lib/authHeaders';
import { resetCloudSyncStatus } from '@/lib/dbClient';
import {
  FirestoreSyncIssue,
  buildDefaultSyllabusMap,
  clearFirestoreIssue,
  clearQuestionBankByFilter,
  createZeroProfile,
  deleteCustomSkill,
  deleteJob,
  deleteNote,
  deleteQuestionFromBank,
  deleteTestRecord,
  loadChatMessages,
  loadChatThreads,
  loadJobs,
  loadNotes,
  loadProfile,
  loadPyqMutations,
  loadPyqSolutions,
  loadQuestionBank,
  loadSkills,
  loadSyllabusMastery,
  loadTests,
  loadTraps,
  NOTES_UPDATED_EVENT,
  persistChatTurn,
  recordUserActivity,
  removeDuplicateQuestionsFromBank,
  resetAllUserProgress,
  saveCustomSkill,
  saveJob,
  saveNote,
  saveProfile,
  savePyqMutation,
  savePyqSolution,
  saveQuestionsToBank,
  saveScheduledTask,
  saveTestRecord,
  saveTrapsBatch,
  subscribeFirestoreIssues,
  subscribeTests,
  toggleBookmarkQuestionInBank,
  updateSubtopicStage,
} from '@/lib/storageService';
import { sendAppNotification } from '@/lib/notifications';
import { invalidateServerMemoryCacheClient } from '@/lib/aiMemoryClient';
import {
  buildTrapFromNote,
  evaluateTrapsFromAttempt,
} from '@/lib/trapTracker';
import {
  ParsedStructuredAi,
  parseStructuredAiOutput,
  stripUnwantedBracketMarkers,
} from '@/lib/aiTags';
import { GateRPyqItem } from '@/lib/pyqLoader';
import { sharedBatchPool } from '@/lib/globalBatchPool';
import { runWaveTestGeneration } from '@/lib/testRunner';
import { evaluateTestAttempt, isKeyPendingQuestion } from '@/lib/scoring';
import { DEFAULT_SKILLS } from '@/data/defaultSkills';

export interface StreamingThreadState {
  sending: boolean;
  streamingContent: string;
  streamingThinking?: string;
  errorMsg: string | null;
}

export interface ReadyJobToast {
  jobId: string;
  type: BackgroundJob['type'];
  title: string;
  resultId?: string;
  targetTab: AppTab;
}

interface BackgroundJobsContextValue {
  firebaseUser: User | null;
  authLoading: boolean;
  dataLoading: boolean;
  uid?: string;

  profile: UserProfile;
  syllabusMap: Record<string, Record<string, MasteryStage>>;
  tests: TestAttempt[];
  questionBank: Question[];
  notes: SavedNote[];
  skills: AISkill[];
  pyqSolutions: Record<string, PyqSolution>;
  pyqMutations: Record<string, MutatedPyqResult>;
  threads: ChatThread[];
  activeThreadId: string;
  chatMessages: ChatMessage[];
  firestoreIssue: FirestoreSyncIssue | null;

  jobs: BackgroundJob[];
  evaluatingTestIds: Set<string>;
  streamingByThread: Record<string, StreamingThreadState>;
  readyToast: ReadyJobToast | null;
  dismissReadyToast: () => void;

  // Exam state preserved globally
  examConfig: TestConfig | null;
  examTestId: string | null;
  examQuestions: Question[];
  setExamConfig: React.Dispatch<React.SetStateAction<TestConfig | null>>;
  setExamTestId: React.Dispatch<React.SetStateAction<string | null>>;
  setExamQuestions: React.Dispatch<React.SetStateAction<Question[]>>;

  // Actions
  handleSignOut: () => Promise<void>;
  updateUserProfile: (next: UserProfile) => Promise<void>;
  markActivity: (solvedPyqId?: string) => Promise<void>;
  updateStage: (
    subjectId: string,
    subjectName: string,
    topic: string,
    stage: MasteryStage
  ) => Promise<void>;
  saveAndUpdateNote: (note: SavedNote) => Promise<void>;
  removeNote: (noteId: string) => Promise<void>;
  addSkill: (skill: AISkill) => Promise<void>;
  removeSkill: (skillId: string) => Promise<void>;
  bookmarkQuestion: (q: Question) => Promise<void>;
  toggleBookmarkQuestion: (q: Question) => Promise<boolean>;
  deleteBankQuestion: (qId: string) => Promise<void>;
  dedupeQuestionBank: () => Promise<number>;
  clearQuestionBank: (
    filter: 'ALL' | 'VERIFIED_PYQ' | 'APNANIL_AI'
  ) => Promise<number>;
  selectThread: (threadId: string) => Promise<void>;
  createNewThread: () => string;
  solveSinglePyq: (params: {
    id: string;
    title: string;
    subject: string;
    year?: number;
    type: string;
    marks: number;
    question: string;
    options?: string[];
    link?: string;
    forceRegenerate?: boolean;
    timeoutMs?: number;
  }) => Promise<PyqSolution | null>;
  solvePyqFromTab: (
    pyq: GateRPyqItem,
    forceRegenerate?: boolean
  ) => Promise<PyqSolution | null>;
  mutatePyq: (
    pyq: GateRPyqItem,
    twistLevel: MutationTwistLevel,
    forceRegenerate?: boolean,
    options?: { signal?: AbortSignal }
  ) => Promise<MutatedPyqResult | null>;

  // Persistent Background Jobs
  startTestGenerationJob: (
    config: TestConfig,
    options?: {
      openArena?: boolean;
      resumeAttempt?: TestAttempt;
      existingJobId?: string;
      resumeSlots?: SlotSpec[];
    }
  ) => Promise<string>;
  startPreloadedTest: (config: TestConfig, qs: Question[]) => Promise<string>;
  openGeneratedTestNow: (testId: string) => void;
  cancelJob: (jobId: string) => Promise<void>;
  dismissJob: (jobId: string) => Promise<void>;
  clearFailedJobs: () => Promise<void>;
  retryTestJob: (job: BackgroundJob) => Promise<void>;
  resumeInProgressAttempt: (attempt: TestAttempt) => void;
  discardTestAttempt: (testId: string) => Promise<void>;
  saveInProgressExam: (params: {
    answers: Record<string, string | string[]>;
    questionTimes: Record<string, number>;
    markedForReview: string[];
    currentIndex: number;
    remainingSec: number;
    timeTakenSec: number;
    silent?: boolean;
  }) => Promise<void>;
  submitExamAttempt: (params: {
    answers: Record<string, string | string[]>;
    questionTimes: Record<string, number>;
    markedForReview: string[];
    timeTakenSec: number;
  }) => Promise<{ evaluated: TestAttempt; hasPending: boolean } | null>;
  startPyqEvaluationJob: (
    attempt: TestAttempt,
    initialCache?: Record<string, PyqSolution>,
    existingJobId?: string
  ) => Promise<void>;
  tagTestMistake: (
    testId: string,
    qId: string,
    category: MistakeCategory
  ) => Promise<void>;
  updateTestAttempt: (updatedAttempt: TestAttempt) => Promise<void>;
  sendAiChatMessage: (params: {
    userText: string;
    images?: string[];
    activeSkill: AISkill | null;
    threadId?: string;
    baseMessages?: ChatMessage[];
    sourceLabel?: string;
    subjectOverride?: string;
    isAutoQuestion?: boolean;
    activateThread?: boolean;
    reasoningEffort?: SubqReasoningEffort;
    thinkPreset?: ThinkPreset;
    chatMode?: AiChatMode;
    skipUserMessage?: boolean;
    replaceAssistantId?: string;
  }) => Promise<void>;
  stopAiChatStream: (threadId?: string) => void;
  resetAllProgress: () => Promise<void>;
  clearPendingQuestionRef?: PendingAiQuestion | null;
}

const BackgroundJobsContext = createContext<BackgroundJobsContextValue | null>(
  null
);

export const BackgroundJobsProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);

  const [profile, setProfile] = useState<UserProfile>(() => createZeroProfile());
  const [syllabusMap, setSyllabusMap] = useState<
    Record<string, Record<string, MasteryStage>>
  >(() => buildDefaultSyllabusMap());
  const [tests, setTests] = useState<TestAttempt[]>([]);
  const [questionBank, setQuestionBank] = useState<Question[]>([]);
  const [notes, setNotes] = useState<SavedNote[]>([]);
  const [skills, setSkills] = useState<AISkill[]>(DEFAULT_SKILLS);
  const [pyqSolutions, setPyqSolutions] = useState<Record<string, PyqSolution>>(
    {}
  );
  const [pyqMutations, setPyqMutations] = useState<
    Record<string, MutatedPyqResult>
  >({});
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => `chat-${Date.now()}`
  );
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [firestoreIssue, setFirestoreIssue] =
    useState<FirestoreSyncIssue | null>(null);

  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [evaluatingTestIds, setEvaluatingTestIds] = useState<Set<string>>(
    () => new Set()
  );
  const [streamingByThread, setStreamingByThread] = useState<
    Record<string, StreamingThreadState>
  >({});
  const [readyToast, setReadyToast] = useState<ReadyJobToast | null>(null);

  // Active exam state preserved at root level across tab/AI switches
  const [examConfig, setExamConfig] = useState<TestConfig | null>(null);
  const [examTestId, setExamTestId] = useState<string | null>(null);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);

  const uid = firebaseUser?.uid;
  const uidRef = useRef<string | undefined>(uid);
  const profileRef = useRef<UserProfile>(profile);
  const testsRef = useRef<TestAttempt[]>(tests);
  const questionBankRef = useRef<Question[]>(questionBank);
  const pyqSolutionsRef = useRef<Record<string, PyqSolution>>(pyqSolutions);
  const pyqMutationsRef = useRef<Record<string, MutatedPyqResult>>(pyqMutations);
  const activeThreadIdRef = useRef<string>(activeThreadId);
  const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);
  const threadsRef = useRef<ChatThread[]>(threads);
  const activeEvalIdsRef = useRef<Set<string>>(new Set());
  const activeGenIdsRef = useRef<Set<string>>(new Set());
  const jobAbortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const chatAbortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const jobsRef = useRef<BackgroundJob[]>(jobs);
  const examConfigRef = useRef<TestConfig | null>(examConfig);
  const examTestIdRef = useRef<string | null>(examTestId);
  const examQuestionsRef = useRef<Question[]>(examQuestions);

  uidRef.current = uid;
  profileRef.current = profile;
  testsRef.current = tests;
  jobsRef.current = jobs;
  questionBankRef.current = questionBank;
  pyqSolutionsRef.current = pyqSolutions;
  pyqMutationsRef.current = pyqMutations;
  activeThreadIdRef.current = activeThreadId;
  chatMessagesRef.current = chatMessages;
  threadsRef.current = threads;
  examConfigRef.current = examConfig;
  examTestIdRef.current = examTestId;
  examQuestionsRef.current = examQuestions;

  useEffect(() => {
    const unsubIssues = subscribeFirestoreIssues((issue) =>
      setFirestoreIssue(issue)
    );
    const unsubAuth = subscribeAuthState((u) => {
      setFirebaseUser(u);
      setAuthLoading(false);
    });
    return () => {
      unsubIssues();
      unsubAuth();
    };
  }, []);

  const showCompletionToast = useCallback((toast: ReadyJobToast) => {
    setReadyToast(toast);
    window.setTimeout(() => {
      setReadyToast((prev) => (prev?.jobId === toast.jobId ? null : prev));
    }, 9000);
  }, []);

  const upsertJob = useCallback(async (job: BackgroundJob) => {
    setJobs((prev) =>
      [job, ...prev.filter((j) => j.id !== job.id)].slice(0, 20)
    );
    const saved = await saveJob(job, uidRef.current);
    setJobs(saved);
  }, []);

  const cancelJob = useCallback(async (jobId: string) => {
    const controller = jobAbortControllersRef.current.get(jobId);
    if (controller) {
      controller.abort();
      jobAbortControllersRef.current.delete(jobId);
    }
    const targetJob = jobsRef.current.find((j) => j.id === jobId);
    const targetTestId = String(
      targetJob?.payload?.testId || targetJob?.resultId || ''
    );
    if (targetTestId) {
      sharedBatchPool.unregisterJob(targetTestId);
      activeGenIdsRef.current.delete(targetTestId);
    }
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
    await deleteJob(jobId, uidRef.current);
  }, []);

  const dismissJob = useCallback(async (jobId: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
    await deleteJob(jobId, uidRef.current);
  }, []);

  const clearFailedJobs = useCallback(async () => {
    const failedIds = jobsRef.current
      .filter((j) => j.status === 'failed')
      .map((j) => j.id);
    if (failedIds.length === 0) return;
    setJobs((prev) => prev.filter((j) => j.status !== 'failed'));
    await Promise.all(
      failedIds.map((id) => deleteJob(id, uidRef.current))
    );
  }, []);

  const updateUserProfile = useCallback(async (next: UserProfile) => {
    profileRef.current = next;
    setProfile(next);
    await saveProfile(next, uidRef.current);
  }, []);

  const markActivity = useCallback(async (solvedPyqId?: string) => {
    const next = await recordUserActivity(
      profileRef.current,
      uidRef.current,
      solvedPyqId
    );
    profileRef.current = next;
    setProfile(next);
  }, []);

  const solveSinglePyq = useCallback(
    async (params: {
      id: string;
      title: string;
      subject: string;
      year?: number;
      type: string;
      marks: number;
      question: string;
      options?: string[];
      link?: string;
      forceRegenerate?: boolean;
      timeoutMs?: number;
    }): Promise<PyqSolution | null> => {
      const existing = pyqSolutionsRef.current[params.id];
      if (existing && !params.forceRegenerate) return existing;

      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(
        () => controller.abort(),
        params.timeoutMs ?? 25000
      );

      try {
        const res = await fetchWithFirebaseAuth('/api/ai/solve-pyq', {
          method: 'POST',
          body: JSON.stringify({
            pyqId: params.id,
            title: params.title,
            subject: params.subject,
            year: params.year,
            type: params.type,
            marks: params.marks,
            question: params.question,
            options: params.options,
            link: params.link,
          }),
          signal: controller.signal,
        });

        const data = (await res.json()) as {
          solution?: PyqSolution;
          error?: string;
        };
        if (!res.ok || !data.solution) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }

        const updated = await savePyqSolution(data.solution, uidRef.current);
        pyqSolutionsRef.current = updated;
        setPyqSolutions(updated);
        return data.solution;
      } finally {
        window.clearTimeout(timeoutHandle);
      }
    },
    []
  );

  const solvePyqFromTab = useCallback(
    async (
      pyq: GateRPyqItem,
      forceRegenerate = false
    ): Promise<PyqSolution | null> => {
      const sol = await solveSinglePyq({
        id: pyq.id,
        title: pyq.title,
        subject: pyq.subject,
        year: pyq.year,
        type: pyq.type,
        marks: pyq.marks,
        question: pyq.stemHtml,
        options: pyq.optionsHtml,
        link: pyq.link,
        forceRegenerate,
      });
      if (sol) {
        await markActivity(pyq.id);
      }
      return sol;
    },
    [solveSinglePyq, markActivity]
  );

  const mutatePyq = useCallback(
    async (
      pyq: GateRPyqItem,
      twistLevel: MutationTwistLevel,
      forceRegenerate = false,
      options?: { signal?: AbortSignal }
    ): Promise<MutatedPyqResult | null> => {
      const cacheKey = `${pyq.id}_${twistLevel}`;
      const cached = pyqMutationsRef.current[cacheKey];
      if (cached && !forceRegenerate) return cached;

      const controller = new AbortController();
      let timedOut = false;
      const timeoutHandle = window.setTimeout(() => {
        timedOut = true;
        controller.abort(new Error('Mutation timed out — tap Mutate Again'));
      }, 65000);

      const onExternalAbort = () => {
        controller.abort(new Error('Superseded by new mutation request'));
      };
      options?.signal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const res = await fetchWithFirebaseAuth('/api/ai/mutate-pyq', {
          method: 'POST',
          body: JSON.stringify({
            pyqId: pyq.id,
            questionText: pyq.stemHtml,
            options: pyq.optionsHtml,
            subject: pyq.subject,
            year: pyq.year,
            twistLevel,
          }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as {
          mutation?: MutatedPyqResult;
          error?: string;
        };
        if (!res.ok || !data.mutation) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        const updated = await savePyqMutation(data.mutation, uidRef.current);
        pyqMutationsRef.current = updated;
        setPyqMutations(updated);
        await markActivity(pyq.id);
        return data.mutation;
      } catch (err) {
        if (options?.signal?.aborted) {
          throw new DOMException('Superseded by new mutation request', 'AbortError');
        }
        if (timedOut) {
          throw new Error('Mutation timed out — tap Mutate Again');
        }
        if (
          err instanceof Error &&
          (err.name === 'AbortError' || /signal is aborted/i.test(err.message))
        ) {
          throw new DOMException('Mutation request interrupted cleanly', 'AbortError');
        }
        throw err;
      } finally {
        window.clearTimeout(timeoutHandle);
        options?.signal?.removeEventListener('abort', onExternalAbort);
      }
    },
    [markActivity]
  );

  const applyPyqSolutionToQuestion = (
    q: Question,
    sol: PyqSolution
  ): Question => {
    const normalizedAns =
      q.type === 'MSQ'
        ? sol.finalAnswer
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean)
        : sol.finalAnswer.trim();

    return {
      ...q,
      correctAnswer: normalizedAns || q.correctAnswer,
      explanation: sol.stepByStepSolution,
      wrongOptionReasons: sol.wrongOptionReasons,
      gateTrap: sol.gateTrapAlert,
      shortcutFormula: sol.shortcutTrickAndFormula,
    };
  };

  /* ---------------------------------------------------------------------- */
  /* Persistent Background Job 1: PYQ Evaluation                            */
  /* ---------------------------------------------------------------------- */
  const startPyqEvaluationJob = useCallback(
    async (
      attempt: TestAttempt,
      initialCache?: Record<string, PyqSolution>,
      existingJobId?: string
    ) => {
      if (activeEvalIdsRef.current.has(attempt.id)) return;
      activeEvalIdsRef.current.add(attempt.id);
      setEvaluatingTestIds(new Set(activeEvalIdsRef.current));

      const jobId = existingJobId || `job-eval-${attempt.id}`;
      const cacheLookup = initialCache || pyqSolutionsRef.current;
      const workingQuestions = [...attempt.questions];
      const evaluatedSet = new Set<string>(attempt.evaluatedQuestionIds || []);

      workingQuestions.forEach((q, idx) => {
        if (!isKeyPendingQuestion(q)) {
          evaluatedSet.add(q.id);
          return;
        }
        const cached = cacheLookup[q.id] || pyqSolutionsRef.current[q.id];
        if (cached) {
          workingQuestions[idx] = applyPyqSolutionToQuestion(q, cached);
          evaluatedSet.add(q.id);
        }
      });

      const queue = workingQuestions
        .map((q, idx) => ({ q, idx }))
        .filter(({ q }) => !evaluatedSet.has(q.id));

      const totalCount = workingQuestions.length;
      const createdAt = new Date().toISOString();

      await upsertJob({
        id: jobId,
        type: 'pyq_evaluation',
        title: `Checking PYQ Result`,
        status: 'running',
        completedCount: evaluatedSet.size,
        totalCount,
        progressPercent:
          totalCount > 0 ? Math.round((evaluatedSet.size / totalCount) * 100) : 0,
        resultId: attempt.id,
        targetTab: 'tests',
        createdAt,
        updatedAt: createdAt,
      });

      let persistChain = Promise.resolve();
      const enqueuePersist = (allDone: boolean) => {
        persistChain = persistChain.then(async () => {
          const pct =
            totalCount > 0
              ? Math.min(100, Math.round((evaluatedSet.size / totalCount) * 100))
              : 100;
          const evaluated = evaluateTestAttempt({
            id: attempt.id,
            title: attempt.title,
            mode: attempt.mode,
            subject: attempt.subject,
            topic: attempt.topic,
            dayNumber: attempt.dayNumber,
            timeTakenSec: attempt.timeTakenSec,
            questions: [...workingQuestions],
            answers: attempt.answers,
            questionTimes: attempt.questionTimes,
            markedForReview: attempt.markedForReview,
            mistakeTags: attempt.mistakeTags,
            evaluationStatus: allDone ? 'completed' : 'evaluating',
            evaluatedCount: evaluatedSet.size,
            totalToEvaluate: totalCount,
            evaluatedQuestionIds: Array.from(evaluatedSet),
            createdAt: attempt.createdAt,
          });
          const nextTests = await saveTestRecord(evaluated, uidRef.current);
          setTests(nextTests);

          await upsertJob({
            id: jobId,
            type: 'pyq_evaluation',
            title: `Checking PYQ Result`,
            status: allDone ? 'completed' : 'running',
            completedCount: evaluatedSet.size,
            totalCount,
            progressPercent: allDone ? 100 : pct,
            resultId: attempt.id,
            targetTab: 'tests',
            createdAt,
            updatedAt: new Date().toISOString(),
          });
        });
        return persistChain;
      };

      const solveOneWithRetry = async (
        q: Question
      ): Promise<PyqSolution | null> => {
        for (let pass = 0; pass < 2; pass++) {
          try {
            const sol = await solveSinglePyq({
              id: q.id,
              title: `GATE ${q.year || ''} ${q.questionNumber || ''}`.trim(),
              subject: q.subject,
              year: q.year,
              type: q.type,
              marks: q.marks,
              question: q.question,
              options: q.options,
              link: q.gateOverflowLink,
              timeoutMs: 25000,
            });
            if (sol) return sol;
          } catch {
            // retry once
          }
        }
        return null;
      };

      try {
        if (queue.length > 0) {
          const worker = async () => {
            while (queue.length > 0) {
              const item = queue.shift();
              if (!item) break;
              const sol = await solveOneWithRetry(item.q);
              if (sol) {
                workingQuestions[item.idx] = applyPyqSolutionToQuestion(
                  item.q,
                  sol
                );
              } else {
                workingQuestions[item.idx] = {
                  ...item.q,
                  correctAnswer: 'Verify on GateOverflow',
                  explanation:
                    item.q.explanation ||
                    'Background check timed out — tap **GateOverflow Discussion ↗** below to verify.',
                };
              }
              evaluatedSet.add(item.q.id);
              await enqueuePersist(false);
            }
          };

          await Promise.all(
            Array.from({ length: Math.min(3, queue.length) }, worker)
          );
        }

        await enqueuePersist(true);
        try {
          const existingTraps = await loadTraps(uidRef.current);
          const finalAttempt = testsRef.current.find((t) => t.id === attempt.id);
          if (finalAttempt) {
            const { updatedTrapsToSave } = evaluateTrapsFromAttempt({
              attempt: finalAttempt,
              existingTraps,
            });
            if (updatedTrapsToSave.length > 0) {
              await saveTrapsBatch(updatedTrapsToSave, uidRef.current);
            }
          }
        } catch {
          // trap sync must never block PYQ evaluation completion
        }
        showCompletionToast({
          jobId,
          type: 'pyq_evaluation',
          title: `${attempt.title} Ready!`,
          resultId: attempt.id,
          targetTab: 'tests',
        });
      } finally {
        activeEvalIdsRef.current.delete(attempt.id);
        setEvaluatingTestIds(new Set(activeEvalIdsRef.current));
      }
    },
    [showCompletionToast, solveSinglePyq, upsertJob]
  );

  /* ---------------------------------------------------------------------- */
  /* Persistent Background Job 2: Test Generation (Survives Tab & Reload)   */
  /* ---------------------------------------------------------------------- */
  const startTestGenerationJob = useCallback(
    async (
      config: TestConfig,
      options?: {
        openArena?: boolean;
        resumeAttempt?: TestAttempt;
        existingJobId?: string;
        resumeSlots?: SlotSpec[];
      }
    ): Promise<string> => {
      const testId = options?.resumeAttempt?.id || `test-${Date.now()}`;
      if (activeGenIdsRef.current.has(testId)) return testId;
      activeGenIdsRef.current.add(testId);

      const jobId = options?.existingJobId || `job-gen-${testId}`;
      const existingQuestions = options?.resumeAttempt?.questions || [];
      const totalCount = config.questionCount;
      const createdAt = options?.resumeAttempt?.createdAt || new Date().toISOString();

      const abortController = new AbortController();
      jobAbortControllersRef.current.set(jobId, abortController);
      let recordedFailureMsg: string | null = null;

      let partialFailureHandled = false;
      let latestRemainingSlots: SlotSpec[] = options?.resumeSlots || [];

      if (options?.openArena === true) {
        setExamTestId(testId);
        setExamConfig(config);
        setExamQuestions(existingQuestions);
      }

      await upsertJob({
        id: jobId,
        type: 'test_generation',
        title: `Creating ${config.title}`,
        status: 'running',
        completedCount: existingQuestions.length,
        totalCount,
        progressPercent:
          totalCount > 0
            ? Math.min(99, Math.round((existingQuestions.length / totalCount) * 100))
            : 0,
        statusNotice:
          existingQuestions.length === 0
            ? 'Generating Q1...'
            : `Generating ${existingQuestions.length}/${totalCount}...`,
        resultId: testId,
        targetTab: 'tests',
        payload: {
          testConfig: config,
          testId,
          ...(options?.resumeSlots ? { remainingSlots: options.resumeSlots } : {}),
        },
        createdAt,
        updatedAt: new Date().toISOString(),
      });

      try {
        const finalQuestions = await runWaveTestGeneration({
          testConfig: config,
          testId,
          existingQuestions,
          resumeSlots: options?.resumeSlots,
          signal: abortController.signal,
          callbacks: {
            onBatchReady: async (
              allSoFar,
              doneCount,
              total,
              latestBatch,
              remainingSlots
            ) => {
              if (abortController.signal.aborted) return;
              if (examTestIdRef.current === testId) {
                setExamQuestions(allSoFar);
              }
              if (latestBatch.length > 0) {
                const updatedBank = await saveQuestionsToBank(
                  latestBatch,
                  uidRef.current
                );
                setQuestionBank(updatedBank);
              }

              const inProgressAttempt: TestAttempt = {
                id: testId,
                title: config.title,
                mode: config.mode,
                subject: config.subject,
                topic: config.topic,
                status: 'in_progress',
                score: 0,
                maxScore: allSoFar.reduce((s, q) => s + q.marks, 0) || total * 2,
                accuracy: 0,
                correctCount: 0,
                attemptedCount: 0,
                totalQuestions: allSoFar.length,
                timeTakenSec: options?.resumeAttempt?.timeTakenSec || 0,
                dayNumber: profileRef.current.sprintDay,
                questions: allSoFar,
                answers: options?.resumeAttempt?.answers || {},
                questionTimes: options?.resumeAttempt?.questionTimes || {},
                markedForReview: options?.resumeAttempt?.markedForReview || [],
                mistakeTags: options?.resumeAttempt?.mistakeTags || {},
                currentIndex: options?.resumeAttempt?.currentIndex || 0,
                remainingSec:
                  options?.resumeAttempt?.remainingSec ??
                  Math.max(60, config.durationMinutes * 60),
                evaluationStatus: 'completed',
                createdAt,
                updatedAt: new Date().toISOString(),
              };

              const updatedTests = await saveTestRecord(
                inProgressAttempt,
                uidRef.current
              );
              setTests(updatedTests);

              const pct =
                total > 0 ? Math.min(100, Math.round((doneCount / total) * 100)) : 100;
              const finished = doneCount >= total;
              latestRemainingSlots = remainingSlots;
              await upsertJob({
                id: jobId,
                type: 'test_generation',
                title: `Creating ${config.title}`,
                status: finished ? 'completed' : 'running',
                completedCount: doneCount,
                totalCount: total,
                progressPercent: finished ? 100 : pct,
                statusNotice:
                  doneCount === 0
                    ? 'Generating Q1...'
                    : finished
                      ? undefined
                      : `${doneCount}/${total} ready`,
                resultId: testId,
                targetTab: 'tests',
                payload: {
                  testConfig: config,
                  testId,
                  remainingSlots,
                },
                createdAt,
                updatedAt: new Date().toISOString(),
              });
            },
            onPartialComplete: async (soFar, remainingSlots, reason) => {
              partialFailureHandled = true;
              latestRemainingSlots = remainingSlots;
              if (abortController.signal.aborted) return;
              const done = soFar.length;
              const missing = Math.max(1, totalCount - done);
              const pct =
                totalCount > 0
                  ? Math.min(99, Math.round((done / totalCount) * 100))
                  : 0;
              await upsertJob({
                id: jobId,
                type: 'test_generation',
                title: `${done}/${totalCount} Ready · ${config.title}`,
                status: 'failed',
                completedCount: done,
                totalCount,
                progressPercent: pct,
                statusNotice: undefined,
                resultId: testId,
                targetTab: 'tests',
                payload: {
                  testConfig: config,
                  testId,
                  remainingSlots,
                },
                error: reason || `${done}/${totalCount} questions ready — tap Start (${done}Q Ready) or Retry Missing ${missing}Q.`,
                createdAt,
                updatedAt: new Date().toISOString(),
              });
            },
            onStatusNotice: (notice) => {
              if (abortController.signal.aborted) return;
              setJobs((prev) =>
                prev.map((j) =>
                  j.id === jobId && j.status === 'running'
                    ? { ...j, statusNotice: notice || undefined }
                    : j
                )
              );
            },
            onError: async (msg) => {
              recordedFailureMsg = msg;
              if (abortController.signal.aborted) return;
              await upsertJob({
                id: jobId,
                type: 'test_generation',
                title: `Creating ${config.title}`,
                status: 'failed',
                completedCount: existingQuestions.length,
                totalCount,
                progressPercent: 0,
                statusNotice: undefined,
                resultId: testId,
                targetTab: 'tests',
                payload: {
                  testConfig: config,
                  testId,
                  ...(options?.resumeSlots ? { remainingSlots: options.resumeSlots } : {}),
                },
                error: msg,
                createdAt,
                updatedAt: new Date().toISOString(),
              });
            },
          },
        });

        if (abortController.signal.aborted) {
          return testId;
        }

        if (finalQuestions.length >= totalCount) {
          await upsertJob({
            id: jobId,
            type: 'test_generation',
            title: `Creating ${config.title}`,
            status: 'completed',
            completedCount: finalQuestions.length,
            totalCount,
            progressPercent: 100,
            statusNotice: undefined,
            resultId: testId,
            targetTab: 'tests',
            payload: { testConfig: config, testId },
            createdAt,
            updatedAt: new Date().toISOString(),
          });

          if (examTestIdRef.current !== testId || !examConfigRef.current) {
            showCompletionToast({
              jobId,
              type: 'test_generation',
              title: `${config.title} Ready!`,
              resultId: testId,
              targetTab: 'tests',
            });
            if (typeof document !== 'undefined' && (document.hidden || examTestIdRef.current !== testId)) {
              void sendAppNotification({
                title: `ApnaNil · ${config.title} Ready`,
                body: `${finalQuestions.length} GATE questions generated — Tap to start test.`,
                tag: `test-${testId}`,
                url: '/?tab=tests',
              });
            }
          } else if (typeof document !== 'undefined' && document.hidden) {
            void sendAppNotification({
              title: `ApnaNil · ${config.title} Ready`,
              body: `All ${finalQuestions.length} questions generated.`,
              tag: `test-${testId}`,
              url: '/?tab=tests',
            });
          }
        } else if (finalQuestions.length > 0 && !partialFailureHandled) {
          const done = finalQuestions.length;
          const missing = Math.max(1, totalCount - done);
          const pct = Math.min(99, Math.round((done / totalCount) * 100));
          await upsertJob({
            id: jobId,
            type: 'test_generation',
            title: `${done}/${totalCount} Ready · ${config.title}`,
            status: 'failed',
            completedCount: done,
            totalCount,
            progressPercent: pct,
            statusNotice: undefined,
            resultId: testId,
            targetTab: 'tests',
            payload: {
              testConfig: config,
              testId,
              remainingSlots: latestRemainingSlots,
            },
            error: `${done}/${totalCount} questions ready — tap Start (${done}Q Ready) or Retry Missing ${missing}Q.`,
            createdAt,
            updatedAt: new Date().toISOString(),
          });
        } else if (finalQuestions.length === 0 && !recordedFailureMsg) {
          await upsertJob({
            id: jobId,
            type: 'test_generation',
            title: `Creating ${config.title}`,
            status: 'failed',
            completedCount: existingQuestions.length,
            totalCount,
            progressPercent: 0,
            resultId: testId,
            targetTab: 'tests',
            payload: {
              testConfig: config,
              testId,
              ...(options?.resumeSlots ? { remainingSlots: options.resumeSlots } : {}),
            },
            error: 'No questions generated (check SubQ AI key or rate limits).',
            createdAt,
            updatedAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        if (!abortController.signal.aborted) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Unexpected error during test generation.';
          await upsertJob({
            id: jobId,
            type: 'test_generation',
            title: `Creating ${config.title}`,
            status: 'failed',
            completedCount: existingQuestions.length,
            totalCount,
            progressPercent: 0,
            resultId: testId,
            targetTab: 'tests',
            payload: {
              testConfig: config,
              testId,
              ...(options?.resumeSlots ? { remainingSlots: options.resumeSlots } : {}),
            },
            error: msg,
            createdAt,
            updatedAt: new Date().toISOString(),
          });
        }
      } finally {
        jobAbortControllersRef.current.delete(jobId);
        activeGenIdsRef.current.delete(testId);
      }

      return testId;
    },
    [showCompletionToast, upsertJob]
  );

  const retryTestJob = useCallback(
    async (job: BackgroundJob) => {
      const cfg = job.payload?.testConfig as TestConfig | undefined;
      if (!cfg) {
        await dismissJob(job.id);
        return;
      }
      const targetTestId = String(job.payload?.testId || job.resultId || '');
      const existingAttempt = targetTestId
        ? testsRef.current.find((t) => t.id === targetTestId)
        : undefined;
      const resumeSlots = Array.isArray(job.payload?.remainingSlots)
        ? (job.payload.remainingSlots as SlotSpec[])
        : undefined;
      await startTestGenerationJob(cfg, {
        openArena: false,
        resumeAttempt: existingAttempt,
        existingJobId: job.id,
        resumeSlots,
      });
    },
    [dismissJob, startTestGenerationJob]
  );

  const stopAiChatStream = useCallback((threadId?: string) => {
    const targetId = threadId || activeThreadIdRef.current;
    const ctrl = chatAbortControllersRef.current.get(targetId);
    if (ctrl) {
      ctrl.abort();
    }
  }, []);

  /* ---------------------------------------------------------------------- */
  /* Persistent Background Job 3: Streaming AI Chat                         */
  /* ---------------------------------------------------------------------- */
  const sendAiChatMessage = useCallback(
    async (params: {
      userText: string;
      images?: string[];
      activeSkill: AISkill | null;
      threadId?: string;
      baseMessages?: ChatMessage[];
      sourceLabel?: string;
      subjectOverride?: string;
      isAutoQuestion?: boolean;
      activateThread?: boolean;
      reasoningEffort?: SubqReasoningEffort;
      thinkPreset?: ThinkPreset;
      chatMode?: AiChatMode;
      skipUserMessage?: boolean;
      replaceAssistantId?: string;
    }) => {
      const targetThreadId = params.threadId || activeThreadIdRef.current;
      const baseMessages = params.baseMessages ?? chatMessagesRef.current;
      const attached = (params.images || []).slice(0, 15);
      const text = params.userText.trim();
      if (!text && attached.length === 0) return;

      const prevChatCtrl = chatAbortControllersRef.current.get(targetThreadId);
      if (prevChatCtrl) {
        prevChatCtrl.abort();
        chatAbortControllersRef.current.delete(targetThreadId);
      }

      if (params.activateThread) {
        setActiveThreadId(targetThreadId);
        activeThreadIdRef.current = targetThreadId;
      }

      const rawPrefLevel = profileRef.current.reasoningLevel || 'low';
      const resolvedEffort: SubqReasoningEffort =
        params.reasoningEffort ||
        (rawPrefLevel === 'max'
          ? 'high'
          : rawPrefLevel === 'high'
            ? 'medium'
            : 'low');
      const resolvedThinkPreset: ThinkPreset =
        params.thinkPreset ||
        (resolvedEffort === 'high'
          ? 'max'
          : resolvedEffort === 'medium'
            ? 'deep'
            : 'turbo');
      const resolvedDepthLabel =
        resolvedEffort === 'high'
          ? 'Max'
          : resolvedEffort === 'medium'
            ? 'Deep'
            : 'Turbo';
      const resolvedChatMode: AiChatMode = params.chatMode || 'air10';

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content:
          text ||
          `Analyze ${attached.length === 1 ? 'this GATE CSE image' : `these ${attached.length} GATE CSE images`}.`,
        imageDataUrl: attached[0],
        imageDataUrls: attached.length > 0 ? attached : undefined,
        sourceLabel: params.sourceLabel,
        isAutoQuestion: params.isAutoQuestion,
        chatMode: resolvedChatMode,
        createdAt: new Date().toISOString(),
      };

      const nextAll = params.skipUserMessage
        ? [...baseMessages]
        : [...baseMessages, userMsg];
      if (activeThreadIdRef.current === targetThreadId || params.activateThread) {
        setChatMessages(nextAll);
      }

      const existingThread = threadsRef.current.find((t) => t.id === targetThreadId);
      const currentThread: ChatThread = {
        id: targetThreadId,
        title: params.sourceLabel
          ? params.sourceLabel
          : baseMessages.length === 0
            ? userMsg.content.slice(0, 48)
            : existingThread?.title || userMsg.content.slice(0, 48),
        skillId: params.activeSkill?.id || 'air10-academy',
        subject: params.subjectOverride || profileRef.current.focusSubject,
        messageCount: nextAll.length,
        lastMessagePreview: userMsg.content.slice(0, 120),
        createdAt: existingThread?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      if (!params.skipUserMessage) {
        void persistChatTurn({
          thread: currentThread,
          newMessages: [userMsg],
          allMessages: nextAll,
          uid: uidRef.current,
        })
          .then((updatedThreads1) => {
            setThreads(updatedThreads1);
          })
          .catch((err) => {
            console.warn('[chat] non-blocking pre-turn persist failed:', err);
          });
      }

      setStreamingByThread((prev) => ({
        ...prev,
        [targetThreadId]: {
          sending: true,
          streamingContent: '',
          streamingThinking: '',
          errorMsg: null,
        },
      }));

      const jobId = `job-ai-${Date.now()}`;
      const jobCreated = new Date().toISOString();
      const runningJob: BackgroundJob = {
        id: jobId,
        type: 'ai_chat',
        title: 'ApnaNil AI Writing...',
        status: 'running',
        completedCount: 0,
        totalCount: 1,
        progressPercent: 15,
        resultId: targetThreadId,
        targetTab: 'ai',
        createdAt: jobCreated,
        updatedAt: jobCreated,
      };
      setJobs((prev) =>
        [runningJob, ...prev.filter((j) => j.id !== jobId)].slice(0, 20)
      );

      const chatAbortCtrl = new AbortController();
      chatAbortControllersRef.current.set(targetThreadId, chatAbortCtrl);
      const thoughtStartMs = Date.now();
      let thoughtEndMs: number | null = null;
      let rawStream = '';
      let rawThinking = '';
      let flushTimer: number | null = null;

      try {
        const res = await fetchWithFirebaseAuth('/api/ai/chat', {
          method: 'POST',
          signal: chatAbortCtrl.signal,
          body: JSON.stringify({
            uid: uidRef.current,
            history: nextAll.slice(-6).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            userText: userMsg.content,
            images: attached,
            activeSkill: params.activeSkill,
            profile: profileRef.current,
            reasoningLevel: profileRef.current.reasoningLevel || 'low',
            reasoningEffort: resolvedEffort,
            thinkPreset: resolvedThinkPreset,
            chatMode: resolvedChatMode,
            language: profileRef.current.language,
            visualDiagrams:
              profileRef.current.diagramMode === 'Visual Diagrams ON',
          }),
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }
        if (!res.body) throw new Error('Empty streaming body');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuf = '';
        let finalParsed: Partial<ParsedStructuredAi> | null = null;

        const commitStreamFlush = () => {
          flushTimer = null;
          setStreamingByThread((prev) => ({
            ...prev,
            [targetThreadId]: {
              sending: true,
              streamingContent: rawStream,
              streamingThinking: rawThinking,
              errorMsg: null,
            },
          }));
        };

        const scheduleStreamFlush = () => {
          if (flushTimer !== null) return;
          if (typeof window !== 'undefined') {
            flushTimer = window.setTimeout(commitStreamFlush, 50);
          } else {
            commitStreamFlush();
          }
        };

        try {
          while (true) {
            if (chatAbortCtrl.signal.aborted) break;
            const { done, value } = await reader.read();
            if (done) break;
            sseBuf += decoder.decode(value, { stream: true });
            const events = sseBuf.split('\n\n');
            sseBuf = events.pop() || '';

            for (const evt of events) {
              const line = evt.trim();
              if (!line.startsWith('data:')) continue;
              try {
                const payload = JSON.parse(line.slice(5).trim());
                if (payload.error) throw new Error(payload.error);
                if (payload.thinkingDelta) {
                  rawThinking += payload.thinkingDelta;
                  scheduleStreamFlush();
                }
                if (payload.delta) {
                  if (thoughtEndMs === null) {
                    thoughtEndMs = Date.now();
                  }
                  rawStream += payload.delta;
                  scheduleStreamFlush();
                }
                if (payload.done && payload.parsed) {
                  finalParsed = payload.parsed;
                }
              } catch {
                // ignore malformed partial SSE chunk
              }
            }
          }
        } catch (readErr) {
          if (!chatAbortCtrl.signal.aborted) {
            throw readErr;
          }
        } finally {
          if (flushTimer !== null && typeof window !== 'undefined') {
            window.clearTimeout(flushTimer);
            flushTimer = null;
          }
        }
        commitStreamFlush();

        const wasAborted = chatAbortCtrl.signal.aborted;
        const measuredThoughtSec = Math.max(
          1,
          Math.round(((thoughtEndMs ?? Date.now()) - thoughtStartMs) / 1000)
        );

        if (wasAborted && !rawStream.trim()) {
          setStreamingByThread((prev) => ({
            ...prev,
            [targetThreadId]: {
              sending: false,
              streamingContent: '',
              streamingThinking: '',
              errorMsg: null,
            },
          }));
          setJobs((prev) => prev.filter((j) => j.id !== jobId));
          return;
        }

        const fallbackParsed = parseStructuredAiOutput(rawStream);
        const cleanedContent = stripUnwantedBracketMarkers(
          finalParsed?.content || fallbackParsed.content || rawStream || 'Response ready.'
        );
        let scheduledTaskId: string | undefined;
        const extractedTaskSpec =
          finalParsed?.scheduledTask || fallbackParsed.scheduledTask;
        if (extractedTaskSpec && !wasAborted) {
          scheduledTaskId = `sched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const newTask: ScheduledTask = {
            ...extractedTaskSpec,
            id: scheduledTaskId,
            status: 'pending',
            createdAt: new Date().toISOString(),
            notified: false,
          };
          await saveScheduledTask(newTask, uidRef.current);
          void invalidateServerMemoryCacheClient();
        }

        const botMsg: ChatMessage = {
          id: params.replaceAssistantId || `a-${Date.now()}`,
          role: 'assistant',
          content: cleanedContent || 'Response ready.',
          thinkingTrace: rawThinking.trim() || undefined,
          thoughtDurationSec: measuredThoughtSec,
          thoughtDepthLabel: resolvedDepthLabel,
          chatMode: resolvedChatMode,
          trapAlert: finalParsed?.trapAlert || fallbackParsed.trapAlert,
          formulaBlock: finalParsed?.formulaBlock || fallbackParsed.formulaBlock,
          shortcutLabel: finalParsed?.shortcutLabel || fallbackParsed.shortcutLabel,
          syllabusTag: finalParsed?.syllabusTag || fallbackParsed.syllabusTag,
          revisionNote: finalParsed?.revisionNote || fallbackParsed.revisionNote,
          mermaidCode:
            profileRef.current.diagramMode === 'Skip Diagrams'
              ? undefined
              : finalParsed?.mermaidCode || fallbackParsed.mermaidCode,
          skillName: params.activeSkill?.name,
          scheduledTaskId,
          scheduledTaskSpec: extractedTaskSpec,
          createdAt: new Date().toISOString(),
        };

        const finalAll = [...nextAll, botMsg];
        if (activeThreadIdRef.current === targetThreadId) {
          setChatMessages(finalAll);
        }

        void persistChatTurn({
          thread: {
            ...currentThread,
            messageCount: finalAll.length,
            lastMessagePreview: (botMsg.trapAlert || botMsg.content).slice(0, 120),
            updatedAt: new Date().toISOString(),
          },
          newMessages: [botMsg],
          allMessages: finalAll,
          uid: uidRef.current,
        })
          .then((updatedThreads2) => {
            setThreads(updatedThreads2);
          })
          .catch((err) => {
            console.warn('[chat] non-blocking post-turn persist failed:', err);
          });

        setStreamingByThread((prev) => ({
          ...prev,
          [targetThreadId]: {
            sending: false,
            streamingContent: '',
            streamingThinking: '',
            errorMsg: null,
          },
        }));

        const completedJob: BackgroundJob = {
          id: jobId,
          type: 'ai_chat',
          title: wasAborted ? 'ApnaNil AI Stopped' : 'ApnaNil AI Reply Ready',
          status: 'completed',
          completedCount: 1,
          totalCount: 1,
          progressPercent: 100,
          resultId: targetThreadId,
          targetTab: 'ai',
          createdAt: jobCreated,
          updatedAt: new Date().toISOString(),
        };
        setJobs((prev) =>
          [completedJob, ...prev.filter((j) => j.id !== jobId)].slice(0, 20)
        );

        await markActivity();

        if (!wasAborted) {
          showCompletionToast({
            jobId,
            type: 'ai_chat',
            title: 'AI Reply Ready!',
            resultId: targetThreadId,
            targetTab: 'ai',
          });
        }
      } catch (err) {
        if (chatAbortCtrl.signal.aborted) {
          if (rawStream.trim()) {
            const partialParsed = parseStructuredAiOutput(rawStream);
            const cleanedPartial = stripUnwantedBracketMarkers(
              partialParsed.content || rawStream
            );
            const partialBotMsg: ChatMessage = {
              id: params.replaceAssistantId || `a-${Date.now()}`,
              role: 'assistant',
              content: cleanedPartial,
              thinkingTrace: rawThinking.trim() || undefined,
              thoughtDurationSec: Math.max(
                1,
                Math.round(((thoughtEndMs ?? Date.now()) - thoughtStartMs) / 1000)
              ),
              thoughtDepthLabel: resolvedDepthLabel,
              chatMode: resolvedChatMode,
              trapAlert: partialParsed.trapAlert,
              formulaBlock: partialParsed.formulaBlock,
              shortcutLabel: partialParsed.shortcutLabel,
              syllabusTag: partialParsed.syllabusTag,
              revisionNote: partialParsed.revisionNote,
              mermaidCode:
                profileRef.current.diagramMode === 'Skip Diagrams'
                  ? undefined
                  : partialParsed.mermaidCode,
              skillName: params.activeSkill?.name,
              createdAt: new Date().toISOString(),
            };
            const partialFinalAll = [...nextAll, partialBotMsg];
            if (activeThreadIdRef.current === targetThreadId) {
              setChatMessages(partialFinalAll);
            }
            void persistChatTurn({
              thread: {
                ...currentThread,
                messageCount: partialFinalAll.length,
                lastMessagePreview: partialBotMsg.content.slice(0, 120),
                updatedAt: new Date().toISOString(),
              },
              newMessages: [partialBotMsg],
              allMessages: partialFinalAll,
              uid: uidRef.current,
            })
              .then((partialThreads) => {
                setThreads(partialThreads);
              })
              .catch((persistErr) => {
                console.warn('[chat] non-blocking partial persist failed:', persistErr);
              });
          }
          setStreamingByThread((prev) => ({
            ...prev,
            [targetThreadId]: {
              sending: false,
              streamingContent: '',
              streamingThinking: '',
              errorMsg: null,
            },
          }));
          setJobs((prev) => prev.filter((j) => j.id !== jobId));
          return;
        }
        const msg =
          err instanceof Error ? err.message : 'Unable to connect to SubQ route.';
        setStreamingByThread((prev) => ({
          ...prev,
          [targetThreadId]: { sending: false, streamingContent: '', errorMsg: msg },
        }));
        const failedJob: BackgroundJob = {
          id: jobId,
          type: 'ai_chat',
          title: 'ApnaNil AI Reply Failed',
          status: 'failed',
          completedCount: 0,
          totalCount: 1,
          progressPercent: 0,
          resultId: targetThreadId,
          targetTab: 'ai',
          error: msg,
          createdAt: jobCreated,
          updatedAt: new Date().toISOString(),
        };
        setJobs((prev) =>
          [failedJob, ...prev.filter((j) => j.id !== jobId)].slice(0, 20)
        );
      } finally {
        if (chatAbortControllersRef.current.get(targetThreadId) === chatAbortCtrl) {
          chatAbortControllersRef.current.delete(targetThreadId);
        }
      }
    },
    [markActivity, showCompletionToast]
  );

  /* ---------------------------------------------------------------------- */
  /* Load User Data & Resume Interrupted Background Jobs on Login/Reload    */
  /* ---------------------------------------------------------------------- */
  useEffect(() => {
    if (!firebaseUser) {
      setProfile(createZeroProfile());
      setSyllabusMap(buildDefaultSyllabusMap());
      setTests([]);
      setQuestionBank([]);
      setNotes([]);
      setSkills(DEFAULT_SKILLS);
      setPyqSolutions({});
      setPyqMutations({});
      setThreads([]);
      setChatMessages([]);
      setJobs([]);
      return;
    }

    let active = true;
    const currentUid = firebaseUser.uid;
    setDataLoading(true);

    (async () => {
      try {
        const [p, syl, t, qb, n, sk, ch, pyqSols, pyqMuts, loadedJobs] =
          await Promise.all([
            loadProfile(currentUid),
            loadSyllabusMastery(currentUid),
            loadTests(currentUid),
            loadQuestionBank(currentUid),
            loadNotes(currentUid),
            loadSkills(currentUid),
            loadChatThreads(currentUid),
            loadPyqSolutions(currentUid),
            loadPyqMutations(currentUid),
            loadJobs(currentUid),
          ]);
        if (!active) return;

        const hydratedProfile: UserProfile = {
          ...p,
          displayName: firebaseUser.displayName || p.displayName,
          email: firebaseUser.email || p.email,
          userPhotoUrl: p.userPhotoUrl || firebaseUser.photoURL || undefined,
        };
        setProfile(hydratedProfile);
        profileRef.current = hydratedProfile;
        setSyllabusMap(syl);
        setTests(t);
        setQuestionBank(qb);
        setNotes(n);
        setSkills(sk);
        setThreads(ch);
        setPyqSolutions(pyqSols);
        pyqSolutionsRef.current = pyqSols;
        setPyqMutations(pyqMuts);
        pyqMutationsRef.current = pyqMuts;
        setJobs(loadedJobs);

        if (ch.length > 0) {
          setActiveThreadId(ch[0].id);
          activeThreadIdRef.current = ch[0].id;
          const msgs = await loadChatMessages(ch[0].id, currentUid);
          if (active) setChatMessages(msgs);
        }

        // Recover interrupted PYQ evaluations
        const pendingEvals = t.filter(
          (item) => item.evaluationStatus === 'evaluating'
        );
        pendingEvals.forEach((item) => {
          const matchingJob = loadedJobs.find(
            (j) =>
              j.type === 'pyq_evaluation' &&
              j.resultId === item.id &&
              j.status === 'running'
          );
          void startPyqEvaluationJob(item, pyqSols, matchingJob?.id);
        });

        // Expire stale zombie jobs (> 2 minutes old) and recover recent running jobs
        const ZOMBIE_THRESHOLD_MS = 2 * 60 * 1000;
        for (const job of loadedJobs) {
          if (job.status !== 'running') continue;
          const lastMs = Date.parse(job.updatedAt || job.createdAt || '');
          const isStaleZombie =
            Number.isNaN(lastMs) || Date.now() - lastMs > ZOMBIE_THRESHOLD_MS;

          if (job.type === 'test_generation' && job.payload?.testConfig) {
            const cfg = job.payload.testConfig as TestConfig;
            const targetTestId = String(job.payload.testId || job.resultId || '');
            const existingAttempt = t.find((x) => x.id === targetTestId);
            if (existingAttempt && existingAttempt.questions.length >= cfg.questionCount) {
              await upsertJob({
                ...job,
                status: 'completed',
                completedCount: existingAttempt.questions.length,
                totalCount: cfg.questionCount,
                progressPercent: 100,
                updatedAt: new Date().toISOString(),
              });
            } else if (isStaleZombie) {
              await upsertJob({
                ...job,
                status: 'failed',
                error:
                  'Previous generation stalled (> 2m) and was automatically stopped. Tap Retry to resume or Dismiss to clear.',
                updatedAt: new Date().toISOString(),
              });
            } else {
              const resumeSlots = Array.isArray(job.payload.remainingSlots)
                ? (job.payload.remainingSlots as SlotSpec[])
                : undefined;
              void startTestGenerationJob(cfg, {
                openArena: false,
                resumeAttempt: existingAttempt,
                existingJobId: job.id,
                resumeSlots,
              });
            }
          } else if (job.type === 'ai_chat' || isStaleZombie) {
            await deleteJob(job.id, currentUid);
          }
        }
      } finally {
        if (active) setDataLoading(false);
      }
    })();

    const unsubTests = subscribeTests(currentUid, (liveTests) => {
      if (
        active &&
        activeEvalIdsRef.current.size === 0 &&
        activeGenIdsRef.current.size === 0
      ) {
        setTests(liveTests);
      }
    });

    const onNotesUpdated = () => {
      if (active) {
        void loadNotes(currentUid).then((freshNotes) => {
          if (active) setNotes(freshNotes);
        });
      }
    };
    window.addEventListener(NOTES_UPDATED_EVENT, onNotesUpdated);

    return () => {
      active = false;
      unsubTests();
      window.removeEventListener(NOTES_UPDATED_EVENT, onNotesUpdated);
    };
  }, [firebaseUser, startPyqEvaluationJob, startTestGenerationJob, upsertJob]);

  const startPreloadedTest = useCallback(
    async (config: TestConfig, qs: Question[]): Promise<string> => {
      const testId = `test-${Date.now()}`;
      const indexed = qs.map((q, idx) => ({
        ...q,
        questionNumber: String(idx + 1),
      }));
      setExamTestId(testId);
      setExamConfig(config);
      setExamQuestions(indexed);

      const attempt: TestAttempt = {
        id: testId,
        title: config.title,
        mode: config.mode,
        subject: config.subject,
        topic: config.topic,
        status: 'in_progress',
        score: 0,
        maxScore: indexed.reduce((s, q) => s + q.marks, 0) || 10,
        accuracy: 0,
        correctCount: 0,
        attemptedCount: 0,
        totalQuestions: indexed.length,
        timeTakenSec: 0,
        dayNumber: profileRef.current.sprintDay,
        questions: indexed,
        answers: {},
        questionTimes: {},
        markedForReview: [],
        mistakeTags: {},
        currentIndex: 0,
        remainingSec: Math.max(60, config.durationMinutes * 60),
        evaluationStatus: 'completed',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const [updatedTests, updatedBank] = await Promise.all([
        saveTestRecord(attempt, uidRef.current),
        saveQuestionsToBank(indexed, uidRef.current),
      ]);
      setTests(updatedTests);
      setQuestionBank(updatedBank);
      return testId;
    },
    []
  );

  const openGeneratedTestNow = useCallback((testId: string) => {
    const attempt = testsRef.current.find((t) => t.id === testId);
    const genJob = jobsRef.current.find(
      (j) =>
        j.type === 'test_generation' &&
        (j.resultId === testId || j.payload?.testId === testId)
    );
    const cfg = genJob?.payload?.testConfig as TestConfig | undefined;
    const qs = attempt?.questions || [];
    if (!attempt && !cfg) return;
    setExamTestId(testId);
    setExamQuestions(qs);
    if (cfg) {
      setExamConfig(cfg);
    } else if (attempt) {
      const firstQ = qs[0];
      setExamConfig({
        mode: attempt.mode,
        eliteMode: firstQ?.eliteMode || 'standard',
        secondarySubject: firstQ?.secondarySubject,
        title: attempt.title,
        subject: attempt.subject,
        topic: attempt.topic || 'Live Wave Test',
        questionCount: genJob?.totalCount || qs.length,
        questionMix: ['MCQ', 'MSQ', 'NAT'],
        durationMinutes: Math.max(
          1,
          Math.ceil((attempt.remainingSec ?? qs.length * 180) / 60)
        ),
      });
    }
  }, []);

  const resumeInProgressAttempt = useCallback((attempt: TestAttempt) => {
    const genJob = jobsRef.current.find(
      (j) =>
        j.type === 'test_generation' &&
        (j.resultId === attempt.id || j.payload?.testId === attempt.id) &&
        j.status === 'running'
    );
    const cfg = genJob?.payload?.testConfig as TestConfig | undefined;
    setExamTestId(attempt.id);
    setExamQuestions(attempt.questions);
    const firstQ = attempt.questions[0];
    setExamConfig(
      cfg || {
        mode: attempt.mode,
        eliteMode: firstQ?.eliteMode || 'standard',
        secondarySubject: firstQ?.secondarySubject,
        title: attempt.title,
        subject: attempt.subject,
        topic: attempt.topic || 'Resumed Test',
        questionCount: genJob?.totalCount || attempt.questions.length,
        questionMix: ['MCQ', 'MSQ', 'NAT'],
        durationMinutes: Math.max(
          1,
          Math.ceil((attempt.remainingSec ?? attempt.questions.length * 180) / 60)
        ),
      }
    );
  }, []);

  const discardTestAttempt = useCallback(async (testId: string) => {
    const next = await deleteTestRecord(testId, uidRef.current);
    setTests(next);
  }, []);

  const saveInProgressExam = useCallback(
    async (params: {
      answers: Record<string, string | string[]>;
      questionTimes: Record<string, number>;
      markedForReview: string[];
      currentIndex: number;
      remainingSec: number;
      timeTakenSec: number;
      silent?: boolean;
    }) => {
      const cfg = examConfigRef.current;
      const testId = examTestIdRef.current;
      const qs = examQuestionsRef.current;
      if (!cfg || !testId || qs.length === 0) return;

      const existing = testsRef.current.find((t) => t.id === testId);
      const attempt: TestAttempt = {
        id: testId,
        title: cfg.title,
        mode: cfg.mode,
        subject: cfg.subject,
        topic: cfg.topic,
        status: 'in_progress',
        score: 0,
        maxScore: qs.reduce((s, q) => s + q.marks, 0) || 10,
        accuracy: 0,
        correctCount: 0,
        attemptedCount: Object.keys(params.answers).length,
        totalQuestions: qs.length,
        timeTakenSec: params.timeTakenSec,
        dayNumber: profileRef.current.sprintDay,
        questions: qs,
        answers: params.answers,
        questionTimes: params.questionTimes,
        markedForReview: params.markedForReview,
        mistakeTags: existing?.mistakeTags || {},
        currentIndex: params.currentIndex,
        remainingSec: params.remainingSec,
        evaluationStatus: 'completed',
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const nextTests = await saveTestRecord(attempt, uidRef.current);
      setTests(nextTests);
      if (!params.silent) {
        setExamConfig(null);
        setExamTestId(null);
        setExamQuestions([]);
      }
    },
    []
  );

  const submitExamAttempt = useCallback(
    async (params: {
      answers: Record<string, string | string[]>;
      questionTimes: Record<string, number>;
      markedForReview: string[];
      timeTakenSec: number;
    }) => {
      const cfg = examConfigRef.current;
      if (!cfg) return null;

      const testId = examTestIdRef.current || `test-${Date.now()}`;
      const qs = examQuestionsRef.current;
      const resolvedQuestions = qs.map((q) => {
        if (!isKeyPendingQuestion(q)) return q;
        const cached = pyqSolutionsRef.current[q.id];
        return cached ? applyPyqSolutionToQuestion(q, cached) : q;
      });

      const resolvedIds = resolvedQuestions
        .filter((q) => !isKeyPendingQuestion(q))
        .map((q) => q.id);
      const hasPending = resolvedIds.length < resolvedQuestions.length;

      const evaluated = evaluateTestAttempt({
        id: testId,
        title: cfg.title,
        mode: cfg.mode,
        subject: cfg.subject,
        topic: cfg.topic,
        dayNumber: profileRef.current.sprintDay,
        timeTakenSec: params.timeTakenSec,
        questions: resolvedQuestions,
        answers: params.answers,
        questionTimes: params.questionTimes,
        markedForReview: params.markedForReview,
        evaluationStatus: hasPending ? 'evaluating' : 'completed',
        evaluatedCount: resolvedIds.length,
        totalToEvaluate: resolvedQuestions.length,
        evaluatedQuestionIds: resolvedIds,
      });

      let finalEvaluated = evaluated;
      try {
        const existingTraps = await loadTraps(uidRef.current);
        const { updatedTrapsToSave, cureSummary } = evaluateTrapsFromAttempt({
          attempt: evaluated,
          existingTraps,
        });
        if (updatedTrapsToSave.length > 0) {
          await saveTrapsBatch(updatedTrapsToSave, uidRef.current);
        }
        if (cureSummary.length > 0) {
          finalEvaluated = { ...evaluated, trapCureSummary: cureSummary };
        }
      } catch {
        // Never block exam submission if trap tracker write fails
      }

      const updatedTests = await saveTestRecord(finalEvaluated, uidRef.current);
      setTests(updatedTests);
      setExamConfig(null);
      setExamTestId(null);
      setExamQuestions([]);

      await markActivity();
      if (hasPending) {
        void startPyqEvaluationJob(finalEvaluated);
      }

      return { evaluated: finalEvaluated, hasPending };
    },
    [markActivity, startPyqEvaluationJob]
  );

  const tagTestMistake = useCallback(
    async (testId: string, qId: string, category: MistakeCategory) => {
      const target = testsRef.current.find((t) => t.id === testId);
      if (!target) return;
      const updatedAttempt: TestAttempt = {
        ...target,
        mistakeTags: { ...(target.mistakeTags || {}), [qId]: category },
        updatedAt: new Date().toISOString(),
      };
      const nextTests = await saveTestRecord(updatedAttempt, uidRef.current);
      setTests(nextTests);

      const taggedQuestion = target.questions.find((q) => q.id === qId);
      if (
        taggedQuestion &&
        (category === 'Conceptual' || category === 'Calculation') &&
        !profileRef.current.weakSubjects.includes(taggedQuestion.subject)
      ) {
        await updateUserProfile({
          ...profileRef.current,
          weakSubjects: [
            taggedQuestion.subject,
            ...profileRef.current.weakSubjects,
          ].slice(0, 12),
        });
      }
    },
    [updateUserProfile]
  );

  const updateTestAttempt = useCallback(async (updatedAttempt: TestAttempt) => {
    const nextTests = await saveTestRecord(updatedAttempt, uidRef.current);
    setTests(nextTests);
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    resetCloudSyncStatus();
    setExamConfig(null);
    setExamTestId(null);
    setExamQuestions([]);
    setReadyToast(null);
  }, []);

  const resetAllProgress = useCallback(async () => {
    if (!uidRef.current) return;
    const { profile: zeroProf, syllabusMap: zeroSyl } =
      await resetAllUserProgress(uidRef.current, {
        displayName:
          firebaseUser?.displayName || profileRef.current.displayName,
        email: firebaseUser?.email || profileRef.current.email,
        avatarUrl: profileRef.current.avatarUrl,
        userPhotoUrl: profileRef.current.userPhotoUrl,
      });
    setProfile(zeroProf);
    profileRef.current = zeroProf;
    setSyllabusMap(zeroSyl);
    setTests([]);
    setQuestionBank([]);
    setNotes([]);
    setPyqSolutions({});
    pyqSolutionsRef.current = {};
    setPyqMutations({});
    pyqMutationsRef.current = {};
    setThreads([]);
    setChatMessages([]);
    setJobs([]);
    setExamConfig(null);
    setExamTestId(null);
    setExamQuestions([]);
  }, [firebaseUser]);

  return (
    <BackgroundJobsContext.Provider
      value={{
        firebaseUser,
        authLoading,
        dataLoading,
        uid,
        profile,
        syllabusMap,
        tests,
        questionBank,
        notes,
        skills,
        pyqSolutions,
        pyqMutations,
        threads,
        activeThreadId,
        chatMessages,
        firestoreIssue,
        jobs,
        evaluatingTestIds,
        streamingByThread,
        readyToast,
        dismissReadyToast: () => setReadyToast(null),
        examConfig,
        examTestId,
        examQuestions,
        setExamConfig,
        setExamTestId,
        setExamQuestions,
        handleSignOut,
        updateUserProfile,
        markActivity,
        updateStage: async (subId, subName, topic, stage) => {
          const next = await updateSubtopicStage(
            subId,
            subName,
            topic,
            stage,
            syllabusMap,
            uidRef.current
          );
          setSyllabusMap(next);
          await markActivity();
        },
        saveAndUpdateNote: async (note) => {
          const next = await saveNote(note, uidRef.current);
          setNotes(next);
          if (note.category === 'Trap') {
            try {
              const existing = await loadTraps(uidRef.current);
              const candidate = buildTrapFromNote(note);
              if (!existing.some((t) => t.id === candidate.id)) {
                await saveTrapsBatch([candidate], uidRef.current);
              }
            } catch {
              // ignore non-critical trap mirror error
            }
          }
          await markActivity();
        },
        removeNote: async (noteId) => {
          const next = await deleteNote(noteId, uidRef.current);
          setNotes(next);
        },
        addSkill: async (skill) => {
          const next = await saveCustomSkill(skill, uidRef.current);
          setSkills(next);
        },
        removeSkill: async (skillId) => {
          const next = await deleteCustomSkill(skillId, uidRef.current);
          setSkills(next);
        },
        bookmarkQuestion: async (q) => {
          const updated = await saveQuestionsToBank([q], uidRef.current);
          setQuestionBank(updated);
        },
        toggleBookmarkQuestion: async (q) => {
          const { questions: updated, removed } =
            await toggleBookmarkQuestionInBank(
              q,
              uidRef.current,
              questionBankRef.current
            );
          setQuestionBank(updated);
          return removed;
        },
        deleteBankQuestion: async (qId) => {
          const updated = await deleteQuestionFromBank(
            qId,
            uidRef.current,
            questionBankRef.current
          );
          setQuestionBank(updated);
        },
        dedupeQuestionBank: async () => {
          const { questions: updated, removedCount } =
            await removeDuplicateQuestionsFromBank(
              questionBankRef.current,
              uidRef.current
            );
          setQuestionBank(updated);
          return removedCount;
        },
        clearQuestionBank: async (filter) => {
          const { questions: updated, deletedCount } =
            await clearQuestionBankByFilter(
              filter,
              questionBankRef.current,
              uidRef.current
            );
          setQuestionBank(updated);
          return deletedCount;
        },
        selectThread: async (id) => {
          setActiveThreadId(id);
          activeThreadIdRef.current = id;
          const msgs = await loadChatMessages(id, uidRef.current);
          setChatMessages(msgs);
        },
        createNewThread: () => {
          const id = `chat-${Date.now()}`;
          setActiveThreadId(id);
          activeThreadIdRef.current = id;
          setChatMessages([]);
          return id;
        },
        solveSinglePyq,
        solvePyqFromTab,
        mutatePyq,
        startTestGenerationJob,
        startPreloadedTest,
        openGeneratedTestNow,
        cancelJob,
        dismissJob,
        clearFailedJobs,
        retryTestJob,
        resumeInProgressAttempt,
        discardTestAttempt,
        saveInProgressExam,
        submitExamAttempt,
        startPyqEvaluationJob,
        tagTestMistake,
        updateTestAttempt,
        sendAiChatMessage,
        stopAiChatStream,
        resetAllProgress,
      }}
    >
      {children}
    </BackgroundJobsContext.Provider>
  );
};

export function useBackgroundJobs(): BackgroundJobsContextValue {
  const ctx = useContext(BackgroundJobsContext);
  if (!ctx) {
    throw new Error(
      'useBackgroundJobs must be used inside BackgroundJobsProvider'
    );
  }
  return ctx;
}
