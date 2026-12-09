'use client';

import React, { useState, useEffect, useRef } from 'react';
import { User } from 'firebase/auth';
import {
  AISkill,
  AppTab,
  ChatMessage,
  ChatThread,
  MasteryStage,
  MistakeCategory,
  Question,
  SavedNote,
  TestAttempt,
  TestConfig,
  UserProfile,
} from '@/types';
import { subscribeAuthState, signOutUser } from '@/lib/firebase';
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
  loadQuestionBank,
  loadSkills,
  loadSyllabusMastery,
  loadTests,
  persistChatTurn,
  saveCustomSkill,
  saveNote,
  saveProfile,
  saveQuestionsToBank,
  saveTestRecord,
  setGuestUser,
  subscribeFirestoreIssues,
  subscribeTests,
  updateSubtopicStage,
} from '@/lib/storageService';
import { runParallelTestGeneration } from '@/lib/testRunner';
import { evaluateTestAttempt, isQuestionCorrect } from '@/lib/scoring';
import { DEFAULT_SKILLS } from '@/data/defaultSkills';
import { LoginView } from '@/components/LoginView';
import { NavigationShell } from '@/components/NavigationShell';
import { HomeView } from '@/components/HomeView';
import { AiWorkspaceView } from '@/components/AiWorkspaceView';
import { TestsHubView } from '@/components/TestsHubView';
import { VaultView } from '@/components/VaultView';
import { ExamArenaView } from '@/components/ExamArenaView';
import { ReviewReportView } from '@/components/ReviewReportView';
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

  // Chat workspace state
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => `chat-${Date.now()}`
  );
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [pendingAiPrompt, setPendingAiPrompt] = useState<string | null>(null);
  const [pendingSkillId, setPendingSkillId] = useState<string | null>(null);

  // Exam & Review full-screen modes
  const [examConfig, setExamConfig] = useState<TestConfig | null>(null);
  const [examTestId, setExamTestId] = useState<string | null>(null);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [loadedBatches, setLoadedBatches] = useState(0);
  const [totalBatches, setTotalBatches] = useState(1);
  const [reviewTestId, setReviewTestId] = useState<string | null>(null);

  // Modals & Firestore error state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [personalizationOpen, setPersonalizationOpen] = useState(false);
  const [addSkillOpen, setAddSkillOpen] = useState(false);
  const [firestoreIssue, setFirestoreIssue] = useState<FirestoreSyncIssue | null>(
    null
  );
  const [testsSubTab, setTestsSubTab] = useState<'builder' | 'pyqs' | 'bank'>(
    'pyqs'
  );

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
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
  const userLabel =
    firebaseUser?.displayName ||
    firebaseUser?.email ||
    guestUser?.displayName ||
    null;

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    (async () => {
      const [p, syl, t, qb, n, sk, ch] = await Promise.all([
        loadProfile(uid),
        loadSyllabusMastery(uid),
        loadTests(uid),
        loadQuestionBank(uid),
        loadNotes(uid),
        loadSkills(uid),
        loadChatThreads(uid),
      ]);
      if (!active) return;
      setProfile({
        ...p,
        displayName:
          firebaseUser?.displayName || guestUser?.displayName || p.displayName,
        email: firebaseUser?.email || guestUser?.email || p.email,
      });
      setSyllabusMap(syl);
      setTests(t);
      setQuestionBank(qb);
      setNotes(n);
      setSkills(sk);
      setThreads(ch);
      if (ch.length > 0) {
        setActiveThreadId(ch[0].id);
        const msgs = await loadChatMessages(ch[0].id, uid);
        if (active) setChatMessages(msgs);
      }
    })();

    const unsubTests = subscribeTests(uid, (liveTests) => {
      if (active) setTests(liveTests);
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

  const handleStartAiTest = async (config: TestConfig) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const newTestId = `test-${Date.now()}`;
    setExamTestId(newTestId);
    setExamConfig(config);
    setExamQuestions([]);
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
        durationMinutes: Math.max(10, wrong.length * 2),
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
    const evaluated = evaluateTestAttempt({
      id: testId,
      title: examConfig.title,
      mode: examConfig.mode,
      subject: examConfig.subject,
      topic: examConfig.topic,
      dayNumber: profile.sprintDay,
      timeTakenSec: result.timeTakenSec,
      questions: examQuestions,
      answers: result.answers,
      questionTimes: result.questionTimes,
      markedForReview: result.markedForReview,
    });

    const updatedTests = await saveTestRecord(evaluated, uid);
    setTests(updatedTests);
    setExamConfig(null);
    setReviewTestId(evaluated.id);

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

    // Auto-update weak-topic analytics when Conceptual or Calculation errors are logged
    const taggedQuestion = target.questions.find((q) => q.id === qId);
    if (
      taggedQuestion &&
      (category === 'Conceptual' || category === 'Calculation') &&
      !profile.weakSubjects.includes(taggedQuestion.subject)
    ) {
      handleUpdateProfile({
        ...profile,
        weakSubjects: [taggedQuestion.subject, ...profile.weakSubjects].slice(
          0,
          12
        ),
      });
    }
  };

  const handleAskInAi = (prompt: string, skillId?: string) => {
    setReviewTestId(null);
    setPendingAiPrompt(prompt);
    if (skillId) setPendingSkillId(skillId);
    setActiveTab('ai');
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

  if (examConfig) {
    return (
      <ExamArenaView
        config={examConfig}
        questions={examQuestions}
        totalTargetCount={examConfig.questionCount}
        loadingBatches={loadingBatches}
        loadedBatches={loadedBatches}
        totalBatches={totalBatches}
        onExit={() => {
          abortRef.current?.abort();
          setLoadingBatches(false);
          setExamConfig(null);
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
        onSelectTab={(tab) => {
          setReviewTestId(null);
          setActiveTab(tab);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="max-w-[900px] mx-auto px-4 pt-[max(0.5rem,env(safe-area-inset-top))] min-w-0">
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
            onBack={() => setReviewTestId(null)}
            onTagMistake={handleTagMistake}
            onRetakeWrong={handleRetakeWrong}
            onBookmarkQuestion={async (q) => {
              const updated = await saveQuestionsToBank([q], uid);
              setQuestionBank(updated);
            }}
            onAskApnaNil={(q, userAns) => {
              const formattedAns = Array.isArray(userAns)
                ? userAns.join(', ')
                : userAns || 'Unattempted';
              handleAskInAi(
                `Analyze this GATE CSE question (${q.subject} • ${q.topic}):\n\n${q.question}\n\nMy answer: ${formattedAns}\nExpected answer: ${
                  Array.isArray(q.correctAnswer)
                    ? q.correctAnswer.join(', ')
                    : q.correctAnswer
                }\n\nBreak down why my error happened, the examiner trap, and shortcut method.`,
                'pyq-deconstructor'
              );
            }}
          />
        ) : activeTab === 'home' ? (
          <HomeView
            profile={profile}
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
            onOpenPersonalization={() => setPersonalizationOpen(true)}
            onLaunchDailyTest={() =>
              handleStartAiTest({
                mode: 'Subject Test 25Q',
                title: `Daily Sprint: ${profile.focusSubject}`,
                subject: profile.weakSubjects[0] || 'Operating Systems',
                topic: 'All Topics (High-Yield Mix)',
                questionCount: 25,
                questionMix: ['MCQ', 'MSQ', 'NAT'],
                durationMinutes: 60,
              })
            }
            onResumeMistakes={() => {
              const withWrong = tests.find((t) =>
                t.questions.some((q) => !isQuestionCorrect(q, t.answers[q.id]))
              );
              if (withWrong) handleRetakeWrong(withWrong);
              else setActiveTab('tests');
            }}
            onAskTopicInAi={(prompt) => handleAskInAi(prompt, 'air10-academy')}
            onStartSubjectTest={(subName) => {
              setTestsSubTab('builder');
              handleStartAiTest({
                mode: 'Subject Test 25Q',
                title: `${subName} Test (25Q)`,
                subject: subName,
                topic: 'All Topics (High-Yield Mix)',
                questionCount: 25,
                questionMix: ['MCQ', 'MSQ', 'NAT'],
                durationMinutes: 60,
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
            onClearPending={() => {
              setPendingAiPrompt(null);
              setPendingSkillId(null);
            }}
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
            onPersistTurn={async ({ thread, newMessages, allMessages }) => {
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
                mode: 'Topic Drill 15Q',
                title: `Quick 5Q Drill: ${topicHint}`,
                subject: topicHint.split('•')[0]?.trim() || 'Operating Systems',
                topic: topicHint,
                questionCount: 5,
                questionMix: ['MCQ', 'MSQ', 'NAT'],
                durationMinutes: 12,
              })
            }
            onOpenAddSkill={() => setAddSkillOpen(true)}
            onOpenPersonalization={() => setPersonalizationOpen(true)}
          />
        ) : activeTab === 'tests' ? (
          <TestsHubView
            questionBank={questionBank}
            initialSubTab={testsSubTab}
            onStartAiTest={handleStartAiTest}
            onStartPreloadedTest={handleStartPreloadedTest}
            onAskPyqInAi={(pyq) => {
              const prompt = `Provide a complete 8-Point PYQ Analysis for this official GATE question (${pyq.title} • ${pyq.subject}):\n\n${pyq.stemHtml}${
                pyq.optionsHtml
                  ? '\n\nOptions:\n' +
                    pyq.optionsHtml
                      .map((o, idx) => `${String.fromCharCode(65 + idx)}. ${o}`)
                      .join('\n')
                  : ''
              }`;
              handleAskInAi(prompt, 'pyq-deconstructor');
            }}
            onBookmarkPyq={async (q) => {
              const updated = await saveQuestionsToBank([{ ...q, bookmarked: true }], uid);
              setQuestionBank(updated);
            }}
          />
        ) : (
          <VaultView
            tests={tests}
            questionBank={questionBank}
            notes={notes}
            skills={skills}
            onOpenReview={(id) => setReviewTestId(id)}
            onRetakeWrong={handleRetakeWrong}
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
              handleAskInAi(
                `Explain this ${q.subject} question in full IIT-GATE depth:\n\n${q.question}`,
                'air10-academy'
              )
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
        onSignOut={handleSignOut}
      />

      <PersonalizationModal
        open={personalizationOpen}
        profile={profile}
        onClose={() => setPersonalizationOpen(false)}
        onSave={handleUpdateProfile}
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
