'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  SlidersHorizontal,
  Settings,
  ArrowUp,
  Plus,
  X,
  AlertTriangle,
  History,
  BookMarked,
  Zap,
  Check,
  Sparkles,
  ChevronLeft,
  ChevronDown,
  Trash2,
  Brain,
  Terminal,
  Target,
  FileCheck2,
  Lightbulb,
  AudioLines,
  Square,
  Copy,
  RotateCcw,
  Volume2,
  VolumeX,
  CalendarClock,
  Bell,
} from 'lucide-react';
import { hasCodeSnippet } from '@/lib/codeDetect';
import { TraceCodeSheet, TraceCodeTarget } from './TraceCodeSheet';
import { BlueParticleOrb } from './BlueParticleOrb';
import { ApnaNilMascot } from './ApnaNilMascot';
import { ChatQuizCard } from './ChatQuizCard';
import {
  AISkill,
  AiChatMode,
  AiReturnTarget,
  ChatMessage,
  ChatThread,
  PendingAiQuestion,
  PracticeMarksFilter,
  PracticeQuestionType,
  Question,
  ReasoningLevel,
  SavedNote,
  ScheduledTask,
  SubqReasoningEffort,
  ThinkPreset,
  UserProfile,
} from '@/types';
import {
  buildQuestionAiPrompt,
  formatSourcePillLabel,
} from '@/lib/questionFormat';
import { compressChatImageFile, MAX_CHAT_IMAGES } from '@/lib/imageCompress';
import {
  formatStreamingAiMarkdown,
  splitQuizCardSegments,
  stripQuizCardsForCopy,
  stripUnwantedBracketMarkers,
} from '@/lib/aiTags';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { useReadAloud, useVoiceInput } from '@/hooks/useVoiceInput';
import {
  setActiveAiChatMeta,
  setNextChatPracticeConfig,
} from '@/lib/aiMemoryClient';
import {
  buildPracticeContextKey,
  extractAvoidSnippetsFromMessages,
  fetchPracticeCard,
  formatQuizCardTag,
} from '@/lib/practiceClient';
import { persistChatTurn } from '@/lib/storageService';
import { ChatQuizCardSpec } from '@/types';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
import {
  formatScheduledTimeIst,
  useScheduledTasks,
} from '@/context/ScheduledTasksContext';
import {
  AppNotificationPermission,
  getNotificationPermissionState,
  requestAppNotifications,
} from '@/lib/notifications';
import { useToast } from '@/context/ToastContext';
import { ApnaNilAvatar } from './ApnaNilAvatar';
import { MathMarkdown } from './MathMarkdown';
import { MermaidDiagram } from './MermaidDiagram';
import { InfoPopoverButton } from './InfoPopoverButton';

interface AiWorkspaceViewProps {
  pendingPrompt: string | null;
  pendingSkillId: string | null;
  pendingQuestion?: PendingAiQuestion | null;
  onClearPending: () => void;
  onClearPendingQuestion?: () => void;
  onReturnFromAi?: (target: AiReturnTarget) => void;
  onGenerateTopicTest: (topicHint: string) => void;
  onOpenAddSkill: () => void;
  onOpenPersonalization: () => void;
  onOpenAvatarPicker: () => void;
  onOpenSettings?: () => void;
}

const CHAT_MODE_OPTIONS: Array<{
  id: AiChatMode;
  label: string;
  desc: string;
}> = [
  { id: 'air10', label: 'AIR 10', desc: 'Complete mentor, traps & calc rules' },
  { id: 'shortcuts', label: 'Shortcut', desc: '30s trick, formula & 1 trap only' },
  { id: 'socratic', label: 'Socratic', desc: 'Guided 1-hint coaching (no spoiler)' },
  { id: 'debugger', label: 'Debugger', desc: 'Step-by-step code & pointer trace' },
];

const PRACTICE_TOPIC_CHIPS = [
  'Weak Topics',
  'OS',
  'COA',
  'DBMS',
  'CN',
  'Algo & DS',
  'TOC',
  'Compiler',
  'Digital',
  'C Prog',
  'Math',
] as const;

interface ChatMessageBubbleProps {
  msg: ChatMessage;
  uid?: string;
  threadId: string;
  focusSubject: string;
  diagramMode: UserProfile['diagramMode'];
  isLastAssistant: boolean;
  isLatestBotWithAuto: boolean;
  isThinkingExpanded: boolean;
  isStreaming?: boolean;
  isSpeaking?: boolean;
  isCopied?: boolean;
  thoughtDurationSec?: number;
  sending: boolean;
  onToggleThinking: (msgId: string) => void;
  onCopy: (msgId: string, content: string) => void;
  onRegenerate: (msgId: string) => void;
  onToggleSpeak: (msgId: string, content: string) => void;
  onSaveNote: (note: SavedNote) => void;
  onGenerateTopicTest: (topicHint: string) => void;
  onSendPrompt: (text: string) => void;
  onQuizScoreRecorded?: (cardKey: string, delta: number, isCorrect: boolean) => void;
  onQuizNextQuestion?: (subject: string, topic: string) => void;
  onQuizAskWhy?: (prompt: string) => void;
  onSaveBankQuestion?: (q: Question) => Promise<void> | void;
  onTraceCode?: (codeText: string, label?: string) => void;
  loadingNext?: boolean;
  onToast: (msg: string) => void;
  scheduledTask?: ScheduledTask;
  notifPermission?: AppNotificationPermission;
  onEnableNotifications?: () => void;
  onCancelScheduledTask?: (taskId: string) => void;
  onOpenScheduledTask?: (task: ScheduledTask) => void;
}

const ChatMessageBubble = React.memo<ChatMessageBubbleProps>(
  ({
    msg,
    uid,
    threadId,
    focusSubject,
    diagramMode,
    isLastAssistant,
    isLatestBotWithAuto,
    isThinkingExpanded,
    isStreaming = false,
    isSpeaking = false,
    isCopied = false,
    thoughtDurationSec,
    sending,
    onToggleThinking,
    onCopy,
    onRegenerate,
    onToggleSpeak,
    onSaveNote,
    onGenerateTopicTest,
    onSendPrompt,
    onQuizScoreRecorded,
    onQuizNextQuestion,
    onQuizAskWhy,
    onSaveBankQuestion,
    onTraceCode,
    onToast,
    loadingNext = false,
    scheduledTask,
    notifPermission = 'default',
    onEnableNotifications,
    onCancelScheduledTask,
    onOpenScheduledTask,
  }) => {
    const contentSegments = useMemo(
      () => (msg.role === 'assistant' ? splitQuizCardSegments(msg.content) : []),
      [msg.content, msg.role]
    );
    const hasQuizCard = contentSegments.some((s) => s.kind === 'card');

    if (msg.role === 'user') {
      const bubbleImgs =
        msg.imageDataUrls && msg.imageDataUrls.length > 0
          ? msg.imageDataUrls
          : msg.imageDataUrl
            ? [msg.imageDataUrl]
            : [];
      return (
        <div className="flex justify-end min-w-0 max-w-full">
          <div className="max-w-[90%] rounded-[22px] bg-[#0B0B0F] dark:bg-[#1C1C1F] text-white dark:text-[#F5F5F7] border border-transparent dark:border-white/[0.12] px-4 py-3 text-[13.5px] leading-relaxed shadow-sm space-y-2 min-w-0 overflow-x-hidden">
            {msg.sourceLabel && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#ECECFD] dark:bg-indigo-500/20 text-[#3A42F8] dark:text-indigo-300 text-[10.5px] font-bold">
                {msg.sourceLabel}
              </span>
            )}
            {bubbleImgs.length === 1 && (
              <img
                src={bubbleImgs[0]}
                alt="Attached GATE doubt"
                className="rounded-[14px] max-h-52 object-contain bg-white/10"
              />
            )}
            {bubbleImgs.length > 1 && (
              <div className="grid grid-cols-3 gap-1.5">
                {bubbleImgs.map((srcUrl, idx) => (
                  <img
                    key={`${msg.id}-img-${idx}`}
                    src={srcUrl}
                    alt={`Attached image ${idx + 1}`}
                    className="w-20 h-20 rounded-[12px] object-cover bg-white/10"
                  />
                ))}
              </div>
            )}
            <MathMarkdown
              content={msg.content}
              inverse
              isStreaming={false}
              className="text-[13.5px]"
            />
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-2.5 min-w-0">
        {msg.trapAlert && (
          <div className="hero-gradient rounded-[22px] p-4 text-white shadow-soft">
            <div className="flex items-center gap-2 mb-1">
              <AlertTriangle className="w-4 h-4 text-white" />
              <span className="text-[13px] font-bold">GATE Trap Alert</span>
            </div>
            <MathMarkdown
              content={msg.trapAlert}
              inverse
              isStreaming={isStreaming}
              className="text-[13px]"
            />
          </div>
        )}

        <div className="glass-card p-4 sm:p-5 space-y-3 min-w-0">
          {msg.thinkingTrace && msg.thinkingTrace.trim().length > 0 && (
            <div className="rounded-[16px] glass-inset overflow-hidden">
              <button
                type="button"
                onClick={() => onToggleThinking(msg.id)}
                className="w-full px-3 py-1.5 flex items-center justify-between text-[11.5px] font-bold text-[#2563EB] dark:text-[#2997FF]"
              >
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Brain className="w-3.5 h-3.5 shrink-0" />
                  {(msg.thoughtDurationSec ?? thoughtDurationSec ?? 0) > 0
                    ? `Thought for ${msg.thoughtDurationSec ?? thoughtDurationSec}s`
                    : 'Thought process'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    isThinkingExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {isThinkingExpanded && (
                <div className="px-3 pb-3 max-h-48 overflow-y-auto text-[11.5px] leading-relaxed text-[#4E5468] dark:text-[#A1A1A6] font-mono whitespace-pre-wrap border-t border-black/[0.05] dark:border-white/[0.08] pt-2">
                  {msg.thinkingTrace}
                </div>
              )}
            </div>
          )}

          {msg.formulaBlock && (
            <div className="rounded-[18px] glass-inset p-3.5 min-w-0">
              <MathMarkdown content={msg.formulaBlock} isStreaming={isStreaming} />
            </div>
          )}

          {msg.mermaidCode &&
            diagramMode === 'Visual Diagrams ON' &&
            (isStreaming ? (
              <div className="w-full max-w-full rounded-[18px] bg-[#F4F5FA] p-3 text-[12px] text-[#84889C] text-center">
                Rendering diagram...
              </div>
            ) : (
              <MermaidDiagram code={msg.mermaidCode} />
            ))}

          {contentSegments.map((seg, segIdx) => {
            if (seg.kind === 'pending_card') {
              return (
                <div
                  key={`${msg.id}-pending-${segIdx}`}
                  className="rounded-[20px] glass-inset dark:bg-white/[0.04] p-4 animate-pulse"
                >
                  <p className="text-[12px] font-semibold text-[#7C849E] dark:text-[#A1A1A6]">
                    Building interactive GATE question...
                  </p>
                </div>
              );
            }
            if (seg.kind === 'card') {
              return (
                <ChatQuizCard
                  key={`${msg.id}-qc-${seg.index}`}
                  card={seg.card}
                  storageKey={`apnanil_qc_${uid || 'u'}_${threadId}_${msg.id}_${seg.index}`}
                  onScoreRecorded={onQuizScoreRecorded}
                  onNextQuestion={onQuizNextQuestion}
                  onAskAiWhy={onQuizAskWhy}
                  onSaveToVault={onSaveBankQuestion}
                  onTraceCode={onTraceCode}
                  disabledActions={sending}
                  loadingNext={isLastAssistant && loadingNext}
                />
              );
            }
            return (
              <MathMarkdown
                key={`${msg.id}-txt-${segIdx}`}
                content={stripUnwantedBracketMarkers(seg.text)}
                isStreaming={isStreaming}
              />
            );
          })}

          {(msg.shortcutLabel || msg.syllabusTag) && (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[16px] glass-inset p-3 min-w-0">
                <p className="text-[11px] text-[#7C849E] dark:text-[#6E6E73] font-medium">
                  Shortcut
                </p>
                <p className="text-[12.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] mt-0.5 truncate">
                  {stripUnwantedBracketMarkers(msg.shortcutLabel || 'Verify Bounds')}
                </p>
              </div>
              <div className="rounded-[16px] glass-inset p-3 min-w-0">
                <p className="text-[11px] text-[#7C849E] dark:text-[#6E6E73] font-medium">
                  Syllabus
                </p>
                <p className="text-[12.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] mt-0.5 truncate">
                  {stripUnwantedBracketMarkers(msg.syllabusTag || focusSubject)}
                </p>
              </div>
            </div>
          )}

          {msg.revisionNote && (
            <div className="rounded-[16px] bg-blue-500/[0.08] dark:bg-[#2997FF]/[0.12] border border-blue-500/15 dark:border-[#2997FF]/25 p-3 min-w-0">
              <p className="text-[11px] font-bold text-[#2563EB] dark:text-[#2997FF]">
                Short Revision
              </p>
              <MathMarkdown
                content={stripUnwantedBracketMarkers(msg.revisionNote)}
                isStreaming={isStreaming}
                className="text-[12.5px] mt-0.5"
              />
            </div>
          )}

          {(msg.scheduledTaskSpec || scheduledTask) && (() => {
            const spec = scheduledTask || msg.scheduledTaskSpec!;
            const isCompleted = scheduledTask?.status === 'completed';
            const isCancelled = Boolean(msg.scheduledTaskId && !scheduledTask);
            const timeLabel = formatScheduledTimeIst(spec.scheduledFor);
            return (
              <div className="rounded-[18px] glass-pill px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarClock className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#2997FF] shrink-0" />
                  <span className="text-[12px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                    {isCancelled
                      ? `Cancelled · ${spec.title}`
                      : isCompleted
                        ? `Ready ✓ · ${spec.title}`
                        : `Scheduled ✓ · ${spec.title} · ${timeLabel} IST`}
                  </span>
                </div>

                {!isCancelled && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isCompleted && scheduledTask && onOpenScheduledTask && (
                      <button
                        type="button"
                        onClick={() => onOpenScheduledTask(scheduledTask)}
                        className="h-7 px-2.5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[11px] font-bold ui-press"
                      >
                        Open →
                      </button>
                    )}

                    {notifPermission === 'default' && onEnableNotifications && (
                      <button
                        type="button"
                        onClick={onEnableNotifications}
                        className="h-7 px-2.5 rounded-full glass-inset text-[11px] font-semibold text-[#2563EB] dark:text-[#2997FF] inline-flex items-center gap-1 ui-press"
                      >
                        <Bell className="w-3 h-3" />
                        Enable Notifications
                      </button>
                    )}

                    {!isCompleted && scheduledTask && onCancelScheduledTask && (
                      <button
                        type="button"
                        onClick={() => onCancelScheduledTask(scheduledTask.id)}
                        className="h-7 px-2.5 rounded-full glass-inset text-[11px] font-semibold text-rose-600 dark:text-rose-300 ui-press"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-black/[0.05] dark:border-white/[0.08] min-h-[42px]">
            <button
              type="button"
              onClick={() => onCopy(msg.id, msg.content)}
              className="h-8 px-2.5 rounded-full glass-inset text-[11px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1 whitespace-nowrap ui-press"
            >
              {isCopied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-[#4E5468] dark:text-[#A1A1A6]" />
                  Copy
                </>
              )}
            </button>

            <button
              type="button"
              disabled={sending}
              onClick={() => onRegenerate(msg.id)}
              className="h-8 px-2.5 rounded-full glass-inset text-[11px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-40 ui-press"
            >
              <RotateCcw className="w-3 h-3 text-[#4E5468] dark:text-[#A1A1A6]" />
              Regenerate
            </button>

            <button
              type="button"
              onClick={() => onToggleSpeak(msg.id, stripQuizCardsForCopy(msg.content))}
              aria-label={isSpeaking ? 'Stop read aloud' : 'Read aloud'}
              className={`h-8 px-2.5 rounded-full glass-inset text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ui-press ${
                isSpeaking
                  ? 'text-[#2563EB] dark:text-[#2997FF] border-blue-500/30 dark:border-[#2997FF]/35'
                  : 'text-[#0E0E12] dark:text-[#F5F5F7]'
              }`}
            >
              {isSpeaking ? (
                <>
                  <VolumeX className="w-3 h-3" />
                  Stop
                </>
              ) : (
                <>
                  <Volume2 className="w-3 h-3 text-[#4E5468] dark:text-[#A1A1A6]" />
                  Read
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onSaveNote({
                  id: `note-${Date.now()}`,
                  title: msg.syllabusTag || 'Revision Note',
                  category: 'Note',
                  subject:
                    msg.syllabusTag?.split('•')[0]?.trim() || focusSubject,
                  topic: msg.shortcutLabel || 'Concept Note',
                  content: stripUnwantedBracketMarkers(
                    [msg.formulaBlock, msg.revisionNote || msg.content]
                      .filter(Boolean)
                      .join('\n\n')
                  ),
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                });
                onToast('Saved to Vault');
              }}
              className="h-8 px-2.5 rounded-full glass-inset text-[11px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1 whitespace-nowrap ui-press"
            >
              <BookMarked className="w-3 h-3 text-[#2563EB] dark:text-[#2997FF]" />
              Vault
            </button>

            {msg.trapAlert && (
              <button
                type="button"
                onClick={() => {
                  onSaveNote({
                    id: `trap-${Date.now()}`,
                    title: `Trap: ${msg.shortcutLabel || msg.syllabusTag || 'GATE Trap'}`,
                    category: 'Trap',
                    subject:
                      msg.syllabusTag?.split('•')[0]?.trim() || focusSubject,
                    topic: msg.shortcutLabel || 'Examiner Trap',
                    content: stripUnwantedBracketMarkers(msg.trapAlert || ''),
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  });
                  onToast('Trap Saved');
                }}
                className="h-8 px-2.5 rounded-full bg-rose-500/10 dark:bg-rose-500/15 text-[11px] font-semibold text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 whitespace-nowrap ui-press"
              >
                <AlertTriangle className="w-3 h-3" />
                Save Trap
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                try {
                  if (typeof navigator !== 'undefined' && navigator.vibrate) {
                    navigator.vibrate(12);
                  }
                } catch {
                  // ignore
                }
                onGenerateTopicTest(msg.syllabusTag || focusSubject);
                onToast('Starting 5-Q topic test...');
              }}
              className="h-8 px-2.5 rounded-full bg-blue-500/10 dark:bg-[#2997FF]/15 text-[11px] font-semibold text-[#2563EB] dark:text-[#2997FF] inline-flex items-center gap-1 whitespace-nowrap ui-press"
            >
              <Zap className="w-3 h-3" />
              Make Test
            </button>

            {!isStreaming &&
              !hasQuizCard &&
              onTraceCode &&
              hasCodeSnippet(msg.content) && (
                <button
                  type="button"
                  onClick={() =>
                    onTraceCode(
                      msg.content,
                      msg.syllabusTag || focusSubject
                    )
                  }
                  className="h-8 px-2.5 rounded-full bg-sky-500/12 dark:bg-[#2997FF]/20 hover:bg-[#2563EB] hover:text-white text-[#2563EB] dark:text-[#2997FF] text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors ui-press"
                >
                  <Terminal className="w-3 h-3" />
                  Trace Code
                </button>
              )}
          </div>

          {!isStreaming && !sending && isLastAssistant && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(isLatestBotWithAuto
                ? [
                    'Explain this exact question much more simply from fundamentals',
                    'Give ONLY the fastest exam-hall shortcut and core formula',
                  ]
                : hasCodeSnippet(msg.content)
                  ? [
                      'Trace edge cases & C undefined behavior on this code',
                      'Summarize in a shorter 2-line exam shortcut',
                    ]
                  : [
                      'Give me a 2-mark trap question on this',
                      'Explain with a shorter shortcut',
                    ]
              ).map((followUp) => (
                <button
                  key={followUp}
                  type="button"
                  disabled={sending}
                  onClick={() => onSendPrompt(followUp)}
                  className="h-8 px-3 rounded-full glass-pill text-[11.5px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] whitespace-nowrap ui-press"
                >
                  {followUp}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
);

ChatMessageBubble.displayName = 'ChatMessageBubble';

export const AiWorkspaceView: React.FC<AiWorkspaceViewProps> = ({
  pendingPrompt,
  pendingSkillId,
  pendingQuestion,
  onClearPending,
  onClearPendingQuestion,
  onReturnFromAi,
  onGenerateTopicTest,
  onOpenAddSkill,
  onOpenPersonalization,
  onOpenAvatarPicker,
  onOpenSettings,
}) => {
  const {
    uid,
    profile,
    skills,
    threads,
    activeThreadId,
    chatMessages: messages,
    streamingByThread,
    selectThread: onSelectThread,
    createNewThread: onNewThread,
    updateUserProfile: onUpdateProfile,
    saveAndUpdateNote: onSaveNote,
    bookmarkQuestion,
    removeSkill,
    sendAiChatMessage,
    stopAiChatStream,
  } = useBackgroundJobs();

  const [input, setInput] = useState('');
  const [activeSkillId, setActiveSkillId] = useState<string>(
    pendingSkillId || skills[0]?.id || 'air10-academy'
  );
  const [chatMode, setChatMode] = useState<AiChatMode>('air10');
  const [practiceEnabled, setPracticeEnabled] = useState(false);
  const [practiceType, setPracticeType] = useState<PracticeQuestionType>('MIX');
  const [practiceMarks, setPracticeMarks] = useState<PracticeMarksFilter>('MIX');
  const [practiceScores, setPracticeScores] = useState<
    Record<string, { delta: number; correct: boolean }>
  >({});
  const [modePopoverOpen, setModePopoverOpen] = useState(false);
  const [thinkPopoverOpen, setThinkPopoverOpen] = useState(false);
  const [practiceFilterPopoverOpen, setPracticeFilterPopoverOpen] =
    useState(false);
  const [practiceOverlayByThread, setPracticeOverlayByThread] = useState<
    Record<string, ChatMessage[]>
  >({});
  const [loadingPracticeFirst, setLoadingPracticeFirst] = useState(false);
  const [awaitingNextPractice, setAwaitingNextPractice] = useState(false);
  const [practiceTimerSec, setPracticeTimerSec] = useState(0);
  const lastNormalChatThreadIdRef = useRef<string | null>(null);
  const practiceEpochRef = useRef<number>(0);
  const practicePrimaryAbortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const prefetchedEntryRef = useRef<{
    contextKey: string;
    card: ChatQuizCardSpec;
    topic: string;
  } | null>(null);
  const inFlightPrefetchRef = useRef<{
    contextKey: string;
    promise: Promise<ChatQuizCardSpec | null>;
  } | null>(null);
  const activePracticeCtxRef = useRef<{
    key: string;
    topic: string;
    questionType: PracticeQuestionType;
    marks: PracticeMarksFilter;
  } | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [imageDataUrls, setImageDataUrls] = useState<string[]>([]);
  const [compressingImages, setCompressingImages] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [modeSheetOpen, setModeSheetOpen] = useState(false);
  const [localErrorMsg, setLocalErrorMsg] = useState<string | null>(null);
  const { showToast: pushGlobalToast } = useToast();
  const {
    tasks: scheduledTasks,
    hasPendingOrUnreadTasks,
    openTaskReader,
    openTasksDrawer,
    removeScheduledTask,
  } = useScheduledTasks();
  const [notifPermission, setNotifPermission] =
    useState<AppNotificationPermission>('default');
  useEffect(() => {
    setNotifPermission(getNotificationPermissionState());
  }, []);
  const handleEnableNotifications = useCallback(async () => {
    const res = await requestAppNotifications();
    setNotifPermission(res);
    if (res === 'granted') {
      pushGlobalToast('Notifications enabled for scheduled tasks', 'success');
    } else if (res === 'denied') {
      pushGlobalToast('Notifications blocked — allow in browser settings', 'info');
    }
  }, [pushGlobalToast]);
  const [activeReturnTarget, setActiveReturnTarget] =
    useState<AiReturnTarget | null>(null);
  const [expandedThinkingIds, setExpandedThinkingIds] = useState<
    Record<string, boolean>
  >({});
  const [traceTarget, setTraceTarget] = useState<TraceCodeTarget | null>(null);

  const handleOpenTraceCode = useCallback(
    (codeText: string, label?: string) => {
      setTraceTarget({
        codeText,
        questionText: codeText,
        subject: label || profile.focusSubject,
        label: label || 'ApnaNil AI Chat',
      });
    },
    [profile.focusSubject]
  );

  const displayMessages = useMemo(() => {
    const localExtras = practiceOverlayByThread[activeThreadId] || [];
    if (localExtras.length === 0) return messages;
    const seenIds = new Set(messages.map((m) => m.id));
    const merged = [...messages];
    for (const extra of localExtras) {
      if (!seenIds.has(extra.id)) {
        seenIds.add(extra.id);
        merged.push(extra);
      }
    }
    return merged;
  }, [activeThreadId, messages, practiceOverlayByThread]);

  const invalidatePrefetchOnly = useCallback(() => {
    practiceEpochRef.current += 1;
    prefetchAbortRef.current?.abort();
    prefetchAbortRef.current = null;
    prefetchedEntryRef.current = null;
    inFlightPrefetchRef.current = null;
  }, []);

  const resetPracticeBuffers = useCallback(() => {
    practiceEpochRef.current += 1;
    practicePrimaryAbortRef.current?.abort();
    practicePrimaryAbortRef.current = null;
    prefetchAbortRef.current?.abort();
    prefetchAbortRef.current = null;
    prefetchedEntryRef.current = null;
    inFlightPrefetchRef.current = null;
    activePracticeCtxRef.current = null;
    setLoadingPracticeFirst(false);
    setAwaitingNextPractice(false);
    setPracticeTimerSec(0);
  }, []);

  const threadStream = streamingByThread[activeThreadId];
  const sending = Boolean(threadStream?.sending);
  const streamingContent = threadStream?.streamingContent || '';
  const streamingThinking = threadStream?.streamingThinking || '';
  const errorMsg = localErrorMsg || threadStream?.errorMsg || null;
  const activeReasoning: ReasoningLevel = profile.reasoningLevel || 'low';
  const activeThinkPreset: ThinkPreset =
    activeReasoning === 'max'
      ? 'max'
      : activeReasoning === 'high'
        ? 'deep'
        : 'turbo';
  const mappedReasoningEffort: SubqReasoningEffort =
    activeReasoning === 'max'
      ? 'high'
      : activeReasoning === 'high'
        ? 'medium'
        : 'low';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const processedRequestIdRef = useRef<string | null>(null);
  const keyboardOpen = useKeyboardOpen();
  const { speakingId, toggleSpeak, stopSpeaking } = useReadAloud(
    useCallback(
      (msg: string) => pushGlobalToast(msg, 'error'),
      [pushGlobalToast]
    )
  );

  useEffect(() => {
    const activeThread = threads.find((t) => t.id === activeThreadId);
    setActiveAiChatMeta(activeThreadId, activeThread?.title || '');
  }, [activeThreadId, threads]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [input]);

  useEffect(() => {
    if (pendingSkillId) setActiveSkillId(pendingSkillId);
  }, [pendingSkillId]);

  useEffect(() => {
    if (pendingPrompt) {
      setInput(pendingPrompt);
      onClearPending();
    }
  }, [pendingPrompt, onClearPending]);

  useEffect(() => {
    if (!pendingQuestion) return;
    if (processedRequestIdRef.current === pendingQuestion.requestId) return;

    processedRequestIdRef.current = pendingQuestion.requestId;
    resetPracticeBuffers();
    setPracticeEnabled(false);
    const targetSkillId =
      pendingQuestion.source === 'pyq' ? 'pyq-deconstructor' : 'air10-academy';
    setActiveSkillId(targetSkillId);
    setActiveReturnTarget(pendingQuestion.returnTarget);

    const promptText = buildQuestionAiPrompt(pendingQuestion);
    const sourceLabel = formatSourcePillLabel(pendingQuestion);
    const newId = onNewThread();
    lastNormalChatThreadIdRef.current = newId;
    setActiveAiChatMeta(newId, sourceLabel);
    const usedSkill =
      skills.find((s) => s.id === targetSkillId) || skills[0] || null;
    onClearPendingQuestion?.();

    void sendAiChatMessage({
      userText: promptText,
      activeSkill: usedSkill,
      threadId: newId,
      baseMessages: [],
      sourceLabel,
      subjectOverride: pendingQuestion.subject,
      isAutoQuestion: true,
      activateThread: true,
      reasoningEffort: mappedReasoningEffort,
      thinkPreset: activeThinkPreset,
      chatMode,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  const handleThreadScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 100;
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !isNearBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [
    displayMessages.length,
    sending,
    loadingPracticeFirst,
    streamingContent,
    streamingThinking,
  ]);

  const activeSkill =
    skills.find((s) => s.id === activeSkillId) || skills[0] || null;

  const showToast = useCallback(
    (msg: string) => {
      pushGlobalToast(msg, 'success');
    },
    [pushGlobalToast]
  );

  const handleToggleThinking = useCallback((msgId: string) => {
    setExpandedThinkingIds((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  }, []);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, MAX_CHAT_IMAGES - imageDataUrls.length);
    if (remainingSlots === 0) {
      setLocalErrorMsg(
        `Maximum ${MAX_CHAT_IMAGES} images allowed in a single message.`
      );
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setLocalErrorMsg(
        `Only added ${remainingSlots} image(s) to stay within the ${MAX_CHAT_IMAGES}-image limit.`
      );
    } else {
      setLocalErrorMsg(null);
    }

    setCompressingImages(true);
    try {
      const compressed = await Promise.all(
        toProcess.map((f) => compressChatImageFile(f))
      );
      setImageDataUrls((prev) =>
        [...prev, ...compressed].slice(0, MAX_CHAT_IMAGES)
      );
    } catch {
      setLocalErrorMsg('Could not compress one or more images. Try again.');
    } finally {
      setCompressingImages(false);
    }
  };

  const selectReasoningDepth = useCallback(
    (next: ReasoningLevel) => {
      onUpdateProfile({ ...profile, reasoningLevel: next });
      setThinkPopoverOpen(false);
      const msg =
        next === 'high'
          ? 'Deep enabled — step-by-step IITM derivation'
          : next === 'max'
            ? 'Max enabled — exhaustive proof & calc rules'
            : 'Turbo (Fast) enabled — instant direct answers';
      pushGlobalToast(msg, 'info');
    },
    [onUpdateProfile, profile, pushGlobalToast]
  );

  const practiceTotalChecked = Object.keys(practiceScores).length;
  const practiceCorrectCount = Object.values(practiceScores).filter(
    (s) => s.correct
  ).length;
  const practiceNetScore = Object.values(practiceScores).reduce(
    (sum, s) => sum + s.delta,
    0
  );

  const handlePracticeScoreRecorded = useCallback(
    (cardKey: string, delta: number, isCorrect: boolean) => {
      setPracticeScores((prev) => ({
        ...prev,
        [cardKey]: { delta, correct: isCorrect },
      }));
    },
    []
  );

  const handleSaveCardToVault = useCallback(
    async (q: Question) => {
      await bookmarkQuestion(q);
      pushGlobalToast('Saved question to Vault Bank', 'success');
    },
    [bookmarkQuestion, pushGlobalToast]
  );

  const appendPracticeTurnToThread = useCallback(
    (
      targetThreadId: string,
      userTurn: ChatMessage,
      assistantTurn: ChatMessage,
      priorMessages: ChatMessage[],
      topicLabel: string
    ) => {
      const nextAll = [...priorMessages, userTurn, assistantTurn];
      setPracticeOverlayByThread((prev) => {
        const list = prev[targetThreadId] || [];
        const dedup = new Map<string, ChatMessage>();
        for (const item of [...list, userTurn, assistantTurn]) {
          dedup.set(item.id, item);
        }
        return {
          ...prev,
          [targetThreadId]: Array.from(dedup.values()),
        };
      });

      const existingThread = threads.find((t) => t.id === targetThreadId);
      const nowIso = new Date().toISOString();
      const subjectLabel =
        topicLabel.split('·')[0]?.trim() ||
        existingThread?.subject ||
        profile.focusSubject;
      const threadObj: ChatThread = {
        id: targetThreadId,
        title: existingThread?.title || `Practice: ${topicLabel.slice(0, 34)}`,
        skillId: existingThread?.skillId || activeSkillId,
        subject: subjectLabel,
        messageCount: nextAll.length,
        createdAt: existingThread?.createdAt || nowIso,
        updatedAt: nowIso,
        lastMessagePreview: `Practice · ${topicLabel}`.slice(0, 80),
      };

      void persistChatTurn({
        thread: threadObj,
        newMessages: [userTurn, assistantTurn],
        allMessages: nextAll,
        uid,
      });
    },
    [activeSkillId, profile.focusSubject, threads, uid]
  );

  const startSilentPrefetch = useCallback(
    (
      ctx: {
        key: string;
        topic: string;
        questionType: PracticeQuestionType;
        marks: PracticeMarksFilter;
      },
      avoidSnippets: string[],
      expectedEpoch: number
    ) => {
      if (practiceEpochRef.current !== expectedEpoch) return;
      prefetchAbortRef.current?.abort();
      const ctrl = new AbortController();
      prefetchAbortRef.current = ctrl;
      prefetchedEntryRef.current = null;

      const effort: ReasoningLevel =
        activeReasoning === 'max'
          ? 'max'
          : activeReasoning === 'high'
            ? 'high'
            : 'low';

      const promise = fetchPracticeCard({
        topic: ctx.topic,
        questionType: ctx.questionType,
        marks: ctx.marks,
        language: profile.language,
        reasoningEffort: effort,
        avoidSnippets,
        signal: ctrl.signal,
      })
        .then((res) => {
          if (ctrl.signal.aborted || practiceEpochRef.current !== expectedEpoch) {
            return null;
          }
          prefetchedEntryRef.current = {
            contextKey: ctx.key,
            card: res.card,
            topic: ctx.topic,
          };
          return res.card;
        })
        .catch(() => null)
        .finally(() => {
          if (inFlightPrefetchRef.current?.promise === promise) {
            inFlightPrefetchRef.current = null;
          }
        });

      inFlightPrefetchRef.current = {
        contextKey: ctx.key,
        promise,
      };
    },
    [activeReasoning, profile.language]
  );

  const runPracticePromptTurn = useCallback(
    async (topicPrompt: string) => {
      const cleanTopic = topicPrompt.trim();
      if (!cleanTopic || sending || awaitingNextPractice) return;

      practiceEpochRef.current += 1;
      const myEpoch = practiceEpochRef.current;

      practicePrimaryAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      prefetchAbortRef.current = null;
      prefetchedEntryRef.current = null;
      inFlightPrefetchRef.current = null;

      const ctrl = new AbortController();
      practicePrimaryAbortRef.current = ctrl;

      const ctxKey = buildPracticeContextKey(
        cleanTopic,
        practiceType,
        practiceMarks
      );
      const ctx = {
        key: ctxKey,
        topic: cleanTopic,
        questionType: practiceType,
        marks: practiceMarks,
      };
      activePracticeCtxRef.current = ctx;

      const targetThreadId = activeThreadId;
      const nowIso = new Date().toISOString();
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: cleanTopic,
        createdAt: nowIso,
        sourceLabel: 'Practice Topic',
      };

      const baseMsgs = displayMessages;
      const nextMsgs = [...baseMsgs, userMsg];
      setPracticeOverlayByThread((prev) => ({
        ...prev,
        [targetThreadId]: [...(prev[targetThreadId] || []), userMsg],
      }));

      setLocalErrorMsg(null);
      setLoadingPracticeFirst(true);
      isNearBottomRef.current = true;

      try {
        const res = await fetchPracticeCard({
          topic: cleanTopic,
          questionType: practiceType,
          marks: practiceMarks,
          language: profile.language,
          reasoningEffort: activeReasoning,
          avoidSnippets: extractAvoidSnippetsFromMessages(baseMsgs, 6),
          signal: ctrl.signal,
        });

        if (ctrl.signal.aborted || practiceEpochRef.current !== myEpoch) return;

        const assistantMsg: ChatMessage = {
          id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: formatQuizCardTag(res.card),
          createdAt: new Date().toISOString(),
        };

        appendPracticeTurnToThread(
          targetThreadId,
          userMsg,
          assistantMsg,
          baseMsgs,
          `${res.card.subject} · ${res.card.topic}`
        );

        const nextAvoid = [
          ...extractAvoidSnippetsFromMessages(nextMsgs, 5),
          res.card.question.replace(/\s+/g, ' ').trim().slice(0, 140),
        ];
        startSilentPrefetch(ctx, nextAvoid, myEpoch);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (practiceEpochRef.current !== myEpoch) return;
        setLocalErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not generate practice question. Please retry.'
        );
      } finally {
        if (practicePrimaryAbortRef.current === ctrl) {
          practicePrimaryAbortRef.current = null;
          setLoadingPracticeFirst(false);
        }
      }
    },
    [
      activeReasoning,
      activeThreadId,
      appendPracticeTurnToThread,
      awaitingNextPractice,
      displayMessages,
      practiceMarks,
      practiceType,
      profile.language,
      sending,
      startSilentPrefetch,
    ]
  );

  const sendMessage = useCallback(
    async (
      overrideText?: string,
      opts?: { forcePractice?: boolean; forceChatOnly?: boolean }
    ) => {
      const text = (overrideText ?? input).trim();
      if (!text && imageDataUrls.length === 0) return;
      if (sending || awaitingNextPractice || compressingImages) return;

      stopSpeaking();
      setModePopoverOpen(false);
      setThinkPopoverOpen(false);
      setPracticeFilterPopoverOpen(false);
      isNearBottomRef.current = true;
      setLocalErrorMsg(null);
      const attached = overrideText ? [] : [...imageDataUrls];
      if (!overrideText) {
        setInput('');
        setImageDataUrls([]);
      }

      const usePracticeFastRoute =
        (opts?.forcePractice || (practiceEnabled && !opts?.forceChatOnly)) &&
        attached.length === 0;

      if (usePracticeFastRoute) {
        await runPracticePromptTurn(text);
        return;
      }

      setNextChatPracticeConfig(
        opts?.forcePractice || (practiceEnabled && !opts?.forceChatOnly)
          ? {
              enabled: true,
              questionType: practiceType,
              marks: practiceMarks,
            }
          : null
      );

      await sendAiChatMessage({
        userText: text,
        images: attached,
        activeSkill,
        threadId: activeThreadId,
        baseMessages: displayMessages,
        reasoningEffort: mappedReasoningEffort,
        thinkPreset: activeThinkPreset,
        chatMode,
      });
    },
    [
      activeSkill,
      activeThinkPreset,
      activeThreadId,
      awaitingNextPractice,
      chatMode,
      compressingImages,
      displayMessages,
      imageDataUrls,
      input,
      mappedReasoningEffort,
      practiceEnabled,
      practiceMarks,
      practiceType,
      runPracticePromptTurn,
      sendAiChatMessage,
      sending,
      stopSpeaking,
    ]
  );

  const handleQuizNextQuestion = useCallback(
    async (subject: string, topic: string) => {
      if (sending || loadingPracticeFirst || awaitingNextPractice) return;

      stopSpeaking();
      setLocalErrorMsg(null);
      isNearBottomRef.current = true;

      const resolvedTopic =
        activePracticeCtxRef.current?.topic || `${subject} (${topic})`;
      const ctxKey = buildPracticeContextKey(
        resolvedTopic,
        practiceType,
        practiceMarks
      );
      const ctx = {
        key: ctxKey,
        topic: resolvedTopic,
        questionType: practiceType,
        marks: practiceMarks,
      };
      activePracticeCtxRef.current = ctx;

      const targetThreadId = activeThreadId;
      const myEpoch = practiceEpochRef.current;

      const commitNextCard = (readyCard: ChatQuizCardSpec) => {
        if (practiceEpochRef.current !== myEpoch) return;
        const userTurn: ChatMessage = {
          id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'user',
          content: `Next question on ${readyCard.subject} (${readyCard.topic})`,
          createdAt: new Date().toISOString(),
          sourceLabel: 'Next Question',
        };
        const assistantTurn: ChatMessage = {
          id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: formatQuizCardTag(readyCard),
          createdAt: new Date().toISOString(),
        };
        appendPracticeTurnToThread(
          targetThreadId,
          userTurn,
          assistantTurn,
          displayMessages,
          `${readyCard.subject} · ${readyCard.topic}`
        );

        const nextAvoid = [
          ...extractAvoidSnippetsFromMessages(displayMessages, 5),
          readyCard.question.replace(/\s+/g, ' ').trim().slice(0, 140),
        ];
        startSilentPrefetch(ctx, nextAvoid, myEpoch);
      };

      // Case 1: 0ms instant hit from background 1-ahead buffer
      if (prefetchedEntryRef.current?.contextKey === ctxKey) {
        const cached = prefetchedEntryRef.current.card;
        prefetchedEntryRef.current = null;
        commitNextCard(cached);
        return;
      }

      // Case 2: Await in-flight background prefetch cleanly with button spinner
      if (inFlightPrefetchRef.current?.contextKey === ctxKey) {
        setAwaitingNextPractice(true);
        try {
          const ready = await inFlightPrefetchRef.current.promise;
          if (practiceEpochRef.current !== myEpoch) return;
          if (ready) {
            prefetchedEntryRef.current = null;
            commitNextCard(ready);
            return;
          }
        } finally {
          setAwaitingNextPractice(false);
        }
      }

      // Case 3: Direct fetch (e.g., after filter change or old chat resume)
      setAwaitingNextPractice(true);
      practicePrimaryAbortRef.current?.abort();
      const ctrl = new AbortController();
      practicePrimaryAbortRef.current = ctrl;
      try {
        const res = await fetchPracticeCard({
          topic: resolvedTopic,
          questionType: practiceType,
          marks: practiceMarks,
          language: profile.language,
          reasoningEffort: activeReasoning,
          avoidSnippets: extractAvoidSnippetsFromMessages(displayMessages, 6),
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted || practiceEpochRef.current !== myEpoch) return;
        commitNextCard(res.card);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (practiceEpochRef.current !== myEpoch) return;
        setLocalErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not load next practice question.'
        );
      } finally {
        if (practicePrimaryAbortRef.current === ctrl) {
          practicePrimaryAbortRef.current = null;
        }
        setAwaitingNextPractice(false);
      }
    },
    [
      activeReasoning,
      activeThreadId,
      appendPracticeTurnToThread,
      awaitingNextPractice,
      displayMessages,
      loadingPracticeFirst,
      practiceMarks,
      practiceType,
      profile.language,
      sending,
      startSilentPrefetch,
      stopSpeaking,
    ]
  );

  const handleQuizAskWhy = useCallback(
    (whyPrompt: string) => {
      void sendMessage(whyPrompt, { forceChatOnly: true });
    },
    [sendMessage]
  );

  const handleCopyMessage = useCallback(
    async (msgId: string, content: string) => {
      try {
        await navigator.clipboard.writeText(
          stripQuizCardsForCopy(stripUnwantedBracketMarkers(content))
        );
        setCopiedMsgId(msgId);
        pushGlobalToast('Copied to clipboard', 'success');
        window.setTimeout(() => {
          setCopiedMsgId((prev) => (prev === msgId ? null : prev));
        }, 1600);
      } catch {
        pushGlobalToast('Could not copy automatically', 'error');
      }
    },
    [pushGlobalToast]
  );

  const handleRegenerate = useCallback(
    async (assistantMsgId: string) => {
      if (sending || loadingPracticeFirst || awaitingNextPractice) return;
      const idx = displayMessages.findIndex((m) => m.id === assistantMsgId);
      if (idx < 0) return;
      let userIdx = -1;
      for (let i = idx - 1; i >= 0; i--) {
        if (displayMessages[i]?.role === 'user') {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) return;
      const userTurn = displayMessages[userIdx];
      const prevBotWasCard = displayMessages[idx]?.content?.includes('[[QUIZ_CARD');
      const baseSlice = displayMessages.slice(0, idx);
      const imgs =
        userTurn.imageDataUrls && userTurn.imageDataUrls.length > 0
          ? userTurn.imageDataUrls
          : userTurn.imageDataUrl
            ? [userTurn.imageDataUrl]
            : [];

      stopSpeaking();
      isNearBottomRef.current = true;
      setNextChatPracticeConfig(
        practiceEnabled || prevBotWasCard
          ? {
              enabled: true,
              questionType: practiceType,
              marks: practiceMarks,
            }
          : null
      );
      await sendAiChatMessage({
        userText: userTurn.content,
        images: imgs,
        activeSkill,
        threadId: activeThreadId,
        baseMessages: baseSlice,
        sourceLabel: userTurn.sourceLabel,
        isAutoQuestion: userTurn.isAutoQuestion,
        skipUserMessage: true,
        replaceAssistantId: assistantMsgId,
        reasoningEffort: mappedReasoningEffort,
        thinkPreset: activeThinkPreset,
        chatMode,
      });
    },
    [
      activeSkill,
      activeThinkPreset,
      activeThreadId,
      awaitingNextPractice,
      chatMode,
      displayMessages,
      loadingPracticeFirst,
      mappedReasoningEffort,
      practiceEnabled,
      practiceMarks,
      practiceType,
      sendAiChatMessage,
      sending,
      stopSpeaking,
    ]
  );

  const {
    listening,
    speechActive,
    liveTranscript,
    startListening,
    cancelListening,
    stopAndKeep,
    stopAndSend,
  } = useVoiceInput({
    lang: 'en-IN',
    onKeepTranscript: useCallback((captured: string) => {
      setInput((prev) =>
        prev.trim() ? `${prev.trim()} ${captured}` : captured
      );
      window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 40);
    }, []),
    onSendTranscript: useCallback(
      (captured: string) => {
        void sendMessage(captured);
      },
      [sendMessage]
    ),
    onError: useCallback(
      (errText: string) => {
        pushGlobalToast(errText, 'error');
      },
      [pushGlobalToast]
    ),
  });

  const switchMode = useCallback(
    (enablePractice: boolean) => {
      if (enablePractice === practiceEnabled) return;
      cancelListening();
      stopSpeaking();
      setLocalErrorMsg(null);
      setModePopoverOpen(false);
      setThinkPopoverOpen(false);
      setPracticeFilterPopoverOpen(false);
      resetPracticeBuffers();

      if (enablePractice) {
        lastNormalChatThreadIdRef.current = activeThreadId;
        const freshPracticeId = onNewThread();
        setPracticeScores({});
        setPracticeEnabled(true);
        isNearBottomRef.current = true;
        setActiveAiChatMeta(freshPracticeId, 'GATE Practice Drill');
      } else {
        setPracticeEnabled(false);
        const prevChatId = lastNormalChatThreadIdRef.current;
        if (prevChatId && threads.some((t) => t.id === prevChatId)) {
          onSelectThread(prevChatId);
        } else {
          onNewThread();
        }
      }
    },
    [
      activeThreadId,
      cancelListening,
      onNewThread,
      onSelectThread,
      practiceEnabled,
      resetPracticeBuffers,
      stopSpeaking,
      threads,
    ]
  );

  const activeStreamingId = sending ? `streaming-${activeThreadId}` : null;
  const streamingSegments = useMemo(
    () => (streamingContent ? splitQuizCardSegments(streamingContent) : []),
    [streamingContent]
  );

  // Live 1s thinking timer & collapsed "Thought for Xs" tracker (pure UI state)
  const [thinkingSeconds, setThinkingSeconds] = useState(0);
  const [lockedThoughtSec, setLockedThoughtSec] = useState(0);
  const [streamingThoughtOpen, setStreamingThoughtOpen] = useState(false);
  const [thoughtDurationByMsgId, setThoughtDurationByMsgId] = useState<
    Record<string, number>
  >({});
  const thoughtStartRef = useRef<number | null>(null);
  const completedThoughtSecRef = useRef<number>(0);
  const prevSendingRef = useRef(false);
  const prevThreadIdRef = useRef(activeThreadId);
  const prevMessagesLenRef = useRef(messages.length);

  useEffect(() => {
    if (sending && !prevSendingRef.current) {
      thoughtStartRef.current = Date.now();
      completedThoughtSecRef.current = 0;
      setThinkingSeconds(0);
      setLockedThoughtSec(0);
      setStreamingThoughtOpen(false);
    }
    prevSendingRef.current = sending;
  }, [sending, activeThreadId]);

  useEffect(() => {
    if (!sending) {
      thoughtStartRef.current = null;
      setThinkingSeconds(0);
      return;
    }
    if (streamingContent) {
      if (thoughtStartRef.current && completedThoughtSecRef.current === 0) {
        const elapsed = Math.max(
          1,
          Math.round((Date.now() - thoughtStartRef.current) / 1000)
        );
        completedThoughtSecRef.current = elapsed;
        setLockedThoughtSec(elapsed);
      }
      return;
    }
    const timer = window.setInterval(() => {
      if (!thoughtStartRef.current) return;
      setThinkingSeconds(Math.floor((Date.now() - thoughtStartRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [sending, streamingContent]);

  useEffect(() => {
    if (prevThreadIdRef.current !== activeThreadId) {
      prevThreadIdRef.current = activeThreadId;
      completedThoughtSecRef.current = 0;
      prevMessagesLenRef.current = messages.length;
      setThinkingSeconds(0);
      setLockedThoughtSec(0);
      setStreamingThoughtOpen(false);
      return;
    }
    if (messages.length > prevMessagesLenRef.current) {
      const newest = messages[messages.length - 1];
      if (newest && newest.role === 'assistant') {
        const sec =
          completedThoughtSecRef.current ||
          (thoughtStartRef.current
            ? Math.max(1, Math.round((Date.now() - thoughtStartRef.current) / 1000))
            : 0);
        if (sec > 0) {
          setThoughtDurationByMsgId((prev) => ({
            ...prev,
            [newest.id]: sec,
          }));
          completedThoughtSecRef.current = 0;
        }
      }
    }
    prevMessagesLenRef.current = messages.length;
  }, [activeThreadId, messages]);

  useEffect(() => {
    if (!loadingPracticeFirst) {
      setPracticeTimerSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setPracticeTimerSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 400);
    return () => window.clearInterval(timer);
  }, [loadingPracticeFirst]);

  useEffect(() => {
    return () => {
      practicePrimaryAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
    };
  }, []);

  const depthLabel =
    activeReasoning === 'max'
      ? 'Max'
      : activeReasoning === 'high'
        ? 'Deep'
        : 'Turbo';

  const air10ModeLabel =
    CHAT_MODE_OPTIONS.find((m) => m.id === chatMode)?.label || 'AIR 10';

  const lastAssistantIdx = useMemo(() => {
    for (let i = displayMessages.length - 1; i >= 0; i--) {
      if (displayMessages[i]?.role === 'assistant') return i;
    }
    return -1;
  }, [displayMessages]);

  const handleStarterTestClick = () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(12);
      }
    } catch {
      // ignore
    }
    const targetSubject =
      profile.weakSubjects[0] || profile.focusSubject || 'Operating Systems';
    onGenerateTopicTest(targetSubject);
    pushGlobalToast(`Starting 5-Q test in ${targetSubject}...`, 'info');
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col relative max-w-full min-w-0 bg-transparent">
      {/* Floating Minimal Top Bar (ChatGPT-Style Centered Switch) */}
      <header className="relative z-10 px-4 pt-2 pb-2 space-y-2 shrink-0 min-w-0">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* Left: Circular Glass Chat History Button */}
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label="Chat history"
              className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7] shrink-0 ui-press"
            >
              <History className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>

          {/* Center: ChatGPT-Style Sleek Segmented Glass Pill (Chat | Practice) */}
          <div
            role="tablist"
            aria-label="Workspace mode"
            className="inline-grid grid-cols-2 glass-pill p-1 rounded-full shrink-0 shadow-sm"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!practiceEnabled}
              onClick={() => switchMode(false)}
              className={`h-7 px-3.5 rounded-full text-[12px] font-bold transition-all ui-press ${
                !practiceEnabled
                  ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                  : 'text-[#4E5468] dark:text-[#A1A1A6]'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={practiceEnabled}
              onClick={() => switchMode(true)}
              className={`h-7 px-3.5 rounded-full text-[12px] font-bold transition-all ui-press ${
                practiceEnabled
                  ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                  : 'text-[#4E5468] dark:text-[#A1A1A6]'
              }`}
            >
              Practice
            </button>
          </div>

          {/* Right: Circular Glass Scheduled Tasks & New Chat (+) Buttons */}
          <div className="flex items-center justify-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openTasksDrawer}
              aria-label="Scheduled Tasks"
              title="Scheduled Tasks"
              className="relative w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7] shrink-0 ui-press"
            >
              <CalendarClock className="w-4 h-4" strokeWidth={1.75} />
              {hasPendingOrUnreadTasks && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#2563EB] dark:bg-[#2997FF] ring-2 ring-white/90 dark:ring-[#121218]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                cancelListening();
                stopSpeaking();
                resetPracticeBuffers();
                if (practiceEnabled) {
                  setPracticeScores({});
                }
                const nextId = onNewThread();
                if (!practiceEnabled) {
                  lastNormalChatThreadIdRef.current = nextId;
                }
              }}
              aria-label={practiceEnabled ? 'New practice drill' : 'New chat thread'}
              title={practiceEnabled ? 'New practice drill' : 'New chat thread'}
              className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7] ui-press"
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Optional Live Drill Score Pill / Return Chip Row */}
        {((practiceEnabled && practiceTotalChecked > 0) ||
          (activeReturnTarget && onReturnFromAi)) && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {activeReturnTarget && onReturnFromAi ? (
              <button
                type="button"
                onClick={() => onReturnFromAi(activeReturnTarget)}
                className="h-8 px-3 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[11.5px] font-semibold inline-flex items-center gap-1 shadow-sm ui-press"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                {activeReturnTarget.reviewTestId
                  ? 'Back to Review'
                  : activeReturnTarget.resumeExam
                    ? 'Back to Test'
                    : 'Back to PYQ Bank'}
              </button>
            ) : (
              <span />
            )}

            {practiceEnabled && practiceTotalChecked > 0 && (
              <div className="h-8 pl-3 pr-1.5 rounded-full glass-pill inline-flex items-center gap-2 text-[11.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] tabular-nums ml-auto">
                <span>
                  Drill: {practiceCorrectCount}/{practiceTotalChecked} ·{' '}
                  {practiceNetScore >= 0
                    ? `+${practiceNetScore.toFixed(2)}`
                    : practiceNetScore.toFixed(2)}
                </span>
                <button
                  type="button"
                  onClick={() => setPracticeScores({})}
                  aria-label="Reset practice score"
                  title="Reset practice score"
                  className="w-6 h-6 rounded-full glass-inset flex items-center justify-center text-[#7C849E] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] ui-press"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Scrollable Chat Thread (zero-jitter direct scroll + overflow-anchor disabled) */}
      <div
        ref={scrollRef}
        onScroll={handleThreadScroll}
        style={{ overflowAnchor: 'none' }}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto px-4 pb-3 space-y-3.5 min-w-0 flex flex-col"
      >
        {displayMessages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-6 px-2">
            <ApnaNilMascot
              size={148}
              withDottedHalo
              floating
              fallbackState="idle"
            />
            <h2 className="text-[24px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] leading-tight mt-4">
              {practiceEnabled ? 'GATE Practice' : 'Hello!'}
            </h2>
            <p className="text-[20px] sm:text-[22px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] leading-snug mt-0.5">
              {practiceEnabled
                ? 'Pick any subject or type a topic!'
                : "Let's crack GATE 2027 today!"}
            </p>
            <p className="text-[13px] font-medium text-[#4E5468] dark:text-[#A1A1A6] mt-1.5 max-w-[280px]">
              {practiceEnabled
                ? 'Instant interactive MCQ, MSQ & NAT cards with 1-ahead zero-wait next questions.'
                : 'How can ApnaNil help you right now?'}
            </p>
          </div>
        ) : (
          displayMessages.map((msg, msgIdx) => {
            const isLatestBotWithAuto =
              msg.role === 'assistant' &&
              msgIdx === displayMessages.length - 1 &&
              displayMessages.some((m) => m.isAutoQuestion);

            return (
              <ChatMessageBubble
                key={msg.id}
                msg={msg}
                uid={uid}
                threadId={activeThreadId}
                focusSubject={profile.focusSubject}
                diagramMode={profile.diagramMode}
                isLastAssistant={msgIdx === lastAssistantIdx}
                isLatestBotWithAuto={isLatestBotWithAuto}
                isThinkingExpanded={Boolean(expandedThinkingIds[msg.id])}
                isStreaming={msg.id === activeStreamingId}
                isSpeaking={speakingId === msg.id}
                isCopied={copiedMsgId === msg.id}
                thoughtDurationSec={thoughtDurationByMsgId[msg.id]}
                sending={sending}
                loadingNext={awaitingNextPractice}
                onToggleThinking={handleToggleThinking}
                onCopy={handleCopyMessage}
                onRegenerate={handleRegenerate}
                onToggleSpeak={toggleSpeak}
                onSaveNote={onSaveNote}
                onGenerateTopicTest={onGenerateTopicTest}
                onSendPrompt={sendMessage}
                onQuizScoreRecorded={handlePracticeScoreRecorded}
                onQuizNextQuestion={handleQuizNextQuestion}
                onQuizAskWhy={handleQuizAskWhy}
                onSaveBankQuestion={handleSaveCardToVault}
                onTraceCode={handleOpenTraceCode}
                onToast={pushGlobalToast}
                scheduledTask={
                  msg.scheduledTaskId
                    ? scheduledTasks.find((t) => t.id === msg.scheduledTaskId)
                    : undefined
                }
                notifPermission={notifPermission}
                onEnableNotifications={() => void handleEnableNotifications()}
                onCancelScheduledTask={(id) => {
                  void removeScheduledTask(id);
                  pushGlobalToast('Scheduled task cancelled', 'info');
                }}
                onOpenScheduledTask={openTaskReader}
              />
            );
          })
        )}

        {loadingPracticeFirst && !streamingContent && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center py-4 space-y-3 min-w-0"
          >
            <div className="flex items-center justify-center py-1">
              <BlueParticleOrb size={136} state="thinking" />
            </div>
            <div className="w-full max-w-[380px] text-center space-y-1 px-3">
              <div className="inline-flex items-center justify-center gap-2">
                <BlueParticleOrb size={18} state="thinking" />
                <span className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] tabular-nums">
                  Preparing question · {practiceTimerSec}s
                </span>
              </div>
              <p className="text-[11.5px] text-[#7C849E] dark:text-[#8E8E93]">
                {activePracticeCtxRef.current?.topic
                  ? `Topic: ${activePracticeCtxRef.current.topic}`
                  : 'Crafting IITM GATE CSE question...'}
              </p>
            </div>
          </motion.div>
        )}

        {sending && activeStreamingId && (
          <div key={activeStreamingId} className="space-y-3 min-w-0">
            {!streamingContent ? (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-col items-center py-4 space-y-3 min-w-0"
              >
                <div className="flex items-center justify-center py-1">
                  <BlueParticleOrb size={136} state="thinking" />
                </div>

                <div className="w-full max-w-[380px] text-center space-y-2 px-3">
                  <div className="inline-flex items-center justify-center gap-2">
                    <BlueParticleOrb size={18} state="thinking" />
                    <span className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] tabular-nums">
                      {practiceEnabled
                        ? `Preparing question · ${thinkingSeconds}s`
                        : `Thinking · ${thinkingSeconds}s`}
                    </span>
                  </div>

                  {streamingThinking.trim().length > 0 && (
                    <p
                      className="text-[11.5px] leading-relaxed text-[#7C849E] dark:text-[#8E8E93] line-clamp-2 max-w-[340px] mx-auto"
                      style={{
                        WebkitMaskImage:
                          'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,1) 100%)',
                        maskImage:
                          'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,1) 100%)',
                      }}
                    >
                      {streamingThinking.trim().slice(-220)}
                    </p>
                  )}
                </div>
              </motion.div>
            ) : (
              <div className="glass-card p-4 sm:p-5 space-y-2.5 min-w-0">
                {streamingThinking.trim().length > 0 ? (
                  <div className="rounded-[16px] glass-inset overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setStreamingThoughtOpen((v) => !v)}
                      className="w-full px-3 py-1.5 flex items-center justify-between text-[11.5px] font-bold text-[#2563EB] dark:text-[#2997FF]"
                    >
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <BlueParticleOrb size={16} state="thinking" />
                        Thought for {lockedThoughtSec || 1}s
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          streamingThoughtOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {streamingThoughtOpen && (
                      <div className="px-3 pb-3 max-h-36 overflow-y-auto text-[11px] leading-relaxed text-[#4E5468] dark:text-[#A1A1A6] font-mono whitespace-pre-wrap border-t border-black/[0.05] dark:border-white/[0.08] pt-2">
                        {streamingThinking}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#7C849E] dark:text-[#8E8E93]">
                    <BlueParticleOrb size={14} state="thinking" />
                    <span>Answering...</span>
                  </div>
                )}
                {streamingSegments.map((seg, segIdx) => {
                  if (seg.kind === 'pending_card') {
                    return (
                      <div
                        key={`stream-pending-${segIdx}`}
                        className="rounded-[20px] glass-inset dark:bg-white/[0.04] p-4 animate-pulse"
                      >
                        <p className="text-[12px] font-semibold text-[#7C849E] dark:text-[#A1A1A6]">
                          Building interactive GATE question...
                        </p>
                      </div>
                    );
                  }
                  if (seg.kind === 'card') {
                    return (
                      <ChatQuizCard
                        key={`stream-qc-${seg.index}`}
                        card={seg.card}
                        storageKey={`apnanil_qc_${uid || 'u'}_${activeThreadId}_stream_${seg.index}`}
                        onScoreRecorded={handlePracticeScoreRecorded}
                        onNextQuestion={handleQuizNextQuestion}
                        onAskAiWhy={handleQuizAskWhy}
                        onSaveToVault={handleSaveCardToVault}
                        onTraceCode={handleOpenTraceCode}
                        disabledActions
                      />
                    );
                  }
                  const md = formatStreamingAiMarkdown(seg.text);
                  if (!md) return null;
                  return (
                    <MathMarkdown
                      key={`stream-txt-${segIdx}`}
                      content={md}
                      isStreaming
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[18px] bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/25 px-4 py-2.5 text-[12.5px] font-medium text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Bottom Floating Dock: Starter Chips + Mode Popover + Floating Glass Composer */}
      <div
        className={`relative z-20 shrink-0 px-3 pt-1 ${
          keyboardOpen
            ? 'pb-2'
            : 'pb-[calc(5.6rem+env(safe-area-inset-bottom))] md:pb-3'
        } min-w-0 space-y-2`}
      >
        {/* Horizontal Starter Chips (Chat empty) or Practice Quick Topics & Controls */}
        {!practiceEnabled && displayMessages.length === 0 && !listening && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() =>
                sendMessage(
                  "Start Today's Session: check my weak subjects, set today's objective, and teach the highest-priority concept step-by-step."
                )
              }
              className="h-9 px-3.5 rounded-full glass-pill text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ui-press"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#2997FF]" />
              Start Today&apos;s Session
            </button>
            <button
              type="button"
              onClick={() =>
                sendMessage(
                  'Quiz me with 1 GATE 2-mark question from my weakest subject right now and wait for my answer.'
                )
              }
              className="h-9 px-3.5 rounded-full glass-pill text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ui-press"
            >
              <Target className="w-3.5 h-3.5 text-[#EA36A5]" />
              Drill Weak Subjects
            </button>
            <button
              type="button"
              onClick={() =>
                sendMessage(
                  'Help me fix my recent wrong answers and GATE traps step-by-step using my stored history and Vault mistakes.'
                )
              }
              className="h-9 px-3.5 rounded-full glass-pill text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ui-press"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              Fix My Mistakes
            </button>
            <button
              type="button"
              onClick={handleStarterTestClick}
              className="h-9 px-3.5 rounded-full glass-pill text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ui-press"
            >
              <FileCheck2 className="w-3.5 h-3.5 text-emerald-500" />
              Create 5-Q Test
            </button>
          </div>
        )}

        {practiceEnabled &&
          displayMessages.length === 0 &&
          !listening &&
          !loadingPracticeFirst && (
            <div
              className="flex items-center gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory py-1 pl-4 pr-6"
              style={{
                WebkitMaskImage:
                  'linear-gradient(to right, transparent, black 16px, black calc(100% - 24px), transparent)',
                maskImage:
                  'linear-gradient(to right, transparent, black 16px, black calc(100% - 24px), transparent)',
              }}
            >
              {PRACTICE_TOPIC_CHIPS.map((topicChip) => (
                <button
                  key={topicChip}
                  type="button"
                  disabled={sending || awaitingNextPractice}
                  onClick={() => {
                    const promptTopic =
                      topicChip === 'Weak Topics'
                        ? profile.weakSubjects[0] ||
                          profile.focusSubject ||
                          'Operating Systems'
                        : topicChip;
                    void sendMessage(promptTopic, { forcePractice: true });
                  }}
                  className="snap-start px-3.5 py-1.5 rounded-full glass-pill text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] whitespace-nowrap shrink-0 disabled:opacity-45 ui-press"
                >
                  {topicChip}
                </button>
              ))}
            </div>
          )}

        {/* Compact Practice Format & Weight Popover */}
        <AnimatePresence>
          {practiceEnabled && practiceFilterPopoverOpen && !listening && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setPracticeFilterPopoverOpen(false)}
                aria-hidden="true"
              />
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="relative z-30 w-full max-w-[300px] rounded-[22px] glass-card p-3.5 space-y-3 shadow-lg"
              >
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7C849E] dark:text-[#A1A1A6]">
                    Format
                  </p>
                  <div className="grid grid-cols-4 gap-1 glass-inset p-1 rounded-2xl">
                    {(['MIX', 'MCQ', 'MSQ', 'NAT'] as const).map((t) => {
                      const active = practiceType === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            if (t !== practiceType) {
                              invalidatePrefetchOnly();
                              setPracticeType(t);
                            }
                          }}
                          className={`h-7 rounded-xl text-[11.5px] font-bold transition-colors ${
                            active
                              ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                              : 'text-[#4E5468] dark:text-[#A1A1A6]'
                          }`}
                        >
                          {t === 'MIX' ? 'Any' : t}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7C849E] dark:text-[#A1A1A6]">
                    Weight
                  </p>
                  <div className="grid grid-cols-3 gap-1 glass-inset p-1 rounded-2xl">
                    {(
                      [
                        { id: 'MIX', label: 'Any' },
                        { id: 1, label: '1 Mark' },
                        { id: 2, label: '2 Marks' },
                      ] as const
                    ).map((m) => {
                      const active = practiceMarks === m.id;
                      return (
                        <button
                          key={String(m.id)}
                          type="button"
                          onClick={() => {
                            if (m.id !== practiceMarks) {
                              invalidatePrefetchOnly();
                              setPracticeMarks(m.id);
                            }
                          }}
                          className={`h-7 rounded-xl text-[11.5px] font-bold transition-colors ${
                            active
                              ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                              : 'text-[#4E5468] dark:text-[#A1A1A6]'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Compact Think Depth Popover (Turbo / Deep / Max) */}
        <AnimatePresence>
          {thinkPopoverOpen && !listening && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setThinkPopoverOpen(false)}
                aria-hidden="true"
              />
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="relative z-30 ml-auto w-full max-w-[280px] rounded-[22px] glass-pill p-2 space-y-1 shadow-lg"
              >
                {(
                  [
                    {
                      id: 'low',
                      label: 'Turbo (Fast)',
                      desc: 'Direct answer first, minimal preamble',
                    },
                    {
                      id: 'high',
                      label: 'Deep',
                      desc: 'Structured step-by-step IITM derivation',
                    },
                    {
                      id: 'max',
                      label: 'Max',
                      desc: 'Exhaustive textbook proof & TCS calc steps',
                    },
                  ] as const
                ).map((opt) => {
                  const active = activeReasoning === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => selectReasoningDepth(opt.id)}
                      className={`w-full px-3 py-2 rounded-[14px] text-left flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-blue-500/12 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF]'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-[#0E0E12] dark:text-[#F5F5F7]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-bold leading-tight">
                          {opt.label}
                        </p>
                        <p className="text-[11px] text-[#4E5468] dark:text-[#A1A1A6] truncate">
                          {opt.desc}
                        </p>
                      </div>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Compact AIR 10 Study Modes Popover */}
        <AnimatePresence>
          {modePopoverOpen && !listening && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setModePopoverOpen(false)}
                aria-hidden="true"
              />
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="relative z-30 w-full max-w-[290px] rounded-[22px] glass-pill p-2 space-y-1 shadow-lg"
              >
                {CHAT_MODE_OPTIONS.map((m) => {
                  const active = chatMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setChatMode(m.id);
                        setModePopoverOpen(false);
                        pushGlobalToast(`${m.label} mode enabled`, 'info');
                      }}
                      className={`w-full px-3 py-2 rounded-[14px] text-left flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-blue-500/12 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF]'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-[#0E0E12] dark:text-[#F5F5F7]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-bold leading-tight">
                          {m.label}
                        </p>
                        <p className="text-[11px] text-[#4E5468] dark:text-[#A1A1A6] truncate">
                          {m.desc}
                        </p>
                      </div>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setModePopoverOpen(false);
                    setModeSheetOpen(true);
                  }}
                  className="w-full px-3 py-1.5 rounded-[12px] text-[11.5px] font-semibold text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] text-left border-t border-black/[0.05] dark:border-white/[0.08] mt-1 pt-2"
                >
                  Custom Skills &amp; Language...
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModePopoverOpen(false);
                    (onOpenSettings || onOpenPersonalization)();
                  }}
                  className="w-full px-3 py-1.5 rounded-[12px] text-[11.5px] font-semibold text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] text-left inline-flex items-center gap-1.5"
                >
                  <Settings className="w-3.5 h-3.5" />
                  App Settings...
                </button>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Floating Watery Liquid-Glass Composer Card */}
        <div className="glass-card !rounded-[26px] px-3.5 pt-2.5 pb-2.5 min-w-0">
          {(imageDataUrls.length > 0 || compressingImages) && !listening && (
            <div className="mb-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="px-2.5 py-0.5 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] tabular-nums">
                  {compressingImages
                    ? 'Compressing images...'
                    : `${imageDataUrls.length} / ${MAX_CHAT_IMAGES} images`}
                </span>
                {imageDataUrls.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setImageDataUrls([])}
                    className="text-[#4E5468] hover:text-rose-600 dark:text-[#A1A1A6]"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {imageDataUrls.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1 pb-0.5">
                  {imageDataUrls.map((srcUrl, idx) => (
                    <div key={`thumb-${idx}`} className="relative shrink-0">
                      <img
                        src={srcUrl}
                        alt={`Attached image ${idx + 1}`}
                        className="h-14 w-14 rounded-[12px] object-cover border border-black/10 dark:border-white/10"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setImageDataUrls((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        aria-label={`Remove image ${idx + 1}`}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] flex items-center justify-center shadow"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleImagePick}
            className="hidden"
          />

          {listening ? (
            /* Live Interactive Voice Listening Bar */
            <div className="space-y-2 py-0.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <BlueParticleOrb size={22} state="listening" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13.5px] font-medium text-[#0E0E12] dark:text-[#F5F5F7] leading-snug line-clamp-2 break-words">
                    {liveTranscript || 'ApnaNil is listening...'}
                  </p>
                </div>
                <span
                  className="flex items-center gap-0.5 h-5 shrink-0"
                  aria-hidden="true"
                >
                  {[0.5, 0.9, 0.65, 1.0, 0.55].map((scale, idx) => (
                    <motion.span
                      key={idx}
                      animate={{
                        height: speechActive
                          ? [
                              `${Math.round(6 * scale)}px`,
                              `${Math.round(20 * scale)}px`,
                              `${Math.round(8 * scale)}px`,
                            ]
                          : [
                              `${Math.round(4 * scale)}px`,
                              `${Math.round(11 * scale)}px`,
                              `${Math.round(5 * scale)}px`,
                            ],
                      }}
                      transition={{
                        duration: speechActive ? 0.42 : 0.72,
                        repeat: Infinity,
                        delay: idx * 0.08,
                      }}
                      className="w-[3px] rounded-full bg-gradient-to-t from-[#2563EB] to-[#60A5FA] dark:from-[#2997FF] dark:to-[#93C5FD]"
                    />
                  ))}
                </span>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={cancelListening}
                  aria-label="Cancel voice input"
                  className="h-8 px-3 rounded-full glass-inset text-[#4E5468] dark:text-[#A1A1A6] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] text-[12px] font-semibold inline-flex items-center gap-1 ui-press"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={stopAndKeep}
                    aria-label="Stop and edit transcript"
                    className="h-8 px-3 rounded-full glass-inset text-[#0E0E12] dark:text-[#F5F5F7] text-[12px] font-semibold inline-flex items-center gap-1.5 ui-press"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={stopAndSend}
                    aria-label="Send spoken prompt"
                    className="w-9 h-9 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] flex items-center justify-center shadow-sm ui-press"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  practiceEnabled
                    ? 'Type any topic (e.g. Deadlocks, Pipelining) for instant drill...'
                    : 'Ask ApnaNil, paste a PYQ, or attach rough work...'
                }
                className="w-full min-h-[38px] max-h-28 overflow-y-auto resize-none bg-transparent text-[14px] leading-snug text-[#0E0E12] dark:text-[#F5F5F7] placeholder:text-[#7C849E] dark:placeholder:text-[#6E6E73] outline-none py-1 px-0.5"
              />

              {/* Compact Bottom Toolbar inside Glass Composer */}
              <div className="flex items-center justify-between gap-2 pt-1.5">
                {/* Left: + Image Upload & AIR 10 Mode Popover Trigger */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach images"
                    className="relative shrink-0 w-8 h-8 rounded-full glass-inset flex items-center justify-center text-[#0E0E12] dark:text-[#F5F5F7] ui-press"
                  >
                    <Plus className="w-4 h-4" />
                    {imageDataUrls.length > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#2563EB] dark:bg-[#2997FF] text-white dark:text-[#000000] text-[9.5px] font-extrabold flex items-center justify-center tabular-nums shadow-sm">
                        {imageDataUrls.length}
                      </span>
                    )}
                  </button>

                  {practiceEnabled ? (
                    <button
                      type="button"
                      onClick={() => {
                        setThinkPopoverOpen(false);
                        setModePopoverOpen(false);
                        setPracticeFilterPopoverOpen((v) => !v);
                      }}
                      title="Practice format & weight"
                      className={`h-8 px-3 rounded-full glass-inset text-[12px] font-bold inline-flex items-center gap-1 truncate max-w-[165px] ui-press ${
                        practiceType !== 'MIX' || practiceMarks !== 'MIX'
                          ? 'text-[#2563EB] dark:text-[#2997FF] border-blue-500/30 dark:border-[#2997FF]/35'
                          : 'text-[#0E0E12] dark:text-[#F5F5F7]'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3 text-[#2563EB] dark:text-[#2997FF] shrink-0" />
                      <span className="truncate">
                        {practiceType === 'MIX' && practiceMarks === 'MIX'
                          ? 'All Types · 1–2M'
                          : `${practiceType === 'MIX' ? 'Any' : practiceType} · ${
                              practiceMarks === 'MIX'
                                ? 'Any'
                                : `${practiceMarks}M`
                            }`}
                      </span>
                      <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setThinkPopoverOpen(false);
                        setPracticeFilterPopoverOpen(false);
                        setModePopoverOpen((v) => !v);
                      }}
                      title={`Study mode: ${air10ModeLabel}`}
                      className={`h-8 px-3 rounded-full glass-inset text-[12px] font-bold inline-flex items-center gap-1 truncate max-w-[140px] ui-press ${
                        chatMode !== 'air10'
                          ? 'text-[#2563EB] dark:text-[#2997FF] border-blue-500/30 dark:border-[#2997FF]/35'
                          : 'text-[#0E0E12] dark:text-[#F5F5F7]'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3 text-[#2563EB] dark:text-[#2997FF] shrink-0" />
                      <span className="truncate">{air10ModeLabel}</span>
                      <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                    </button>
                  )}
                </div>

                {/* Right: Lightbulb Depth Cycler, Voice Waveform, Send/Stop */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setModePopoverOpen(false);
                      setPracticeFilterPopoverOpen(false);
                      setThinkPopoverOpen((v) => !v);
                    }}
                    aria-label={`Think depth: ${depthLabel}`}
                    title={`Think: ${depthLabel} (Turbo / Deep / Max)`}
                    className={`h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-bold transition-colors ui-press ${
                      activeReasoning !== 'low'
                        ? 'bg-blue-500/15 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF] ring-1 ring-blue-500/30 dark:ring-[#2997FF]/40'
                        : 'text-[#4E5468] dark:text-[#A1A1A6] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                    <span>{depthLabel}</span>
                  </button>

                  <button
                    type="button"
                    onClick={startListening}
                    aria-label="Voice input"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[#4E5468] dark:text-[#A1A1A6] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] hover:text-[#0E0E12] dark:hover:text-[#F5F5F7] transition-colors ui-press"
                  >
                    <AudioLines className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    disabled={
                      !(sending || loadingPracticeFirst) &&
                      (compressingImages ||
                        awaitingNextPractice ||
                        (!input.trim() && imageDataUrls.length === 0))
                    }
                    onClick={() => {
                      if (loadingPracticeFirst) {
                        resetPracticeBuffers();
                      } else if (sending) {
                        stopAiChatStream(activeThreadId);
                      } else {
                        void sendMessage();
                      }
                    }}
                    aria-label={
                      sending || loadingPracticeFirst
                        ? 'Stop generating'
                        : 'Send prompt'
                    }
                    className="shrink-0 w-9 h-9 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] flex items-center justify-center disabled:opacity-35 shadow-sm ui-press"
                  >
                    {sending || loadingPracticeFirst ? (
                      <Square className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <ArrowUp className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Chat History Drawer */}
      <AnimatePresence>
        {historyOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex justify-end"
            onClick={() => setHistoryOpen(false)}
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[340px] glass-sheet border-l border-black/[0.05] dark:border-white/[0.10] h-full p-5 flex flex-col shadow-floating"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <ApnaNilAvatar
                    src={profile.avatarUrl}
                    fallbackLabel="AN"
                    size={36}
                    state={sending ? 'thinking' : 'idle'}
                    onClick={() => {
                      setHistoryOpen(false);
                      onOpenAvatarPicker();
                    }}
                  />
                  <h3 className="text-[18px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                    Chat History
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="w-8 h-8 rounded-full glass-pill text-[#0E0E12] dark:text-[#F5F5F7] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  resetPracticeBuffers();
                  const nextId = onNewThread();
                  if (!practiceEnabled) {
                    lastNormalChatThreadIdRef.current = nextId;
                  }
                  setHistoryOpen(false);
                }}
                className="w-full h-10 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[13px] font-semibold flex items-center justify-center gap-1.5 mb-3 ui-press"
              >
                <Plus className="w-4 h-4" />
                New Doubt Thread
              </button>

              <div className="flex-1 overflow-y-auto space-y-2">
                {threads.length === 0 ? (
                  <p className="text-[12.5px] text-[#84889C] dark:text-[#A1A1A6] text-center py-8">
                    No saved chats yet. Ask your first question to persist it automatically.
                  </p>
                ) : (
                  threads.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        resetPracticeBuffers();
                        const looksPractice =
                          t.title.startsWith('Practice:') ||
                          t.lastMessagePreview?.startsWith('Practice');
                        setPracticeEnabled(looksPractice);
                        if (!looksPractice) {
                          lastNormalChatThreadIdRef.current = t.id;
                        }
                        onSelectThread(t.id);
                        setHistoryOpen(false);
                      }}
                      className={`w-full p-3 rounded-[18px] text-left border transition-colors ${
                        t.id === activeThreadId
                          ? 'bg-[#2563EB]/12 dark:bg-[#2997FF]/18 border-[#2563EB]/30 dark:border-[#2997FF]/35'
                          : 'glass-inset hover:bg-black/[0.04] dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                        {t.title}
                      </p>
                      <p className="text-[11px] text-[#84889C] dark:text-[#A1A1A6] truncate mt-0.5">
                        {t.lastMessagePreview}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* AI Mode & Skills Bottom Sheet */}
      <AnimatePresence>
        {modeSheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setModeSheetOpen(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[430px] glass-sheet rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[85dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[17px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                    Tutor Mode &amp; Skills
                  </h3>
                  <p className="text-[11.5px] text-[#84889C] dark:text-[#A1A1A6]">
                    Choose teaching style, diagrams &amp; active skill
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModeSheetOpen(false)}
                  className="w-8 h-8 rounded-full glass-pill text-[#0E0E12] dark:text-[#F5F5F7] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Clean Segmented Preference Controls */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-1.5 glass-inset p-1 rounded-2xl">
                  {(['AIR 10 Professor', 'Sprint Fast'] as const).map((rm) => (
                    <button
                      key={rm}
                      type="button"
                      onClick={() =>
                        onUpdateProfile({ ...profile, responseMode: rm })
                      }
                      className={`h-9 rounded-xl text-[12px] font-semibold transition-all ${
                        profile.responseMode === rm
                          ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                          : 'text-[#62667A] dark:text-[#A1A1A6]'
                      }`}
                    >
                      {rm === 'AIR 10 Professor' ? 'Professor Depth' : 'Sprint Fast'}
                    </button>
                  ))}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[11px] font-bold text-[#84889C] dark:text-[#A1A1A6]">
                      Think Depth (Turbo · Deep · Max)
                    </p>
                    <InfoPopoverButton
                      align="left"
                      title="Think Depth (Turbo · Deep · Max)"
                      body="Turbo gives direct answers fast with minimal words. Deep gives structured step-by-step IITM derivations. Max runs full canonical proofs, corner cases, and TCS calculator precision."
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 glass-inset p-1 rounded-2xl">
                    {(
                      [
                        { id: 'low', label: 'Turbo' },
                        { id: 'high', label: 'Deep' },
                        { id: 'max', label: 'Max' },
                      ] as const
                    ).map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() =>
                          onUpdateProfile({
                            ...profile,
                            reasoningLevel: lvl.id,
                          })
                        }
                        className={`h-9 rounded-xl text-[12px] font-semibold transition-all inline-flex items-center justify-center gap-1 ui-press ${
                          activeReasoning === lvl.id
                            ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                            : 'text-[#62667A] dark:text-[#A1A1A6]'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProfile({
                        ...profile,
                        diagramMode:
                          profile.diagramMode === 'Visual Diagrams ON'
                            ? 'Skip Diagrams'
                            : 'Visual Diagrams ON',
                      })
                    }
                    className={`h-9 px-3 rounded-xl text-[12px] font-semibold border ${
                      profile.diagramMode === 'Visual Diagrams ON'
                        ? 'bg-[#2563EB]/12 dark:bg-[#2997FF]/18 border-[#2563EB]/25 dark:border-[#2997FF]/35 text-[#2563EB] dark:text-[#2997FF]'
                        : 'glass-inset text-[#62667A] dark:text-[#A1A1A6]'
                    }`}
                  >
                    {profile.diagramMode === 'Visual Diagrams ON'
                      ? 'Diagrams: ON'
                      : 'Diagrams: OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProfile({
                        ...profile,
                        language:
                          profile.language === 'English' ? 'Hinglish' : 'English',
                      })
                    }
                    className="h-9 px-3 rounded-xl glass-inset text-[12px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]"
                  >
                    Lang: {profile.language}
                  </button>
                </div>
              </div>

              {/* Skills Picker & Management */}
              <div className="space-y-2 pt-1 border-t border-black/[0.05] dark:border-white/[0.08]">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-bold text-[#84889C] dark:text-[#A1A1A6]">
                    Active Skill ({skills.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setModeSheetOpen(false);
                      onOpenAddSkill();
                    }}
                    className="text-[12px] font-semibold text-[#2563EB] dark:text-[#2997FF] inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Custom Skill
                  </button>
                </div>

                <div className="space-y-1.5">
                  {skills.map((sk) => {
                    const active = sk.id === activeSkill?.id;
                    return (
                      <div
                        key={sk.id}
                        className={`rounded-2xl p-3 flex items-start justify-between gap-2 border transition-colors ${
                          active
                            ? 'bg-[#2563EB]/12 dark:bg-[#2997FF]/18 border-[#2563EB]/30 dark:border-[#2997FF]/35'
                            : 'glass-inset'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSkillId(sk.id);
                            setModeSheetOpen(false);
                          }}
                          className="text-left min-w-0 flex-1"
                        >
                          <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                            {sk.name}
                          </p>
                          <p className="text-[11.5px] text-[#84889C] dark:text-[#A1A1A6] mt-0.5 line-clamp-2">
                            {sk.description}
                          </p>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {sk.isCustom && (
                            <button
                              type="button"
                              onClick={() => void removeSkill(sk.id)}
                              aria-label={`Delete ${sk.name}`}
                              className="w-7 h-7 rounded-lg bg-[#FCECF4] dark:bg-rose-500/15 text-[#9F1764] dark:text-rose-300 flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {active && (
                            <span className="w-6 h-6 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] flex items-center justify-center">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <TraceCodeSheet
        target={traceTarget}
        uid={uid}
        onClose={() => setTraceTarget(null)}
      />
    </div>
  );
};
