'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, X } from 'lucide-react';
import {
  AISkill,
  AiReturnTarget,
  AppTab,
  ChatMessage,
  ChatThread,
  MasteryStage,
  MistakeCategory,
  PendingAiQuestion,
  PyqSolution,
  Question,
  SavedNote,
  TestAttempt,
  TestConfig,
  UserProfile,
} from '@/types';
import { subscribeAuthState, signOutUser } from '@/lib/firebase';
import { resetCloudSyncStatus } from '@/lib/dbClient';
import {
  DEFAULT_PROFILE,
  DEFAULT_WEEKLY_ACCURACY,
  FirestoreSyncIssue,
  buildDefaultSyllabusMap,
  clearFirestoreIssue,
  deleteCustomSkill,
  deleteNote,
  getGuestUser,
  loadChatMessages,
  loadChatThreads,
  loadNotes,
  loadProfile,
  loadPyqSolutions,
  loadQuestionBank,
  loadSkills,
  loadSyllabusMastery,
  loadTests,
  persistChatTurn,
  saveCustomSkill,
  saveNote,
  saveProfile,
  savePyqSolution,
  saveQuestionsToBank,
  saveTestRecord,
  setGuestUser,
  subscribeFirestoreIssues,
  subscribeTests,
  updateSubtopicStage,
} from '@/lib/storageService';
import { GateRPyqItem } from '@/lib/pyqLoader';
import { runParallelTestGeneration } from '@/lib/testRunner';
import {
  evaluateTestAttempt,
  isKeyPendingQuestion,
  isQuestionCorrect,
} from '@/lib/scoring';
import {
  cleanQuestionHtmlForAi,
  createPendingQuestionFromPyq,
  generateAiRequestId,
} from '@/lib/questionFormat';
import { DEFAULT_SKILLS } from '@/data/defaultSkills';
import { LoginView } from '@/components/LoginView';
import { NavigationShell } from '@/components/NavigationShell';
import { HomeView } from '@/components/HomeView';
import { AiWorkspaceView } from '@/components/AiWorkspaceView';
import { TestsHubView } from '@/components/TestsHubView';
import { VaultView } from '@/components/VaultView';
import {
  ExamArenaSnapshot,
  ExamArenaView,
} from '@/components/ExamArenaView';
import { ReviewReportView } from '@/components/ReviewReportView';
import { PyqSubmittedView } from '@/components/PyqSubmittedView';
import { AvatarPickerModal } from '@/components/AvatarPickerModal';
import {
  AddSkillModal,
  PersonalizationModal,
  SettingsModal,
} from '@/components/SettingsModals';

export default function ApnaNilPage() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [guestUser, setGuestState] = useState<{
    displayName: string;
    email: string;
  } | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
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

  // Chat workspace state
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => `chat-${Date.now()}`
  );
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [pendingAiPrompt, setPendingAiPrompt] = useState<string | null>(null);
  const [pendingSkillId, setPendingSkillId] = useState<string | null>(null);
  const [pendingAiQuestion, setPendingAiQuestion] =
    useState<PendingAiQuestion | null>(null);

  // Exam & Review full-screen modes
  const [examConfig, setExamConfig] = useState<TestConfig | null>(null);
  const [examTestId, setExamTestId] = useState<string | null>(null);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [examHiddenForAi, setExamHiddenForAi] = useState(false);
  const [examSnapshot, setExamSnapshot] = useState<ExamArenaSnapshot | null>(
    null
  );
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [loadedBatches, setLoadedBatches] = useState(0);
  const [totalBatches, setTotalBatches] = useState(1);
  const [submittedConfirmTestId, setSubmittedConfirmTestId] = useState<
    string | null
  >(null);
  const [evaluatingTestIds, setEvaluatingTestIds] = useState<Set<string>>(
    () => new Set()
  );
  const [resultReadyToast, setResultReadyToast] = useState<{
    testId: string;
    title: string;
  } | null>(null);
  const [reviewTestId, setReviewTestId] = useState<string | null>(null);
  const [reviewQuestionIndex, setReviewQuestionIndex] = useState<number>(0);

  // Modals & Firestore error banner
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [personalizationOpen, setPersonalizationOpen] = useState(false);
  const [addSkillOpen, setAddSkillOpen] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [firestoreIssue, setFirestoreIssue] = useState<FirestoreSyncIssue | null>(
    null
  );
  const [testsSubTab, setTestsSubTab] = useState<
    'builder' | 'pyqs' | 'bank' | 'review'
  >('pyqs');

  const abortRef = useRef<AbortController | null>(null);
  const pyqSolutionsRef = useRef<Record<string, PyqSolution>>({});
  const activeEvalIdsRef = useRef<Set<string>>(new Set());
  const uidRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'ai') {
        setActiveTab('ai');
      } else if (tabParam === 'tests') {
        setTestsSubTab('builder');
        setActiveTab('tests');
      } else if (tabParam === 'pyqs') {
        setTestsSubTab('pyqs');
        setActiveTab('tests');
      }
    }
    setGuestState(getGuestUser());
    const unsubIssues = subscribeFirestoreIssues((issue) => setFirestoreIssue(issue));
    const unsubAuth = subscribeAuthState((u) => {
      setFirebaseUser(u);
      setAuthReady(true);
    });
    return () => {
      unsubIssues();
      unsubAuth();
    };
  }, []);

  const isAuthenticated = Boolean(firebaseUser || guestUser);
  const uid = firebaseUser?.uid;
  uidRef.current = uid;
  pyqSolutionsRef.current = pyqSolutions;
  const userLabel =
    firebaseUser?.displayName ||
    firebaseUser?.email ||
    guestUser?.displayName ||
    null;

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    (async () => {
      const [p, syl, t, qb, n, sk, ch, pyqSols] = await Promise.all([
        loadProfile(uid),
        loadSyllabusMastery(uid),
        loadTests(uid),
        loadQuestionBank(uid),
        loadNotes(uid),
        loadSkills(uid),
        loadChatThreads(uid),
        loadPyqSolutions(uid),
      ]);
      if (!active) return;
      setProfile({
        ...p,
        displayName:
          firebaseUser?.displayName || guestUser?.displayName || p.displayName,
        email: firebaseUser?.email || guestUser?.email || p.email,
        userPhotoUrl: p.userPhotoUrl || firebaseUser?.photoURL || undefined,
      });
      setSyllabusMap(syl);
      setTests(t);
      setQuestionBank(qb);
      setNotes(n);
      setSkills(sk);
      setThreads(ch);
      setPyqSolutions(pyqSols);
      pyqSolutionsRef.current = pyqSols;
      if (ch.length > 0) {
        setActiveThreadId(ch[0].id);
        const msgs = await loadChatMessages(ch[0].id, uid);
        if (active) setChatMessages(msgs);
      }

      // Recover any test whose background PYQ evaluation was interrupted before completion
      const pendingAttempts = t.filter(
        (item) => item.evaluationStatus === 'evaluating'
      );
      if (pendingAttempts.length > 0) {
        pendingAttempts.forEach((item) => {
          void startBackgroundEvaluation(item, pyqSols);
        });
      }
    })();

    const unsubTests = subscribeTests(uid, (liveTests) => {
      if (active && activeEvalIdsRef.current.size === 0) setTests(liveTests);
    });

    return () => {
      active = false;
      unsubTests();
    };
  }, [isAuthenticated, uid, firebaseUser, guestUser]);

  const handleGuestContinue = (name: string) => {
    const g = { displayName: name, email: 'local@apnanil.app' };
    setGuestUser(g);
    setGuestState(g);
  };

  const handleSignOut = async () => {
    if (firebaseUser) await signOutUser();
    resetCloudSyncStatus();
    setGuestUser(null);
    setGuestState(null);
    setActiveTab('home');
    setReviewTestId(null);
    setExamConfig(null);
  };

  const handleUpdateProfile = async (next: UserProfile) => {
    setProfile(next);
    await saveProfile(next, uid);
  };

  const solveSinglePyqViaApi = useCallback(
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
        const res = await fetch('/api/ai/solve-pyq', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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

        const updated = await savePyqSolution(
          data.solution,
          uidRef.current
        );
        pyqSolutionsRef.current = updated;
        setPyqSolutions(updated);
        return data.solution;
      } finally {
        window.clearTimeout(timeoutHandle);
      }
    },
    []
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

  const startBackgroundEvaluation = useCallback(
    async (
      attempt: TestAttempt,
      initialCache?: Record<string, PyqSolution>
    ) => {
      if (activeEvalIdsRef.current.has(attempt.id)) return;
      activeEvalIdsRef.current.add(attempt.id);
      setEvaluatingTestIds(new Set(activeEvalIdsRef.current));

      const cacheLookup = initialCache || pyqSolutionsRef.current;
      const workingQuestions = [...attempt.questions];
      const evaluatedSet = new Set<string>(attempt.evaluatedQuestionIds || []);

      // First resolve any cached solutions or non-pending keys instantaneously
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

      let persistChain = Promise.resolve();
      const enqueuePersist = (allDone: boolean) => {
        persistChain = persistChain.then(async () => {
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
            totalToEvaluate: workingQuestions.length,
            evaluatedQuestionIds: Array.from(evaluatedSet),
            createdAt: attempt.createdAt,
          });
          const nextTests = await saveTestRecord(evaluated, uidRef.current);
          setTests(nextTests);
        });
        return persistChain;
      };

      const solveOneWithRetry = async (
        q: Question
      ): Promise<PyqSolution | null> => {
        for (let attemptIdx = 0; attemptIdx < 2; attemptIdx++) {
          try {
            const sol = await solveSinglePyqViaApi({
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
            // Retry once if first call times out or transiently fails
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
                    'Background check timed out for this question — tap **GateOverflow Discussion ↗** below to verify the official key.',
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
        setResultReadyToast({ testId: attempt.id, title: attempt.title });
        window.setTimeout(() => {
          setResultReadyToast((prev) =>
            prev?.testId === attempt.id ? null : prev
          );
        }, 9000);
      } finally {
        activeEvalIdsRef.current.delete(attempt.id);
        setEvaluatingTestIds(new Set(activeEvalIdsRef.current));
      }
    },
    [solveSinglePyqViaApi]
  );

  const handleSolvePyqFromTab = async (
    pyq: GateRPyqItem,
    forceRegenerate = false
  ): Promise<PyqSolution | null> => {
    return solveSinglePyqViaApi({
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
  };

  const handleStartAiTest = async (config: TestConfig) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const newTestId = `test-${Date.now()}`;
    setExamTestId(newTestId);
    setExamConfig(config);
    setExamQuestions([]);
    setExamHiddenForAi(false);
    setExamSnapshot(null);
    setSubmittedConfirmTestId(null);
    setLoadingBatches(true);
    setLoadedBatches(0);
    setTotalBatches(Math.ceil(config.questionCount / 5));

    const generated = await runParallelTestGeneration({
      testConfig: config,
      signal: controller.signal,
      callbacks: {
        onBatchReady: async (allSoFar, done, total, latestBatch) => {
          if (controller.signal.aborted) return;
          setExamQuestions(allSoFar);
          setLoadedBatches(done);
          setTotalBatches(total);
          if (done >= total) setLoadingBatches(false);

          if (latestBatch.length > 0) {
            const updatedBank = await saveQuestionsToBank(latestBatch, uid);
            setQuestionBank(updatedBank);
          }
          await saveTestRecord(
            {
              id: newTestId,
              title: config.title,
              mode: config.mode,
              subject: config.subject,
              topic: config.topic,
              status: 'in_progress',
              score: 0,
              maxScore: allSoFar.reduce((s, q) => s + q.marks, 0) || 10,
              accuracy: 0,
              correctCount: 0,
              attemptedCount: 0,
              totalQuestions: allSoFar.length,
              timeTakenSec: 0,
              dayNumber: profile.sprintDay,
              questions: allSoFar,
              answers: {},
              questionTimes: {},
              markedForReview: [],
              mistakeTags: {},
              createdAt: new Date().toISOString(),
            },
            uid
          );
        },
        onError: () => setLoadingBatches(false),
      },
    });

    if (!controller.signal.aborted && generated.length > 0) {
      setLoadingBatches(false);
    }
  };

  const handleStartPreloadedTest = async (
    config: TestConfig,
    qs: Question[]
  ) => {
    abortRef.current?.abort();
    const newTestId = `test-${Date.now()}`;
    setExamTestId(newTestId);
    setExamConfig(config);
    setExamQuestions(qs);
    setExamHiddenForAi(false);
    setExamSnapshot(null);
    setSubmittedConfirmTestId(null);
    setLoadingBatches(false);
    setLoadedBatches(1);
    setTotalBatches(1);

    const updatedBank = await saveQuestionsToBank(qs, uid);
    setQuestionBank(updatedBank);
  };

  const handleRetakeWrong = (attempt: TestAttempt) => {
    const wrong = attempt.questions.filter(
      (q) => !isQuestionCorrect(q, attempt.answers[q.id])
    );
    if (wrong.length === 0) return;
    handleStartPreloadedTest(
      {
        mode: 'Wrong-Only Retake',
        title: `${attempt.title} • Wrong Retake`,
        subject: attempt.subject,
        topic: 'Mistake Elimination Drill',
        questionCount: wrong.length,
        questionMix: ['MCQ', 'MSQ', 'NAT'],
        durationMinutes: Math.max(5, wrong.length * 3),
      },
      wrong
    );
  };

  const handleSubmitExam = async (result: {
    answers: Record<string, string | string[]>;
    questionTimes: Record<string, number>;
    markedForReview: string[];
    timeTakenSec: number;
  }) => {
    abortRef.current?.abort();
    setLoadingBatches(false);
    if (!examConfig) return;

    const testId = examTestId || `test-${Date.now()}`;
    const resolvedQuestions = examQuestions.map((q) => {
      if (!isKeyPendingQuestion(q)) return q;
      const cached = pyqSolutionsRef.current[q.id];
      return cached ? applyPyqSolutionToQuestion(q, cached) : q;
    });

    const resolvedIds = resolvedQuestions
      .filter((q) => !isKeyPendingQuestion(q))
      .map((q) => q.id);
    const hasPending = resolvedIds.length < resolvedQuestions.length;

    const attempt = evaluateTestAttempt({
      id: testId,
      title: examConfig.title,
      mode: examConfig.mode,
      subject: examConfig.subject,
      topic: examConfig.topic,
      dayNumber: profile.sprintDay,
      timeTakenSec: result.timeTakenSec,
      questions: resolvedQuestions,
      answers: result.answers,
      questionTimes: result.questionTimes,
      markedForReview: result.markedForReview,
      evaluationStatus: hasPending ? 'evaluating' : 'completed',
      evaluatedCount: resolvedIds.length,
      totalToEvaluate: resolvedQuestions.length,
      evaluatedQuestionIds: resolvedIds,
    });

    const updatedTests = await saveTestRecord(attempt, uid);
    setTests(updatedTests);
    setExamConfig(null);
    setExamHiddenForAi(false);
    setExamSnapshot(null);

    if (hasPending) {
      // Non-blocking submit confirmation + background evaluation
      setReviewTestId(null);
      setSubmittedConfirmTestId(attempt.id);
      void startBackgroundEvaluation(attempt);
    } else {
      setReviewQuestionIndex(0);
      setReviewTestId(attempt.id);
    }

    const today = new Date().toISOString().slice(0, 10);
    if (profile.lastActiveDate !== today) {
      handleUpdateProfile({
        ...profile,
        streakCount: profile.streakCount + 1,
        lastActiveDate: today,
      });
    }
  };

  const handleTagMistake = async (qId: string, category: MistakeCategory) => {
    const target = tests.find((t) => t.id === reviewTestId);
    if (!target) return;
    const updatedAttempt: TestAttempt = {
      ...target,
      mistakeTags: { ...(target.mistakeTags || {}), [qId]: category },
      updatedAt: new Date().toISOString(),
    };
    const nextTests = await saveTestRecord(updatedAttempt, uid);
    setTests(nextTests);

    const taggedQuestion = target.questions.find((q) => q.id === qId);
    if (
      taggedQuestion &&
      (category === 'Conceptual' || category === 'Calculation') &&
      !profile.weakSubjects.includes(taggedQuestion.subject)
    ) {
      handleUpdateProfile({
        ...profile,
        weakSubjects: [taggedQuestion.subject, ...profile.weakSubjects].slice(0, 12),
      });
    }
  };

  const handleAskInAi = (prompt: string, skillId?: string) => {
    setReviewTestId(null);
    setSubmittedConfirmTestId(null);
    setPendingAiPrompt(prompt);
    if (skillId) setPendingSkillId(skillId);
    setActiveTab('ai');
  };

  const handleOpenQuestionInAi = (pending: PendingAiQuestion) => {
    setReviewTestId(null);
    setSubmittedConfirmTestId(null);
    setPendingAiQuestion(pending);
    setActiveTab('ai');
  };

  const handleReturnFromAi = (target: AiReturnTarget) => {
    if (target.resumeExam && examConfig) {
      setExamHiddenForAi(false);
      return;
    }
    if (target.reviewTestId) {
      setReviewQuestionIndex(target.questionIndex ?? 0);
      setReviewTestId(target.reviewTestId);
      setActiveTab(target.tab);
      return;
    }
    if (target.pyqId) {
      setTestsSubTab('pyqs');
      setActiveTab('tests');
      return;
    }
    setActiveTab(target.tab);
  };

  const weeklyAccuracy = DEFAULT_WEEKLY_ACCURACY.map((pt, i) =>
    i === DEFAULT_WEEKLY_ACCURACY.length - 1 && tests[0]
      ? { ...pt, accuracy: tests[0].accuracy }
      : pt
  );

  if (!authReady) {
    return (
      <div className="min-h-dvh app-bg flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-[#3A42F8] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginView onGuestContinue={handleGuestContinue} />;
  }

  const submittedAttempt = submittedConfirmTestId
    ? tests.find((t) => t.id === submittedConfirmTestId) || null
    : null;

  if (submittedAttempt) {
    return (
      <PyqSubmittedView
        attempt={submittedAttempt}
        onGoBack={() => {
          setSubmittedConfirmTestId(null);
          setTestsSubTab('pyqs');
          setActiveTab('tests');
        }}
        onOpenReviewSection={() => {
          setSubmittedConfirmTestId(null);
          setTestsSubTab('review');
          setActiveTab('tests');
        }}
      />
    );
  }

  if (examConfig && !examHiddenForAi) {
    return (
      <ExamArenaView
        config={examConfig}
        questions={examQuestions}
        totalTargetCount={examConfig.questionCount}
        loadingBatches={loadingBatches}
        loadedBatches={loadedBatches}
        totalBatches={totalBatches}
        initialSnapshot={examSnapshot}
        onExit={() => {
          abortRef.current?.abort();
          setLoadingBatches(false);
          setExamHiddenForAi(false);
          setExamSnapshot(null);
          setExamConfig(null);
        }}
        onAskApnaNilQuestion={(q, qIndex, userAns, snapshot) => {
          setExamSnapshot(snapshot);
          setExamHiddenForAi(true);
          handleOpenQuestionInAi({
            requestId: generateAiRequestId(),
            source: 'test',
            subject: q.subject,
            topic: q.topic,
            year: q.year,
            questionType: q.type,
            questionText: cleanQuestionHtmlForAi(q.question),
            options: q.options?.map(cleanQuestionHtmlForAi),
            userAnswer: userAns,
            returnTarget: {
              tab: activeTab,
              resumeExam: true,
              questionIndex: qIndex,
            },
          });
        }}
        onSubmitTest={handleSubmitExam}
      />
    );
  }

  const activeReviewAttempt = reviewTestId
    ? tests.find((t) => t.id === reviewTestId) || null
    : null;

  return (
    <div className="min-h-dvh app-bg md:pl-[84px] max-w-full overflow-x-hidden">
      <NavigationShell
        activeTab={activeTab}
        avatarUrl={profile.avatarUrl}
        onSelectTab={(tab) => {
          setReviewTestId(null);
          setSubmittedConfirmTestId(null);
          setActiveTab(tab);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
      />

      <main className="max-w-[900px] mx-auto px-4 pt-[max(0.5rem,env(safe-area-inset-top))] min-w-0">
        {resultReadyToast && (
          <div className="mb-3 rounded-[18px] bg-[#0B0B0F] text-white px-4 py-2.5 flex items-center justify-between gap-2.5 shadow-pill text-[12px]">
            <button
              type="button"
              onClick={() => {
                const targetId = resultReadyToast.testId;
                setResultReadyToast(null);
                setReviewQuestionIndex(0);
                setReviewTestId(targetId);
              }}
              className="flex items-center gap-2 font-bold text-left min-w-0 flex-1"
            >
              <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" />
              <span className="truncate">
                PYQ Test Result Ready — View Review →
              </span>
            </button>
            <button
              type="button"
              onClick={() => setResultReadyToast(null)}
              aria-label="Dismiss result notification"
              className="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {firestoreIssue && (
          <div className="mb-3 rounded-[18px] bg-[#FCECF4] border border-[#EA36A5]/30 px-4 py-2.5 flex items-center justify-between gap-3 text-[12px] text-[#9F1764] font-medium">
            <span>{firestoreIssue.message}</span>
            <button
              type="button"
              onClick={() => clearFirestoreIssue()}
              className="px-2.5 py-1 rounded-full bg-white/80 text-[11px] font-bold shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeReviewAttempt ? (
          <ReviewReportView
            attempt={activeReviewAttempt}
            avatarUrl={profile.avatarUrl}
            initialQuestionIndex={reviewQuestionIndex}
            isEvaluatingActively={evaluatingTestIds.has(activeReviewAttempt.id)}
            onBack={() => setReviewTestId(null)}
            onTagMistake={handleTagMistake}
            onRetakeWrong={handleRetakeWrong}
            onResumeEvaluation={(att) => void startBackgroundEvaluation(att)}
            onBookmarkQuestion={async (q) => {
              const updated = await saveQuestionsToBank([q], uid);
              setQuestionBank(updated);
            }}
            onAskApnaNil={(q, userAns, questionIndex) => {
              handleOpenQuestionInAi({
                requestId: generateAiRequestId(),
                source: 'review',
                subject: q.subject,
                topic: q.topic,
                year: q.year,
                questionType: q.type,
                questionText: cleanQuestionHtmlForAi(q.question),
                options: q.options?.map(cleanQuestionHtmlForAi),
                userAnswer: userAns,
                correctAnswer: q.correctAnswer,
                returnTarget: {
                  tab: activeTab,
                  reviewTestId: activeReviewAttempt.id,
                  questionIndex,
                },
              });
            }}
          />
        ) : activeTab === 'home' ? (
          <HomeView
            profile={profile}
            googlePhotoUrl={firebaseUser?.photoURL}
            tests={tests}
            syllabusMap={syllabusMap}
            weeklyAccuracy={weeklyAccuracy}
            onUpdateStage={async (subId, subName, topic, stage) => {
              const next = await updateSubtopicStage(
                subId,
                subName,
                topic,
                stage,
                syllabusMap,
                uid
              );
              setSyllabusMap(next);
            }}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
            onOpenPersonalization={() => setPersonalizationOpen(true)}
            onLaunchDailyTest={() => {
              setTestsSubTab('builder');
              handleStartAiTest({
                mode: 'Subject-Wise',
                title: `Daily Sprint: ${profile.focusSubject}`,
                subject: profile.weakSubjects[0] || 'Operating Systems',
                topic: 'All Topics (High-Yield Mix)',
                difficulty: 'GATE Standard',
                questionCount: 15,
                questionMix: ['MCQ', 'MSQ', 'NAT'],
                durationMinutes: 45,
              });
            }}
            onResumeMistakes={() => {
              const withWrong = tests.find((t) =>
                t.questions.some((q) => !isQuestionCorrect(q, t.answers[q.id]))
              );
              if (withWrong) handleRetakeWrong(withWrong);
              else {
                setTestsSubTab('pyqs');
                setActiveTab('tests');
              }
            }}
            onAskTopicInAi={(prompt) => handleAskInAi(prompt, 'air10-academy')}
            onStartSubjectTest={(subName) => {
              setTestsSubTab('builder');
              handleStartAiTest({
                mode: 'Subject-Wise',
                title: `${subName} Test (25Q)`,
                subject: subName,
                topic: 'All Topics (High-Yield Mix)',
                difficulty: 'GATE Standard',
                questionCount: 25,
                questionMix: ['MCQ', 'MSQ', 'NAT'],
                durationMinutes: 75,
              });
            }}
          />
        ) : activeTab === 'ai' ? (
          <AiWorkspaceView
            profile={profile}
            skills={skills}
            threads={threads}
            activeThreadId={activeThreadId}
            messages={chatMessages}
            pendingPrompt={pendingAiPrompt}
            pendingSkillId={pendingSkillId}
            pendingQuestion={pendingAiQuestion}
            onClearPending={() => {
              setPendingAiPrompt(null);
              setPendingSkillId(null);
            }}
            onClearPendingQuestion={() => setPendingAiQuestion(null)}
            onReturnFromAi={handleReturnFromAi}
            onSelectThread={async (id) => {
              setActiveThreadId(id);
              const msgs = await loadChatMessages(id, uid);
              setChatMessages(msgs);
            }}
            onNewThread={() => {
              const id = `chat-${Date.now()}`;
              setActiveThreadId(id);
              setChatMessages([]);
            }}
            onPersistTurn={async ({
              thread,
              newMessages,
              allMessages,
              activateThread,
            }) => {
              if (activateThread) {
                setActiveThreadId(thread.id);
              }
              setChatMessages(allMessages);
              const nextThreads = await persistChatTurn({
                thread,
                newMessages,
                allMessages,
                uid,
              });
              setThreads(nextThreads);
            }}
            onUpdateProfile={handleUpdateProfile}
            onSaveNote={async (note) => {
              const next = await saveNote(note, uid);
              setNotes(next);
            }}
            onGenerateTopicTest={(topicHint) =>
              handleStartAiTest({
                mode: 'Topic-Wise',
                title: `Quick 5Q Drill: ${topicHint}`,
                subject: topicHint.split('•')[0]?.trim() || 'Operating Systems',
                topic: topicHint,
                difficulty: 'GATE Standard',
                questionCount: 5,
                questionMix: ['MCQ', 'MSQ', 'NAT'],
                durationMinutes: 15,
              })
            }
            onOpenAddSkill={() => setAddSkillOpen(true)}
            onOpenPersonalization={() => setPersonalizationOpen(true)}
            onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
          />
        ) : activeTab === 'tests' ? (
          <TestsHubView
            questionBank={questionBank}
            tests={tests}
            evaluatingTestIds={evaluatingTestIds}
            pyqSolutions={pyqSolutions}
            initialSubTab={testsSubTab}
            onStartAiTest={handleStartAiTest}
            onStartPreloadedTest={handleStartPreloadedTest}
            onAskPyqInAi={(pyq, cachedAnswer) => {
              handleOpenQuestionInAi(
                createPendingQuestionFromPyq(
                  pyq,
                  { tab: 'tests', pyqId: pyq.id },
                  cachedAnswer
                )
              );
            }}
            onBookmarkPyq={async (q) => {
              const updated = await saveQuestionsToBank([{ ...q, bookmarked: true }], uid);
              setQuestionBank(updated);
            }}
            onSolvePyq={handleSolvePyqFromTab}
            onSaveNote={async (note) => {
              const next = await saveNote(note, uid);
              setNotes(next);
            }}
            onOpenReview={(id) => {
              setReviewQuestionIndex(0);
              setReviewTestId(id);
            }}
            onRetakeWrong={handleRetakeWrong}
            onResumeEvaluation={(att) => void startBackgroundEvaluation(att)}
          />
        ) : (
          <VaultView
            tests={tests}
            evaluatingTestIds={evaluatingTestIds}
            questionBank={questionBank}
            notes={notes}
            skills={skills}
            onOpenReview={(id) => {
              setReviewQuestionIndex(0);
              setReviewTestId(id);
            }}
            onRetakeWrong={handleRetakeWrong}
            onResumeEvaluation={(att) => void startBackgroundEvaluation(att)}
            onDeleteNote={async (noteId) => {
              const next = await deleteNote(noteId, uid);
              setNotes(next);
            }}
            onOpenAddSkill={() => setAddSkillOpen(true)}
            onDeleteSkill={async (id) => {
              const next = await deleteCustomSkill(id, uid);
              setSkills(next);
            }}
            onUseSkillInAi={(skillId) => {
              setPendingSkillId(skillId);
              setActiveTab('ai');
            }}
            onAskQuestionInAi={(q) =>
              handleOpenQuestionInAi({
                requestId: generateAiRequestId(),
                source: q.source === 'VERIFIED_PYQ' ? 'pyq' : 'review',
                subject: q.subject,
                topic: q.topic,
                year: q.year,
                questionType: q.type,
                questionText: cleanQuestionHtmlForAi(q.question),
                options: q.options?.map(cleanQuestionHtmlForAi),
                correctAnswer: q.correctAnswer,
                returnTarget: { tab: 'vault' },
              })
            }
          />
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        profile={profile}
        userLabel={userLabel}
        onClose={() => setSettingsOpen(false)}
        onUpdateProfile={handleUpdateProfile}
        onOpenPersonalization={() => setPersonalizationOpen(true)}
        onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
        onSignOut={handleSignOut}
      />

      <PersonalizationModal
        open={personalizationOpen}
        profile={profile}
        onClose={() => setPersonalizationOpen(false)}
        onSave={handleUpdateProfile}
      />

      <AvatarPickerModal
        open={avatarPickerOpen}
        profile={profile}
        googlePhotoUrl={firebaseUser?.photoURL}
        onClose={() => setAvatarPickerOpen(false)}
        onSaveProfile={handleUpdateProfile}
      />

      <AddSkillModal
        open={addSkillOpen}
        onClose={() => setAddSkillOpen(false)}
        onAddSkill={async (sk) => {
          const next = await saveCustomSkill(sk, uid);
          setSkills(next);
        }}
      />
    </div>
  );
}
