'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import {
  AiReturnTarget,
  AppTab,
  InstinctDrillCard,
  PendingAiQuestion,
  Question,
  TestAttempt,
} from '@/types';
import { computeWeeklyAccuracy } from '@/lib/storageService';
import { installAiChatMemoryBridge } from '@/lib/aiMemoryClient';
import { GateRPyqItem } from '@/lib/pyqLoader';
import { isKeyPendingQuestion, isQuestionCorrect } from '@/lib/scoring';
import {
  cleanQuestionHtmlForAi,
  createPendingQuestionFromPyq,
  generateAiRequestId,
} from '@/lib/questionFormat';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
import { useScheduledTasks } from '@/context/ScheduledTasksContext';
import { ApnaNilLogo } from '@/components/ApnaNilLogo';
import { LoginView } from '@/components/LoginView';
import { NavigationShell } from '@/components/NavigationShell';
import { HomeView } from '@/components/HomeView';
import { AiWorkspaceView } from '@/components/AiWorkspaceView';
import { TestsView } from '@/components/TestsView';
import { PyqsView } from '@/components/PyqsView';
import { VaultView } from '@/components/VaultView';
import {
  ExamArenaSnapshot,
  ExamArenaView,
} from '@/components/ExamArenaView';
import { ReviewReportView } from '@/components/ReviewReportView';
import { PyqSubmittedView } from '@/components/PyqSubmittedView';
import { InstinctDrillView } from '@/components/InstinctDrillView';
import { AvatarPickerModal } from '@/components/AvatarPickerModal';
import {
  AddSkillModal,
  PersonalizationModal,
  SettingsModal,
} from '@/components/SettingsModals';
import {
  QuickGuideDrillKind,
  QuickGuideSheet,
  QuickGuideTarget,
} from '@/components/QuickGuideSheet';
import { GlobalActivityBar } from '@/components/GlobalActivityBar';
import { ScheduledTaskReaderSheet } from '@/components/ScheduledTaskReaderSheet';
import { ScheduledTasksSheet } from '@/components/ScheduledTasksSheet';

export default function ApnaNilPage() {
  const {
    activeReaderTask,
    closeTaskReader,
    drawerOpen,
    closeTasksDrawer,
  } = useScheduledTasks();
  const {
    firebaseUser,
    authLoading,
    dataLoading,
    profile,
    syllabusMap,
    tests,
    questionBank,
    notes,
    skills,
    pyqSolutions,
    firestoreIssue,
    jobs,
    evaluatingTestIds,
    examConfig,
    examTestId,
    examQuestions,
    setExamConfig,
    setExamTestId,
    setExamQuestions,
    handleSignOut,
    updateUserProfile,
    updateStage,
    saveAndUpdateNote,
    removeNote,
    addSkill,
    removeSkill,
    bookmarkQuestion,
    startTestGenerationJob,
    startPreloadedTest,
    openGeneratedTestNow,
    resumeInProgressAttempt,
    saveInProgressExam,
    submitExamAttempt,
    startPyqEvaluationJob,
    tagTestMistake,
    updateTestAttempt,
    resetAllProgress,
  } = useBackgroundJobs();

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [testsSubTab, setTestsSubTab] = useState<
    'create' | 'in_progress' | 'past' | 'bank' | 'review'
  >('create');

  // Chat workspace handoff states
  const [pendingAiPrompt, setPendingAiPrompt] = useState<string | null>(null);
  const [pendingSkillId, setPendingSkillId] = useState<string | null>(null);
  const [pendingAiQuestion, setPendingAiQuestion] =
    useState<PendingAiQuestion | null>(null);

  // Exam & Review UI states
  const [examHiddenForAi, setExamHiddenForAi] = useState(false);
  const [examSnapshot, setExamSnapshot] = useState<ExamArenaSnapshot | null>(
    null
  );
  const [submittedConfirmTestId, setSubmittedConfirmTestId] = useState<
    string | null
  >(null);
  const [reviewTestId, setReviewTestId] = useState<string | null>(null);
  const [reviewQuestionIndex, setReviewQuestionIndex] = useState<number>(0);
  const [instinctSession, setInstinctSession] = useState<{
    runId: number;
    subjectLabel: string;
    sourceKind: 'gater_pyqs' | 'ai_iitm';
    cards: InstinctDrillCard[];
  } | null>(null);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [personalizationOpen, setPersonalizationOpen] = useState(false);
  const [addSkillOpen, setAddSkillOpen] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [quickGuideOpen, setQuickGuideOpen] = useState(false);
  const [pendingDrillKind, setPendingDrillKind] =
    useState<QuickGuideDrillKind | null>(null);

  useEffect(() => {
    return installAiChatMemoryBridge();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    if (tabParam === 'ai') setActiveTab('ai');
    else if (tabParam === 'tests') {
      setTestsSubTab('create');
      setActiveTab('tests');
    } else if (tabParam === 'pyqs') {
      setActiveTab('pyqs');
    } else if (tabParam === 'vault') {
      setActiveTab('vault');
    }
  }, []);

  // Reset transient UI state on logout
  useEffect(() => {
    if (!firebaseUser) {
      setExamSnapshot(null);
      setSubmittedConfirmTestId(null);
      setReviewTestId(null);
      setExamHiddenForAi(false);
    }
  }, [firebaseUser]);

  const handleClearPending = useCallback(() => {
    setPendingAiPrompt(null);
    setPendingSkillId(null);
  }, []);

  const handleClearPendingQuestion = useCallback(() => {
    setPendingAiQuestion(null);
  }, []);

  const handleReturnFromAi = useCallback((target: AiReturnTarget) => {
    if (target.reviewTestId) {
      setReviewQuestionIndex(target.questionIndex ?? 0);
      setReviewTestId(target.reviewTestId);
      setActiveTab(target.tab);
    } else if (target.resumeExam) {
      setExamHiddenForAi(false);
    } else {
      setActiveTab(target.tab);
    }
  }, []);

  const openQuestionInAiFromReview = (
    question: Question,
    userAnswer: string | string[] | undefined,
    questionIndex: number
  ) => {
    setPendingAiQuestion({
      requestId: generateAiRequestId(),
      source: 'review',
      subject: question.subject,
      topic: question.topic,
      year: question.year,
      questionType: question.type,
      questionText: cleanQuestionHtmlForAi(question.question),
      options: question.options?.map((o) => cleanQuestionHtmlForAi(o)),
      userAnswer,
      correctAnswer: isKeyPendingQuestion(question)
        ? undefined
        : question.correctAnswer,
      returnTarget: {
        tab: 'tests',
        reviewTestId: reviewTestId || undefined,
        questionIndex,
      },
    });
    setReviewTestId(null);
    setActiveTab('ai');
  };

  const openQuestionInAiFromExam = (
    question: Question,
    index: number,
    userAnswer: string | string[] | undefined,
    snapshot: ExamArenaSnapshot
  ) => {
    setExamSnapshot(snapshot);
    setPendingAiQuestion({
      requestId: generateAiRequestId(),
      source: 'test',
      subject: question.subject,
      topic: question.topic,
      year: question.year,
      questionType: question.type,
      questionText: cleanQuestionHtmlForAi(question.question),
      options: question.options?.map((o) => cleanQuestionHtmlForAi(o)),
      userAnswer,
      returnTarget: {
        tab: 'tests',
        questionIndex: index,
        resumeExam: true,
      },
    });
    setExamHiddenForAi(true);
    setActiveTab('ai');
  };

  const openPyqInAi = (pyq: GateRPyqItem, cachedAnswer?: string) => {
    setPendingAiQuestion(
      createPendingQuestionFromPyq(
        pyq,
        { tab: 'pyqs', pyqId: pyq.id },
        cachedAnswer
      )
    );
    setActiveTab('ai');
  };

  const openVaultQuestionInAi = (question: Question) => {
    setPendingAiQuestion({
      requestId: generateAiRequestId(),
      source: question.source === 'VERIFIED_PYQ' ? 'pyq' : 'test',
      subject: question.subject,
      topic: question.topic,
      year: question.year,
      questionType: question.type,
      questionText: cleanQuestionHtmlForAi(question.question),
      options: question.options?.map((o) => cleanQuestionHtmlForAi(o)),
      correctAnswer: isKeyPendingQuestion(question)
        ? undefined
        : question.correctAnswer,
      returnTarget: { tab: 'vault' },
    });
    setActiveTab('ai');
  };

  const handleRetakeWrong = async (attempt: TestAttempt) => {
    const wrong = attempt.questions.filter(
      (q) => !isKeyPendingQuestion(q) && !isQuestionCorrect(q, attempt.answers[q.id])
    );
    if (wrong.length === 0) return;
    setReviewTestId(null);
    setExamSnapshot(null);
    setExamHiddenForAi(false);
    await startPreloadedTest(
      {
        mode: 'Wrong-Only Retake',
        title: `Retake Wrong (${wrong.length}Q)`,
        subject: attempt.subject,
        topic: 'Mistakes Drill',
        questionCount: wrong.length,
        questionMix: ['MCQ', 'MSQ', 'NAT'],
        durationMinutes: Math.max(5, wrong.length * 3),
      },
      wrong
    );
  };

  /* ---------------------------------------------------------------------- */
  /* 1. Strict Splash Loader & Zero-Guest Auth Gate                         */
  /* ---------------------------------------------------------------------- */
  if (authLoading) {
    return (
      <div className="min-h-dvh app-bg flex flex-col items-center justify-center px-5">
        <div className="swiss-card px-8 py-7 flex flex-col items-center text-center space-y-3">
          <ApnaNilLogo size={64} />
          <div>
            <h1 className="text-[20px] font-extrabold tracking-tight text-[#0E0E12]">
              ApnaNil
            </h1>
            <p className="text-[12px] text-[#84889C] flex items-center justify-center gap-1.5 mt-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3A42F8]" />
              Verifying session...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginView />;
  }

  /* ---------------------------------------------------------------------- */
  /* 2. Full-Screen Post-Submit Confirmation & CBT Exam & Review Overlays   */
  /* ---------------------------------------------------------------------- */
  if (submittedConfirmTestId && !examConfig) {
    const submittedAttempt = tests.find((t) => t.id === submittedConfirmTestId);
    if (submittedAttempt) {
      return (
        <PyqSubmittedView
          attempt={submittedAttempt}
          onGoBack={() => {
            setSubmittedConfirmTestId(null);
            setTestsSubTab('review');
            setActiveTab('tests');
          }}
          onOpenReviewSection={() => {
            setSubmittedConfirmTestId(null);
            setReviewQuestionIndex(0);
            setReviewTestId(submittedAttempt.id);
          }}
        />
      );
    }
  }

  if (examConfig && !examHiddenForAi) {
    const activeGenJob = jobs.find(
      (j) =>
        j.type === 'test_generation' &&
        j.status === 'running' &&
        j.resultId === examTestId
    );
    const chunkSz =
      examConfig.eliteMode && examConfig.eliteMode !== 'standard' ? 1 : 3;
    const totalBatches = Math.max(1, Math.ceil(examConfig.questionCount / chunkSz));
    const loadedBatches = Math.min(
      totalBatches,
      Math.ceil(examQuestions.length / chunkSz)
    );

    return (
      <ExamArenaView
        config={examConfig}
        questions={examQuestions}
        totalTargetCount={examConfig.questionCount}
        loadingBatches={Boolean(activeGenJob)}
        loadedBatches={loadedBatches}
        totalBatches={totalBatches}
        initialSnapshot={examSnapshot}
        onExit={() => {
          // Run generation/test in background without aborting jobs
          setExamConfig(null);
          setExamTestId(null);
          setExamQuestions([]);
          setExamSnapshot(null);
          setActiveTab('tests');
        }}
        onSaveAndExit={async (snap) => {
          const totalDuration = Math.max(60, examConfig.durationMinutes * 60);
          const taken = examConfig.untimed
            ? snap.elapsedUntimedSec
            : Math.max(0, totalDuration - snap.remainingSec);
          await saveInProgressExam({
            answers: snap.answers,
            questionTimes: snap.questionTimes,
            markedForReview: snap.markedIds,
            currentIndex: snap.currentIndex,
            remainingSec: snap.remainingSec,
            timeTakenSec: taken,
            silent: false,
          });
          setExamSnapshot(null);
          setActiveTab('tests');
          setTestsSubTab('in_progress');
        }}
        onAutoSaveSnapshot={(snap) => {
          const totalDuration = Math.max(60, examConfig.durationMinutes * 60);
          const taken = examConfig.untimed
            ? snap.elapsedUntimedSec
            : Math.max(0, totalDuration - snap.remainingSec);
          void saveInProgressExam({
            answers: snap.answers,
            questionTimes: snap.questionTimes,
            markedForReview: snap.markedIds,
            currentIndex: snap.currentIndex,
            remainingSec: snap.remainingSec,
            timeTakenSec: taken,
            silent: true,
          });
        }}
        onAskApnaNilQuestion={openQuestionInAiFromExam}
        onSubmitTest={async (res) => {
          const outcome = await submitExamAttempt(res);
          setExamSnapshot(null);
          if (!outcome) return;
          if (outcome.hasPending) {
            setSubmittedConfirmTestId(outcome.evaluated.id);
          } else {
            setReviewQuestionIndex(0);
            setReviewTestId(outcome.evaluated.id);
          }
        }}
      />
    );
  }

  if (instinctSession) {
    return (
      <InstinctDrillView
        key={instinctSession.runId}
        uid={firebaseUser.uid}
        subjectLabel={instinctSession.subjectLabel}
        sourceKind={instinctSession.sourceKind}
        cards={instinctSession.cards}
        onClose={() => {
          setInstinctSession(null);
          setTestsSubTab('create');
          setActiveTab('tests');
        }}
        onRestartDrill={() => {
          setInstinctSession(null);
          setTestsSubTab('create');
          setActiveTab('tests');
        }}
      />
    );
  }

  const activeReviewAttempt = reviewTestId
    ? tests.find((t) => t.id === reviewTestId) || null
    : null;

  if (activeReviewAttempt) {
    return (
      <div className="min-h-dvh app-bg">
        <div className="max-w-[760px] mx-auto px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <GlobalActivityBar
            activeTab={activeTab}
            reviewTestId={reviewTestId}
            examTestId={examTestId}
            onNavigateTab={(tab, opts) => {
              setReviewTestId(null);
              if (opts?.testsSubTab) setTestsSubTab(opts.testsSubTab);
              setActiveTab(tab);
            }}
            onOpenReview={(tid) => {
              setReviewQuestionIndex(0);
              setReviewTestId(tid);
            }}
          />
          <ReviewReportView
            uid={firebaseUser.uid}
            attempt={activeReviewAttempt}
            avatarUrl={profile.avatarUrl}
            initialQuestionIndex={reviewQuestionIndex}
            isEvaluatingActively={evaluatingTestIds.has(activeReviewAttempt.id)}
            onBack={() => setReviewTestId(null)}
            onTagMistake={(qId, cat) =>
              tagTestMistake(activeReviewAttempt.id, qId, cat)
            }
            onUpdateAttempt={updateTestAttempt}
            onAskApnaNil={openQuestionInAiFromReview}
            onRetakeWrong={handleRetakeWrong}
            onBookmarkQuestion={bookmarkQuestion}
            onResumeEvaluation={(att) =>
              startPyqEvaluationJob(att, pyqSolutions)
            }
          />
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* 3. Authenticated 5-Tab Shell + Global Top Live Activity Bar            */
  /* ---------------------------------------------------------------------- */
  const weeklyAccuracy = computeWeeklyAccuracy(tests);
  const userLabel =
    firebaseUser.displayName || firebaseUser.email || 'GATE Aspirant';
  const isAiTab = activeTab === 'ai';

  return (
    <div
      className={
        isAiTab
          ? 'h-dvh flex flex-col app-bg md:pl-[84px] overflow-hidden'
          : 'min-h-dvh app-bg md:pl-[84px]'
      }
    >
      <NavigationShell
        activeTab={activeTab}
        onSelectTab={(t) => {
          if (t === 'tests') setTestsSubTab('create');
          setActiveTab(t);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
      />

      <main
        className={
          isAiTab
            ? 'flex-1 min-h-0 flex flex-col w-full max-w-[780px] mx-auto pt-[max(0.5rem,env(safe-area-inset-top))] min-w-0'
            : 'max-w-[780px] mx-auto px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-28 md:pb-10 min-w-0'
        }
      >
        <div className={isAiTab ? 'shrink-0 px-4' : ''}>
          <GlobalActivityBar
            activeTab={activeTab}
            reviewTestId={reviewTestId}
            examTestId={examTestId}
            onNavigateTab={(tab, opts) => {
              if (opts?.testsSubTab) setTestsSubTab(opts.testsSubTab);
              setActiveTab(tab);
            }}
            onOpenReview={(tid) => {
              setReviewQuestionIndex(0);
              setReviewTestId(tid);
            }}
          />

          {/* Cloud / Server Sync Issue Banner (never hangs) */}
          {firestoreIssue && (
            <div className="mb-3 rounded-[18px] bg-[#FCECF4] border border-[#EA36A5]/25 px-4 py-2.5 text-[12px] text-[#9F1764] font-medium">
              {firestoreIssue.message}
            </div>
          )}

          {dataLoading && tests.length === 0 && (
            <div className="mb-3 rounded-[18px] bg-white/80 border border-black/[0.04] px-3.5 py-2 flex items-center gap-2 text-[12px] text-[#84889C]">
              <Sparkles className="w-3.5 h-3.5 text-[#3A42F8] animate-pulse" />
              Syncing real-time progress...
            </div>
          )}
        </div>

        {activeTab === 'home' && (
          <HomeView
            uid={firebaseUser.uid}
            profile={profile}
            googlePhotoUrl={firebaseUser.photoURL}
            tests={tests}
            notes={notes}
            pyqSolutions={pyqSolutions}
            syllabusMap={syllabusMap}
            weeklyAccuracy={weeklyAccuracy}
            onUpdateStage={updateStage}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
            onOpenPersonalization={() => setPersonalizationOpen(true)}
            onOpenQuickGuide={() => setQuickGuideOpen(true)}
            onOpenFixMistakes={() => {
              setTestsSubTab('create');
              setPendingDrillKind('cure_traps');
              setActiveTab('tests');
            }}
            onResumeTest={(tid) => {
              const found = tests.find((t) => t.id === tid);
              if (found) void resumeInProgressAttempt(found);
            }}
            onLaunchDailyTest={() => {
              const targetSub =
                profile.focusSubject &&
                profile.focusSubject !== 'Choose Focus'
                  ? profile.focusSubject
                  : 'Operating Systems';
              void startTestGenerationJob(
                {
                  mode: 'Subject-Wise',
                  title: `Day ${profile.sprintDay} Test • ${targetSub}`,
                  subject: targetSub,
                  topic: 'High-Yield GATE Core',
                  difficulty: 'GATE Standard',
                  questionCount: 5,
                  questionMix: ['MCQ', 'MSQ', 'NAT'],
                  durationMinutes: 15,
                },
                { openArena: true }
              );
            }}
            onResumeMistakes={() => {
              setTestsSubTab('review');
              setActiveTab('tests');
            }}
            onAskTopicInAi={(topicPrompt) => {
              setPendingAiPrompt(topicPrompt);
              setPendingSkillId('air10-academy');
              setActiveTab('ai');
            }}
            onStartSubjectTest={(subjectName) => {
              void startTestGenerationJob(
                {
                  mode: 'Subject-Wise',
                  title: `${subjectName} (15Q)`,
                  subject: subjectName,
                  topic: 'All Subtopics Mixed',
                  difficulty: 'GATE Standard',
                  questionCount: 15,
                  questionMix: ['MCQ', 'MSQ', 'NAT'],
                  durationMinutes: 45,
                },
                { openArena: true }
              );
            }}
          />
        )}

        {activeTab === 'tests' && (
          <TestsView
            initialSubTab={testsSubTab}
            externalDrillKind={pendingDrillKind}
            onConsumeExternalDrillKind={() => setPendingDrillKind(null)}
            onOpenReview={(tid) => {
              setReviewQuestionIndex(0);
              setReviewTestId(tid);
            }}
            onRetakeWrong={handleRetakeWrong}
            onLaunchInstinctDrill={(cfg) =>
              setInstinctSession({
                runId: Date.now(),
                subjectLabel: cfg.subjectLabel,
                sourceKind: cfg.sourceKind,
                cards: cfg.cards,
              })
            }
          />
        )}

        {activeTab === 'pyqs' && (
          <PyqsView
            onAskPyqInAi={openPyqInAi}
            onAskMutatedInAi={(mutQ, userAns) => {
              setPendingAiQuestion({
                requestId: generateAiRequestId(),
                source: 'test',
                subject: mutQ.subject,
                topic: mutQ.topic,
                questionType: mutQ.type,
                questionText: cleanQuestionHtmlForAi(mutQ.question),
                options: mutQ.options?.map((o) => cleanQuestionHtmlForAi(o)),
                userAnswer: userAns,
                correctAnswer: mutQ.correctAnswer,
                returnTarget: { tab: 'pyqs' },
              });
              setActiveTab('ai');
            }}
            onStartTimedPyqTest={async (slice, subjectLabel, yearLabel) => {
              await startPreloadedTest(
                {
                  mode: 'Verified PYQ Test',
                  title:
                    subjectLabel === 'Mixed PYQs'
                      ? `GATE PYQ Timed Test (${slice.length}Q)`
                      : `${subjectLabel} PYQs (${slice.length}Q)`,
                  subject: subjectLabel,
                  topic: yearLabel,
                  questionCount: slice.length,
                  questionMix: ['MCQ', 'MSQ', 'NAT'],
                  durationMinutes: Math.max(5, slice.length * 3),
                },
                slice
              );
            }}
          />
        )}

        {activeTab === 'ai' && (
          <AiWorkspaceView
            pendingPrompt={pendingAiPrompt}
            pendingSkillId={pendingSkillId}
            pendingQuestion={pendingAiQuestion}
            onClearPending={handleClearPending}
            onClearPendingQuestion={handleClearPendingQuestion}
            onReturnFromAi={handleReturnFromAi}
            onGenerateTopicTest={(topicHint) => {
              void startTestGenerationJob(
                {
                  mode: 'Topic-Wise',
                  title: `5-Q Topic Drill`,
                  subject:
                    profile.focusSubject !== 'Choose Focus'
                      ? profile.focusSubject
                      : 'GATE CSE Core',
                  topic: topicHint,
                  customTopic: topicHint,
                  difficulty: 'GATE Standard',
                  questionCount: 5,
                  questionMix: ['MCQ', 'MSQ', 'NAT'],
                  durationMinutes: 15,
                },
                { openArena: true }
              );
            }}
            onOpenAddSkill={() => setAddSkillOpen(true)}
            onOpenPersonalization={() => setPersonalizationOpen(true)}
            onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}

        {activeTab === 'vault' && (
          <VaultView
            tests={tests}
            questionBank={questionBank}
            notes={notes}
            skills={skills}
            evaluatingTestIds={evaluatingTestIds}
            onOpenReview={(tid) => {
              setReviewQuestionIndex(0);
              setReviewTestId(tid);
            }}
            onRetakeWrong={handleRetakeWrong}
            onResumeEvaluation={(att) =>
              startPyqEvaluationJob(att, pyqSolutions)
            }
            onDeleteNote={removeNote}
            onOpenAddSkill={() => setAddSkillOpen(true)}
            onDeleteSkill={removeSkill}
            onUseSkillInAi={(skillId) => {
              setPendingSkillId(skillId);
              setActiveTab('ai');
            }}
            onAskQuestionInAi={openVaultQuestionInAi}
            onStartedCureRetest={() => setActiveTab('tests')}
          />
        )}
      </main>

      {/* Modals */}
      <SettingsModal
        open={settingsOpen}
        uid={firebaseUser.uid}
        profile={profile}
        userLabel={userLabel}
        onClose={() => setSettingsOpen(false)}
        onUpdateProfile={updateUserProfile}
        onOpenPersonalization={() => setPersonalizationOpen(true)}
        onOpenAvatarPicker={() => setAvatarPickerOpen(true)}
        onResetProgress={async () => {
          await resetAllProgress();
          setReviewTestId(null);
          setSubmittedConfirmTestId(null);
          setInstinctSession(null);
          setActiveTab('home');
        }}
        onSignOut={handleSignOut}
      />

      <AvatarPickerModal
        open={avatarPickerOpen}
        profile={profile}
        googlePhotoUrl={firebaseUser.photoURL}
        onClose={() => setAvatarPickerOpen(false)}
        onSaveProfile={updateUserProfile}
      />

      <PersonalizationModal
        open={personalizationOpen}
        profile={profile}
        onClose={() => setPersonalizationOpen(false)}
        onSave={updateUserProfile}
      />

      <AddSkillModal
        open={addSkillOpen}
        onClose={() => setAddSkillOpen(false)}
        onAddSkill={addSkill}
      />

      <QuickGuideSheet
        open={quickGuideOpen}
        onClose={() => setQuickGuideOpen(false)}
        onTryFeature={(target: QuickGuideTarget) => {
          if (target.tab === 'tests') {
            setTestsSubTab('create');
            setPendingDrillKind(target.drillKind || 'standard');
          }
          setActiveTab(target.tab);
        }}
      />

      <ScheduledTaskReaderSheet
        task={activeReaderTask}
        onClose={closeTaskReader}
        onAskInAi={(prompt) => {
          setPendingAiPrompt(prompt);
          setActiveTab('ai');
        }}
        onOpenTest={(tid) => {
          const found = tests.find((t) => t.id === tid);
          if (found?.status === 'completed') {
            setReviewQuestionIndex(0);
            setReviewTestId(tid);
          } else {
            openGeneratedTestNow(tid);
          }
        }}
        onOpenVaultNotes={() => setActiveTab('vault')}
      />

      <ScheduledTasksSheet
        open={drawerOpen}
        onClose={closeTasksDrawer}
        onOpenTest={(tid) => {
          const found = tests.find((t) => t.id === tid);
          if (found?.status === 'completed') {
            setReviewQuestionIndex(0);
            setReviewTestId(tid);
          } else {
            openGeneratedTestNow(tid);
          }
        }}
      />
    </div>
  );
}
