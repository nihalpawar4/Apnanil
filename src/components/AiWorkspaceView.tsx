'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Paperclip,
  Mic,
  MicOff,
  SlidersHorizontal,
  ArrowUp,
  Plus,
  X,
  AlertTriangle,
  History,
  BookMarked,
  Zap,
  RefreshCw,
  Check,
  Sparkles,
  ChevronLeft,
  ChevronDown,
  Trash2,
  Brain,
  Terminal,
} from 'lucide-react';
import { hasCodeSnippet } from '@/lib/codeDetect';
import { TraceCodeSheet, TraceCodeTarget } from './TraceCodeSheet';
import {
  AISkill,
  AiReturnTarget,
  ChatMessage,
  ChatThread,
  PendingAiQuestion,
  ReasoningLevel,
  SavedNote,
  UserProfile,
} from '@/types';
import {
  buildQuestionAiPrompt,
  formatSourcePillLabel,
} from '@/lib/questionFormat';
import { compressChatImageFile, MAX_CHAT_IMAGES } from '@/lib/imageCompress';
import {
  formatStreamingAiMarkdown,
  stripUnwantedBracketMarkers,
} from '@/lib/aiTags';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { setActiveAiChatMeta } from '@/lib/aiMemoryClient';
import { useBackgroundJobs } from '@/context/BackgroundJobsContext';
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
}

interface BrowserSpeechRec {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult:
    | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ChatMessageBubbleProps {
  msg: ChatMessage;
  focusSubject: string;
  diagramMode: UserProfile['diagramMode'];
  isLatestBotWithAuto: boolean;
  isThinkingExpanded: boolean;
  isStreaming?: boolean;
  sending: boolean;
  onToggleThinking: (msgId: string) => void;
  onSaveNote: (note: SavedNote) => void;
  onGenerateTopicTest: (topicHint: string) => void;
  onSendPrompt: (text: string) => void;
  onTraceCode?: (codeText: string, label?: string) => void;
  onToast: (msg: string) => void;
}

const ChatMessageBubble = React.memo<ChatMessageBubbleProps>(
  ({
    msg,
    focusSubject,
    diagramMode,
    isLatestBotWithAuto,
    isThinkingExpanded,
    isStreaming = false,
    sending,
    onToggleThinking,
    onSaveNote,
    onGenerateTopicTest,
    onSendPrompt,
    onTraceCode,
    onToast,
  }) => {
    if (msg.role === 'user') {
      const bubbleImgs =
        msg.imageDataUrls && msg.imageDataUrls.length > 0
          ? msg.imageDataUrls
          : msg.imageDataUrl
            ? [msg.imageDataUrl]
            : [];
      return (
        <div className="flex justify-end min-w-0 max-w-full">
          <div className="max-w-[90%] rounded-[22px] bg-[#0B0B0F] dark:bg-[#1E1E2E] text-white dark:text-[#F4F5FA] border border-transparent dark:border-white/[0.10] px-4 py-3 text-[13.5px] leading-relaxed shadow-sm space-y-2 min-w-0 overflow-x-hidden">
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

        <div className="swiss-card p-4 sm:p-5 space-y-3 min-w-0">
          {msg.thinkingTrace && (
            <div className="rounded-[16px] bg-[#F4F5FA] border border-black/[0.04] overflow-hidden">
              <button
                type="button"
                onClick={() => onToggleThinking(msg.id)}
                className="w-full px-3 py-2 flex items-center justify-between text-[11.5px] font-bold text-[#52566B]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5 text-[#3A42F8]" />
                  Thinking process
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    isThinkingExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {isThinkingExpanded && (
                <div className="px-3 pb-3 max-h-48 overflow-y-auto text-[11.5px] leading-relaxed text-[#52566B] font-mono whitespace-pre-wrap border-t border-black/[0.04] pt-2">
                  {msg.thinkingTrace}
                </div>
              )}
            </div>
          )}

          {msg.formulaBlock && (
            <div className="rounded-[18px] bg-[#FAF9FE] border border-black/[0.04] p-3.5 min-w-0">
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

          {msg.content && (
            <MathMarkdown
              content={stripUnwantedBracketMarkers(msg.content)}
              isStreaming={isStreaming}
            />
          )}

          {(msg.shortcutLabel || msg.syllabusTag) && (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[16px] bg-[#F4F5FA] p-3 min-w-0">
                <p className="text-[11px] text-[#84889C] font-medium">
                  Shortcut
                </p>
                <p className="text-[12.5px] font-bold text-[#0E0E12] mt-0.5 truncate">
                  {stripUnwantedBracketMarkers(msg.shortcutLabel || 'Verify Bounds')}
                </p>
              </div>
              <div className="rounded-[16px] bg-[#F4F5FA] p-3 min-w-0">
                <p className="text-[11px] text-[#84889C] font-medium">
                  Syllabus
                </p>
                <p className="text-[12.5px] font-bold text-[#0E0E12] mt-0.5 truncate">
                  {stripUnwantedBracketMarkers(msg.syllabusTag || focusSubject)}
                </p>
              </div>
            </div>
          )}

          {msg.revisionNote && (
            <div className="rounded-[16px] bg-[#EBF4FF] p-3 min-w-0">
              <p className="text-[11px] font-bold text-[#3A42F8]">
                Short Revision
              </p>
              <MathMarkdown
                content={stripUnwantedBracketMarkers(msg.revisionNote)}
                isStreaming={isStreaming}
                className="text-[12.5px] mt-0.5"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-black/[0.05] min-h-[46px]">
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
                onToast('Note Saved');
              }}
              className="h-9 px-3 rounded-full bg-[#F4F5FA] hover:bg-[#EBF4FF] text-[11.5px] font-semibold text-[#0E0E12] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <BookMarked className="w-3.5 h-3.5 text-[#3A42F8]" />
              Save Note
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
                className="h-9 px-3 rounded-full bg-[#FCECF4] text-[11.5px] font-semibold text-[#9F1764] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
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
              className="h-9 px-3 rounded-full bg-[#ECECFD] dark:bg-indigo-500/15 text-[11.5px] font-semibold text-[#3A42F8] dark:text-indigo-300 inline-flex items-center gap-1.5 whitespace-nowrap ui-press"
            >
              <Zap className="w-3.5 h-3.5" />
              Make 5-Q Test
            </button>

            <button
              type="button"
              onClick={() =>
                onSendPrompt(
                  `I didn't fully grasp that explanation. Please re-explain "${msg.syllabusTag || 'this concept'}" with a completely different everyday analogy and simpler first-principles steps.`
                )
              }
              className="h-9 px-3 rounded-full bg-[#F4F5FA] text-[11.5px] font-semibold text-[#2B2D38] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Different Analogy
            </button>

            {!isStreaming &&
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
                  className="h-9 px-3 rounded-full bg-[#EBF4FF] dark:bg-sky-500/15 hover:bg-[#3A42F8] hover:text-white text-[#2648B8] dark:text-sky-300 text-[11.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ui-press"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  Trace Code
                </button>
              )}
          </div>

          {isLatestBotWithAuto && (
            <div className="flex flex-wrap items-center gap-2 pt-1.5 min-h-[44px]">
              {[
                {
                  label: 'Explain Simpler',
                  tone: 'bg-[#EBF4FF] text-[#2648B8]',
                  prompt:
                    'Explain this exact question much more simply from fundamentals using an everyday analogy and zero skipped steps.',
                },
                {
                  label: 'Shortcut / Formula Only',
                  tone: 'bg-[#ECECFD] text-[#3A42F8]',
                  prompt:
                    'Give ONLY the fastest exam-hall shortcut, core KaTeX formula, and edge-case check for this question.',
                },
                {
                  label: 'Give 1 Similar Practice Q',
                  tone: 'bg-[#FCECF4] text-[#9F1764]',
                  prompt:
                    'Create 1 similar GATE-level practice question testing this exact concept and trap (wait for my answer before showing the solution).',
                },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  disabled={sending}
                  onClick={() => onSendPrompt(chip.prompt)}
                  className={`h-9 px-3 rounded-full text-[11.5px] font-bold whitespace-nowrap ${chip.tone}`}
                >
                  {chip.label}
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
    removeSkill,
    sendAiChatMessage,
  } = useBackgroundJobs();

  const [input, setInput] = useState('');
  const [activeSkillId, setActiveSkillId] = useState<string>(
    pendingSkillId || skills[0]?.id || 'air10-academy'
  );
  const [imageDataUrls, setImageDataUrls] = useState<string[]>([]);
  const [compressingImages, setCompressingImages] = useState(false);
  const [listening, setListening] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [modeSheetOpen, setModeSheetOpen] = useState(false);
  const [localErrorMsg, setLocalErrorMsg] = useState<string | null>(null);
  const { showToast: pushGlobalToast } = useToast();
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

  const threadStream = streamingByThread[activeThreadId];
  const sending = Boolean(threadStream?.sending);
  const streamingContent = threadStream?.streamingContent || '';
  const streamingThinking = threadStream?.streamingThinking || '';
  const errorMsg = localErrorMsg || threadStream?.errorMsg || null;
  const activeReasoning: ReasoningLevel = profile.reasoningLevel || 'low';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const recRef = useRef<BrowserSpeechRec | null>(null);
  const processedRequestIdRef = useRef<string | null>(null);
  const keyboardOpen = useKeyboardOpen();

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
    const targetSkillId =
      pendingQuestion.source === 'pyq' ? 'pyq-deconstructor' : 'air10-academy';
    setActiveSkillId(targetSkillId);
    setActiveReturnTarget(pendingQuestion.returnTarget);

    const promptText = buildQuestionAiPrompt(pendingQuestion);
    const sourceLabel = formatSourcePillLabel(pendingQuestion);
    const newId = onNewThread();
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
  }, [messages.length, sending, streamingContent, streamingThinking]);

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

  const toggleVoice = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRec;
      webkitSpeechRecognition?: new () => BrowserSpeechRec;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setLocalErrorMsg('Voice input is not supported in this browser.');
      return;
    }
    const rec = new SR();
    rec.lang = profile.language === 'Hinglish' ? 'en-IN' : 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (evt) => {
      const text = evt.results?.[0]?.[0]?.transcript || '';
      if (text) setInput((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      if (!text && imageDataUrls.length === 0) return;
      if (sending || compressingImages) return;

      isNearBottomRef.current = true;
      setLocalErrorMsg(null);
      const attached = overrideText ? [] : [...imageDataUrls];
      if (!overrideText) {
        setInput('');
        setImageDataUrls([]);
      }

      await sendAiChatMessage({
        userText: text,
        images: attached,
        activeSkill,
        threadId: activeThreadId,
        baseMessages: messages,
      });
    },
    [
      activeSkill,
      activeThreadId,
      compressingImages,
      imageDataUrls,
      input,
      messages,
      sendAiChatMessage,
      sending,
    ]
  );

  const activeStreamingId = sending ? `streaming-${activeThreadId}` : null;
  const formattedStreamingMarkdown = useMemo(
    () => (streamingContent ? formatStreamingAiMarkdown(streamingContent) : ''),
    [streamingContent]
  );

  const hasTrap = messages.some((m) => Boolean(m.trapAlert));
  const avatarState = sending ? 'thinking' : hasTrap ? 'trap-alert' : 'idle';

  const shortModeLabel = (() => {
    const raw = activeSkill?.name || 'AIR 10 Mode';
    const base = raw.includes('AIR 10')
      ? 'AIR 10 Mode'
      : raw.length > 18
        ? `${raw.slice(0, 16)}…`
        : raw;
    if (activeReasoning === 'high') return `${base} · Deep`;
    if (activeReasoning === 'max') return `${base} · Max`;
    return base;
  })();

  return (
    <div className="flex-1 min-h-0 flex flex-col relative max-w-full min-w-0">
      {/* Calm Single-Row Top Bar with Mode/Skill Sheet Trigger */}
      <header className="px-4 pt-1 pb-2.5 space-y-2 shrink-0 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <ApnaNilAvatar
              src={profile.avatarUrl}
              fallbackLabel="AN"
              size={44}
              state={avatarState}
              onClick={onOpenAvatarPicker}
            />
            <div className="min-w-0">
              <h1 className="text-[17px] font-extrabold tracking-tight text-[#0E0E12] truncate">
                ApnaNil AI
              </h1>
              <button
                type="button"
                onClick={() => setModeSheetOpen(true)}
                className="mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 -ml-0.5 rounded-lg bg-white/90 border border-[#E6E8F2] text-[11.5px] font-semibold text-[#3A42F8] hover:bg-white transition-colors max-w-full"
              >
                <span className="truncate">{shortModeLabel}</span>
                <ChevronDown className="w-3 h-3 shrink-0" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="h-9 px-3 rounded-xl bg-white border border-black/[0.06] shadow-sm text-[12px] font-semibold text-[#0E0E12] flex items-center gap-1.5"
            >
              <History className="w-3.5 h-3.5 text-[#3A42F8]" />
              <span>Chats</span>
            </button>

            <button
              type="button"
              onClick={onNewThread}
              aria-label="New chat thread"
              className="w-9 h-9 rounded-xl bg-[#0B0B0F] text-white flex items-center justify-center"
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenPersonalization}
              aria-label="Personalization settings"
              className="w-9 h-9 rounded-xl bg-white border border-black/[0.06] flex items-center justify-center text-[#2B2D38]"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {activeReturnTarget && onReturnFromAi && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onReturnFromAi(activeReturnTarget)}
              className="h-8 px-3 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[11.5px] font-semibold inline-flex items-center gap-1 ui-press"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              {activeReturnTarget.reviewTestId
                ? 'Back to Review'
                : activeReturnTarget.resumeExam
                  ? 'Back to Test'
                  : 'Back to PYQ Bank'}
            </button>
          </div>
        )}
      </header>

      {/* Scrollable Chat Thread (zero-jitter direct scroll + overflow-anchor disabled) */}
      <div
        ref={scrollRef}
        onScroll={handleThreadScroll}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-3.5 min-w-0"
      >
        {messages.length === 0 ? (
          <div className="swiss-card p-5 space-y-4">
            <div>
              <span className="px-2.5 py-1 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11px] font-bold">
                AIR 10 Academy Active
              </span>
              <h2 className="text-[19px] font-extrabold tracking-tight text-[#0E0E12] mt-2">
                Ready for Day {profile.sprintDay} / 50
              </h2>
              <p className="text-[13px] text-[#2B2D38] mt-1 leading-relaxed">
                Ask any GATE CSE 2027 concept, snap a textbook PYQ image, or start today&apos;s structured IIT-level mentoring session.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  sendMessage(
                    "Start Today's Session: check my weak subjects, set today's objective, and teach the highest-priority concept step-by-step."
                  )
                }
                className="px-4 py-2 rounded-full bg-[#0B0B0F] text-white text-[12.5px] font-semibold flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#FCECF4]" />
                Start Today&apos;s Session
              </button>
              {[
                'Explain Master Theorem Case 2 Extended',
                'Teach Demand Paging EMAT & TLB Traps',
                'LALR(1) vs CLR(1) Reduce-Reduce Conflicts',
              ].map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => sendMessage(starter)}
                  className="px-3.5 py-2 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] text-[12px] font-semibold text-[#0E0E12] text-left transition-colors"
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, msgIdx) => {
            const isLatestBotWithAuto =
              msg.role === 'assistant' &&
              msgIdx === messages.length - 1 &&
              messages.some((m) => m.isAutoQuestion);

            return (
              <ChatMessageBubble
                key={msg.id}
                msg={msg}
                focusSubject={profile.focusSubject}
                diagramMode={profile.diagramMode}
                isLatestBotWithAuto={isLatestBotWithAuto}
                isThinkingExpanded={Boolean(expandedThinkingIds[msg.id])}
                isStreaming={msg.id === activeStreamingId}
                sending={sending}
                onToggleThinking={handleToggleThinking}
                onSaveNote={onSaveNote}
                onGenerateTopicTest={onGenerateTopicTest}
                onSendPrompt={sendMessage}
                onTraceCode={handleOpenTraceCode}
                onToast={showToast}
              />
            );
          })
        )}

        {sending && activeStreamingId && (
          <div
            key={activeStreamingId}
            className="swiss-card p-4 space-y-2.5 min-w-0 min-h-[78px]"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11.5px] font-bold text-[#3A42F8] inline-flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5" />
                ApnaNil (
                {activeReasoning === 'max'
                  ? 'Max Proof'
                  : activeReasoning === 'high'
                    ? 'Deep'
                    : 'Fast'}
                ) streaming...
              </p>
            </div>
            {streamingThinking && (
              <details
                open={!streamingContent}
                className="rounded-[14px] bg-[#F4F5FA] border border-black/[0.04] p-2.5"
              >
                <summary className="text-[11px] font-bold text-[#52566B] cursor-pointer select-none">
                  Thinking...
                </summary>
                <div className="mt-1.5 max-h-36 overflow-y-auto text-[11px] leading-relaxed text-[#52566B] font-mono whitespace-pre-wrap">
                  {streamingThinking}
                </div>
              </details>
            )}
            {formattedStreamingMarkdown ? (
              <MathMarkdown
                content={formattedStreamingMarkdown}
                isStreaming
              />
            ) : (
              <p className="text-[13px] text-[#84889C]">
                {streamingThinking
                  ? 'Synthesizing final answer...'
                  : 'Deriving steps & checking IIT traps...'}
              </p>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[18px] bg-[#FCECF4] border border-[#EA36A5]/25 px-4 py-2.5 text-[12.5px] font-medium text-[#9F1764]">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Sticky Input Composer Dock (strictly above bottom nav / keyboard, zero pill row) */}
      <div
        className={`shrink-0 bg-[#F6F5FB]/95 dark:bg-[#0C0C12]/88 backdrop-blur-xl border-t border-[#E8EAF4] dark:border-white/[0.08] px-3 pt-2 ${
          keyboardOpen
            ? 'pb-2'
            : 'pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-3'
        } min-w-0`}
      >
        <div className="bg-white dark:bg-[#171722] rounded-[24px] shadow-sm border border-[#E6E9F5] dark:border-white/[0.10] p-2">
          {(imageDataUrls.length > 0 || compressingImages) && (
            <div className="mb-2 px-1 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="px-2.5 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] tabular-nums">
                  {compressingImages
                    ? 'Compressing images...'
                    : `${imageDataUrls.length} / ${MAX_CHAT_IMAGES} images`}
                </span>
                {imageDataUrls.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setImageDataUrls([])}
                    className="text-[#84889C] hover:text-[#9F1764]"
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
                        className="h-14 w-14 rounded-[12px] object-cover border border-black/10"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setImageDataUrls((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        aria-label={`Remove image ${idx + 1}`}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#0B0B0F] text-white flex items-center justify-center shadow"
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

          <div className="flex items-end gap-1.5 min-w-0">
            {/* Attach Images Button (Always visible on Left) */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach images"
              className="relative shrink-0 w-10 h-10 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] hover:bg-[#ECECFD] dark:hover:bg-white/[0.14] flex items-center justify-center text-[#2B2D38] dark:text-[#CBD0E3] transition-colors ui-press"
            >
              <Paperclip className="w-4 h-4" />
              {imageDataUrls.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#3A42F8] text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow-sm">
                  {imageDataUrls.length}
                </span>
              )}
            </button>

            {/* Auto-growing Center Textarea */}
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="Ask ApnaNil, paste a PYQ, or attach images..."
              className="flex-1 min-w-0 min-h-[40px] max-h-28 overflow-y-auto resize-none bg-transparent text-[14px] leading-snug text-[#0E0E12] dark:text-[#F4F5FA] placeholder:text-[#84889C] dark:placeholder:text-[#6E738D] outline-none py-2 px-1"
            />

            {/* Voice + Pitch-Black Send Button (Always visible on Right) */}
            <div className="shrink-0 flex items-center gap-1">
              <button
                type="button"
                onClick={toggleVoice}
                aria-label="Voice input"
                className={`shrink-0 h-10 rounded-full flex items-center justify-center transition-colors ${
                  listening
                    ? 'px-2.5 gap-1.5 bg-[#FCECF4] text-[#EA36A5]'
                    : 'w-9 hover:bg-[#F4F5FA] text-[#84889C] hover:text-[#0E0E12]'
                }`}
              >
                {listening ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span className="flex items-end gap-0.5 h-3">
                      {[1, 2, 3].map((bar) => (
                        <motion.span
                          key={bar}
                          animate={{ height: ['4px', '12px', '5px'] }}
                          transition={{
                            duration: 0.55,
                            repeat: Infinity,
                            delay: bar * 0.12,
                          }}
                          className="w-0.5 bg-[#EA36A5] rounded-full"
                        />
                      ))}
                    </span>
                  </>
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                disabled={
                  sending ||
                  compressingImages ||
                  (!input.trim() && imageDataUrls.length === 0)
                }
                onClick={() => sendMessage()}
                aria-label="Send prompt"
                className="shrink-0 w-10 h-10 rounded-full bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] flex items-center justify-center disabled:opacity-35 ui-press"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </div>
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
              className="w-full max-w-[340px] bg-white h-full p-5 flex flex-col shadow-floating"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-[18px] font-bold text-[#0E0E12]">
                  Chat History
                </h3>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onNewThread();
                  setHistoryOpen(false);
                }}
                className="w-full h-10 rounded-full bg-[#0B0B0F] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 mb-3"
              >
                <Plus className="w-4 h-4" />
                New Doubt Thread
              </button>

              <div className="flex-1 overflow-y-auto space-y-2">
                {threads.length === 0 ? (
                  <p className="text-[12.5px] text-[#84889C] text-center py-8">
                    No saved chats yet. Ask your first question to persist it automatically.
                  </p>
                ) : (
                  threads.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        onSelectThread(t.id);
                        setHistoryOpen(false);
                      }}
                      className={`w-full p-3 rounded-[18px] text-left border transition-colors ${
                        t.id === activeThreadId
                          ? 'bg-[#ECECFD] border-[#3A42F8]/25'
                          : 'bg-[#F4F5FA] border-transparent hover:bg-[#ECECFD]/60'
                      }`}
                    >
                      <p className="text-[13px] font-bold text-[#0E0E12] truncate">
                        {t.title}
                      </p>
                      <p className="text-[11px] text-[#84889C] truncate mt-0.5">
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
              className="w-full max-w-[430px] bg-white rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[85dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[17px] font-bold text-[#0E0E12]">
                    Tutor Mode &amp; Skills
                  </h3>
                  <p className="text-[11.5px] text-[#84889C]">
                    Choose teaching style, diagrams &amp; active skill
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModeSheetOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Clean Segmented Preference Controls */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-1.5 bg-[#F4F5FA] p-1 rounded-2xl">
                  {(['AIR 10 Professor', 'Sprint Fast'] as const).map((rm) => (
                    <button
                      key={rm}
                      type="button"
                      onClick={() =>
                        onUpdateProfile({ ...profile, responseMode: rm })
                      }
                      className={`h-9 rounded-xl text-[12px] font-semibold transition-all ${
                        profile.responseMode === rm
                          ? 'bg-[#0E0E12] text-white shadow-sm'
                          : 'text-[#62667A]'
                      }`}
                    >
                      {rm === 'AIR 10 Professor' ? 'Professor Depth' : 'Sprint Fast'}
                    </button>
                  ))}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[11px] font-bold text-[#84889C] dark:text-[#A1A6BE]">
                      AI Mode (Fast · Deep · Max)
                    </p>
                    <InfoPopoverButton
                      align="left"
                      title="AI Mode (Fast · Deep · Max)"
                      body="Fast gives instant replies for daily doubts. Deep thinks longer for 2-mark derivations. Max uses maximum reasoning for tricky IIT edge cases."
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 bg-[#F4F5FA] dark:bg-[#1A1A26] p-1 rounded-2xl">
                    {(
                      [
                        { id: 'low', label: 'Fast' },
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
                            ? 'bg-[#0E0E12] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] shadow-sm'
                            : 'text-[#62667A] dark:text-[#A1A6BE]'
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
                        ? 'bg-[#EBF4FF] border-[#3A42F8]/20 text-[#2648B8]'
                        : 'bg-[#F4F5FA] border-transparent text-[#62667A]'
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
                    className="h-9 px-3 rounded-xl bg-[#F4F5FA] text-[12px] font-semibold text-[#0E0E12]"
                  >
                    Lang: {profile.language}
                  </button>
                </div>
              </div>

              {/* Skills Picker & Management */}
              <div className="space-y-2 pt-1 border-t border-black/[0.05]">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-bold text-[#84889C]">
                    Active Skill ({skills.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setModeSheetOpen(false);
                      onOpenAddSkill();
                    }}
                    className="text-[12px] font-semibold text-[#3A42F8] inline-flex items-center gap-1"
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
                            ? 'bg-[#ECECFD]/60 border-[#3A42F8]/25'
                            : 'bg-[#F7F8FC] border-transparent'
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
                          <p className="text-[13px] font-bold text-[#0E0E12] truncate">
                            {sk.name}
                          </p>
                          <p className="text-[11.5px] text-[#84889C] mt-0.5 line-clamp-2">
                            {sk.description}
                          </p>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {sk.isCustom && (
                            <button
                              type="button"
                              onClick={() => void removeSkill(sk.id)}
                              aria-label={`Delete ${sk.name}`}
                              className="w-7 h-7 rounded-lg bg-[#FCECF4] text-[#9F1764] flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {active && (
                            <span className="w-6 h-6 rounded-full bg-[#0E0E12] text-white flex items-center justify-center">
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
