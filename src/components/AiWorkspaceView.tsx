'use client';

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Paperclip,
  Image as ImageIcon,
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
} from 'lucide-react';
import {
  AISkill,
  AiReturnTarget,
  ChatMessage,
  ChatThread,
  PendingAiQuestion,
  SavedNote,
  UserProfile,
} from '@/types';
import {
  buildQuestionAiPrompt,
  formatSourcePillLabel,
} from '@/lib/questionFormat';
import { ApnaNilAvatar } from './ApnaNilAvatar';
import { MathMarkdown } from './MathMarkdown';
import { MermaidDiagram } from './MermaidDiagram';

interface AiWorkspaceViewProps {
  profile: UserProfile;
  skills: AISkill[];
  threads: ChatThread[];
  activeThreadId: string;
  messages: ChatMessage[];
  pendingPrompt: string | null;
  pendingSkillId: string | null;
  pendingQuestion?: PendingAiQuestion | null;
  onClearPending: () => void;
  onClearPendingQuestion?: () => void;
  onReturnFromAi?: (target: AiReturnTarget) => void;
  onSelectThread: (threadId: string) => void;
  onNewThread: () => void;
  onPersistTurn: (params: {
    thread: ChatThread;
    newMessages: ChatMessage[];
    allMessages: ChatMessage[];
    activateThread?: boolean;
  }) => void;
  onUpdateProfile: (next: UserProfile) => void;
  onSaveNote: (note: SavedNote) => void;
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

export const AiWorkspaceView: React.FC<AiWorkspaceViewProps> = ({
  profile,
  skills,
  threads,
  activeThreadId,
  messages,
  pendingPrompt,
  pendingSkillId,
  pendingQuestion,
  onClearPending,
  onClearPendingQuestion,
  onReturnFromAi,
  onSelectThread,
  onNewThread,
  onPersistTurn,
  onUpdateProfile,
  onSaveNote,
  onGenerateTopicTest,
  onOpenAddSkill,
  onOpenPersonalization,
  onOpenAvatarPicker,
}) => {
  const [input, setInput] = useState('');
  const [activeSkillId, setActiveSkillId] = useState<string>(
    pendingSkillId || skills[0]?.id || 'air10-academy'
  );
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [streamingContent, setStreamingContent] = useState<string>('');
  const [listening, setListening] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [activeReturnTarget, setActiveReturnTarget] =
    useState<AiReturnTarget | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<BrowserSpeechRec | null>(null);
  const processedRequestIdRef = useRef<string | null>(null);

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
    onClearPendingQuestion?.();

    void sendMessage(promptText, {
      newThreadId: `chat-${Date.now()}`,
      sourceLabel,
      subjectOverride: pendingQuestion.subject,
      skillIdOverride: targetSkillId,
      isAutoQuestion: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages.length, sending, streamingContent]);

  const activeSkill =
    skills.find((s) => s.id === activeSkillId) || skills[0] || null;

  const showToast = (msg: string) => {
    setSavedToast(msg);
    setTimeout(() => setSavedToast(null), 2200);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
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
      setErrorMsg('Voice input is not supported in this browser.');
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

  const sendMessage = async (
    overrideText?: string,
    autoOpts?: {
      newThreadId?: string;
      sourceLabel?: string;
      subjectOverride?: string;
      skillIdOverride?: string;
      isAutoQuestion?: boolean;
    }
  ) => {
    const text = (overrideText ?? input).trim();
    if (!text && !imageDataUrl) return;
    if (sending && !autoOpts?.isAutoQuestion) return;

    const targetThreadId = autoOpts?.newThreadId || activeThreadId;
    const baseMessages = autoOpts?.newThreadId ? [] : messages;
    const usedSkill =
      skills.find((s) => s.id === (autoOpts?.skillIdOverride || activeSkillId)) ||
      activeSkill;

    setErrorMsg(null);
    setStreamingContent('');
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text || 'Analyze this GATE CSE question image.',
      imageDataUrl: autoOpts?.newThreadId ? undefined : imageDataUrl,
      sourceLabel: autoOpts?.sourceLabel,
      isAutoQuestion: autoOpts?.isAutoQuestion,
      createdAt: new Date().toISOString(),
    };

    const nextAll = [...baseMessages, userMsg];
    const currentThread: ChatThread = {
      id: targetThreadId,
      title: autoOpts?.sourceLabel
        ? `${autoOpts.sourceLabel}`
        : baseMessages.length === 0
          ? userMsg.content.slice(0, 48)
          : threads.find((t) => t.id === targetThreadId)?.title ||
            userMsg.content.slice(0, 48),
      skillId: usedSkill?.id || 'air10-academy',
      subject: autoOpts?.subjectOverride || profile.focusSubject,
      messageCount: nextAll.length,
      lastMessagePreview: userMsg.content.slice(0, 120),
      createdAt:
        threads.find((t) => t.id === targetThreadId)?.createdAt ||
        new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    onPersistTurn({
      thread: currentThread,
      newMessages: [userMsg],
      allMessages: nextAll,
      activateThread: Boolean(autoOpts?.newThreadId),
    });

    if (!overrideText) setInput('');
    const imgPayload = autoOpts?.newThreadId ? undefined : imageDataUrl;
    if (!autoOpts?.newThreadId) setImageDataUrl(undefined);
    setSending(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: nextAll,
          userText: userMsg.content,
          imageDataUrl: imgPayload,
          activeSkill: usedSkill,
          profile,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }

      if (!res.body) {
        throw new Error('Empty streaming body');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuf = '';
      let rawStream = '';
      let finalParsed: {
        content?: string;
        trapAlert?: string;
        formulaBlock?: string;
        shortcutLabel?: string;
        syllabusTag?: string;
        revisionNote?: string;
        mermaidCode?: string;
      } | null = null;

      while (true) {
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
            if (payload.delta) {
              rawStream += payload.delta;
              setStreamingContent(rawStream);
            }
            if (payload.done && payload.parsed) {
              finalParsed = payload.parsed;
            }
          } catch (e) {
            if (e instanceof Error && e.message !== 'Unexpected end of JSON input') {
              // ignore malformed chunk
            }
          }
        }
      }

      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: finalParsed?.content || rawStream || 'Response ready.',
        trapAlert: finalParsed?.trapAlert,
        formulaBlock: finalParsed?.formulaBlock,
        shortcutLabel: finalParsed?.shortcutLabel,
        syllabusTag: finalParsed?.syllabusTag,
        revisionNote: finalParsed?.revisionNote,
        mermaidCode: finalParsed?.mermaidCode,
        skillName: usedSkill?.name,
        createdAt: new Date().toISOString(),
      };

      const finalAll = [...nextAll, botMsg];
      setStreamingContent('');
      onPersistTurn({
        thread: {
          ...currentThread,
          messageCount: finalAll.length,
          lastMessagePreview: (botMsg.trapAlert || botMsg.content).slice(0, 120),
          updatedAt: new Date().toISOString(),
        },
        newMessages: [botMsg],
        allMessages: finalAll,
        activateThread: Boolean(autoOpts?.newThreadId),
      });
    } catch (err) {
      setStreamingContent('');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to connect to SubQ route.');
    } finally {
      setSending(false);
    }
  };

  const hasTrap = messages.some((m) => Boolean(m.trapAlert));
  const avatarState = sending ? 'thinking' : hasTrap ? 'trap-alert' : 'idle';

  const getChipColor = (tone: AISkill['colorTone'], active: boolean) => {
    if (active) return 'bg-[#0B0B0F] text-white border-[#0B0B0F]';
    if (tone === 'ice') return 'bg-[#EBF4FF] text-[#0E0E12] border-transparent';
    if (tone === 'lavender') return 'bg-[#ECECFD] text-[#0E0E12] border-transparent';
    if (tone === 'blush') return 'bg-[#FCECF4] text-[#0E0E12] border-transparent';
    return 'bg-[#F4F5FA] text-[#0E0E12] border-transparent';
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-5.2rem)] md:h-[calc(100dvh-1.5rem)] relative max-w-full min-w-0">
      {/* Top Bar */}
      <header className="pt-2 pb-2.5 space-y-2 shrink-0 min-w-0">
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
              <h1 className="text-[18px] font-extrabold tracking-tight text-[#0E0E12] truncate">
                ApnaNil AI
              </h1>
              <p className="text-[11.5px] font-semibold text-[#3A42F8] truncate">
                {activeSkill?.name || 'GATE CSE 2027 — AIR 10 ACADEMY'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="h-9 px-3 rounded-full bg-white border border-black/[0.06] shadow-sm text-[12px] font-semibold text-[#0E0E12] flex items-center gap-1.5"
            >
              <History className="w-3.5 h-3.5 text-[#3A42F8]" />
              <span>Chats</span>
            </button>

            <button
              type="button"
              onClick={onNewThread}
              aria-label="New chat thread"
              className="w-9 h-9 rounded-full bg-[#0B0B0F] text-white flex items-center justify-center"
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenPersonalization}
              aria-label="Personalization settings"
              className="w-9 h-9 rounded-full bg-white border border-black/[0.06] flex items-center justify-center text-[#2B2D38]"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode / Diagram / Language Quick Toggles */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {activeReturnTarget && onReturnFromAi && (
            <button
              type="button"
              onClick={() => onReturnFromAi(activeReturnTarget)}
              className="h-7 px-3 rounded-full bg-[#0B0B0F] text-white text-[11px] font-bold shrink-0 flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              {activeReturnTarget.reviewTestId
                ? 'Back to Review'
                : activeReturnTarget.resumeExam
                  ? 'Back to Test'
                  : 'Back to PYQ Bank'}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onUpdateProfile({
                ...profile,
                responseMode:
                  profile.responseMode === 'AIR 10 Professor'
                    ? 'Sprint Fast'
                    : 'AIR 10 Professor',
              })
            }
            className={`h-7 px-3 rounded-full text-[11px] font-bold shrink-0 border transition-colors ${
              profile.responseMode === 'AIR 10 Professor'
                ? 'bg-[#ECECFD] text-[#3A42F8] border-[#3A42F8]/20'
                : 'bg-[#FCECF4] text-[#9F1764] border-[#EA36A5]/20'
            }`}
          >
            {profile.responseMode === 'AIR 10 Professor' ? 'Professor' : 'Sprint'}
          </button>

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
            className={`h-7 px-3 rounded-full text-[11px] font-bold shrink-0 border transition-colors ${
              profile.diagramMode === 'Visual Diagrams ON'
                ? 'bg-[#EBF4FF] text-[#2648B8] border-[#3A42F8]/20'
                : 'bg-white text-[#84889C] border-black/[0.06]'
            }`}
          >
            {profile.diagramMode}
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateProfile({
                ...profile,
                language: profile.language === 'English' ? 'Hinglish' : 'English',
              })
            }
            className="h-7 px-3 rounded-full bg-white border border-black/[0.06] text-[11px] font-bold text-[#0E0E12] shrink-0"
          >
            {profile.language}
          </button>

          {savedToast && (
            <span className="h-7 px-3 rounded-full bg-[#E7F8EE] text-[#177A48] text-[11px] font-bold flex items-center gap-1 shrink-0">
              <Check className="w-3 h-3" />
              {savedToast}
            </span>
          )}
        </div>
      </header>

      {/* Scrollable Chat Thread */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto space-y-3.5 pr-0.5 pb-4 min-w-0"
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
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end min-w-0 max-w-full">
                  <div className="max-w-[90%] rounded-[22px] bg-[#0B0B0F] text-white px-4 py-3 text-[13.5px] leading-relaxed shadow-sm space-y-2 min-w-0 overflow-x-hidden">
                    {msg.sourceLabel && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[10.5px] font-bold">
                        {msg.sourceLabel}
                      </span>
                    )}
                    {msg.imageDataUrl && (
                      <img
                        src={msg.imageDataUrl}
                        alt="Attached GATE doubt"
                        className="rounded-[14px] max-h-52 object-contain bg-white/10"
                      />
                    )}
                    <MathMarkdown
                      content={msg.content}
                      inverse
                      className="text-[13.5px]"
                    />
                  </div>
                </div>
              );
            }

            const isLatestBotWithAuto =
              msgIdx === messages.length - 1 &&
              messages.some((m) => m.isAutoQuestion);

            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-2.5 min-w-0"
              >
                {msg.trapAlert && (
                  <div className="hero-gradient rounded-[22px] p-4 text-white shadow-soft">
                    <div className="flex items-center gap-2 mb-1">
                      <AlertTriangle className="w-4 h-4 text-white" />
                      <span className="text-[13px] font-bold">GATE Trap Alert</span>
                    </div>
                    <MathMarkdown
                      content={msg.trapAlert}
                      inverse
                      className="text-[13px]"
                    />
                  </div>
                )}

                <div className="swiss-card p-4 sm:p-5 space-y-3 min-w-0">
                  {msg.formulaBlock && (
                    <div className="rounded-[18px] bg-[#FAF9FE] border border-black/[0.04] p-3.5 min-w-0">
                      <MathMarkdown content={msg.formulaBlock} />
                    </div>
                  )}

                  {msg.mermaidCode &&
                    profile.diagramMode === 'Visual Diagrams ON' && (
                      <MermaidDiagram code={msg.mermaidCode} />
                    )}

                  {msg.content && <MathMarkdown content={msg.content} />}

                  {(msg.shortcutLabel || msg.syllabusTag) && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-[16px] bg-[#F4F5FA] p-3 min-w-0">
                        <p className="text-[11px] text-[#84889C] font-medium">
                          Shortcut
                        </p>
                        <p className="text-[12.5px] font-bold text-[#0E0E12] mt-0.5 truncate">
                          {msg.shortcutLabel || 'Verify Bounds'}
                        </p>
                      </div>
                      <div className="rounded-[16px] bg-[#F4F5FA] p-3 min-w-0">
                        <p className="text-[11px] text-[#84889C] font-medium">
                          Syllabus
                        </p>
                        <p className="text-[12.5px] font-bold text-[#0E0E12] mt-0.5 truncate">
                          {msg.syllabusTag || profile.focusSubject}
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
                        content={msg.revisionNote}
                        className="text-[12.5px] mt-0.5"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-black/[0.05]">
                    <button
                      type="button"
                      onClick={() => {
                        onSaveNote({
                          id: `note-${Date.now()}`,
                          title: msg.syllabusTag || 'Revision Note',
                          category: 'Note',
                          subject:
                            msg.syllabusTag?.split('•')[0]?.trim() ||
                            profile.focusSubject,
                          topic: msg.shortcutLabel || 'Concept Note',
                          content: [msg.formulaBlock, msg.revisionNote || msg.content]
                            .filter(Boolean)
                            .join('\n\n'),
                          createdAt: new Date().toISOString(),
                          updatedAt: new Date().toISOString(),
                        });
                        showToast('Note Saved');
                      }}
                      className="h-7 px-2.5 rounded-full bg-[#F4F5FA] hover:bg-[#EBF4FF] text-[11px] font-semibold text-[#0E0E12] flex items-center gap-1"
                    >
                      <BookMarked className="w-3 h-3 text-[#3A42F8]" />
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
                              msg.syllabusTag?.split('•')[0]?.trim() ||
                              profile.focusSubject,
                            topic: msg.shortcutLabel || 'Examiner Trap',
                            content: msg.trapAlert || '',
                            createdAt: new Date().toISOString(),
                            updatedAt: new Date().toISOString(),
                          });
                          showToast('Trap Saved');
                        }}
                        className="h-7 px-2.5 rounded-full bg-[#FCECF4] text-[11px] font-semibold text-[#9F1764] flex items-center gap-1"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        Save Trap
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        onGenerateTopicTest(msg.syllabusTag || profile.focusSubject)
                      }
                      className="h-7 px-2.5 rounded-full bg-[#ECECFD] text-[11px] font-semibold text-[#3A42F8] flex items-center gap-1"
                    >
                      <Zap className="w-3 h-3" />
                      Make 5-Q Test
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(
                          `I didn't fully grasp that explanation. Please re-explain "${msg.syllabusTag || 'this concept'}" with a completely different everyday analogy and simpler first-principles steps.`
                        )
                      }
                      className="h-7 px-2.5 rounded-full bg-[#F4F5FA] text-[11px] font-semibold text-[#2B2D38] flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Different Analogy
                    </button>
                  </div>

                  {isLatestBotWithAuto && (
                    <div className="flex items-center gap-1.5 flex-wrap pt-1.5">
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
                          onClick={() => sendMessage(chip.prompt)}
                          className={`h-7 px-3 rounded-full text-[11px] font-bold ${chip.tone}`}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })
        )}

        {sending && (
          <div className="swiss-card p-4 space-y-2 min-w-0">
            <p className="text-[11.5px] font-bold text-[#3A42F8]">
              ApnaNil ({profile.responseMode}) streaming...
            </p>
            {streamingContent ? (
              <MathMarkdown content={streamingContent} />
            ) : (
              <p className="text-[13px] text-[#84889C]">
                Deriving steps &amp; checking IIT traps...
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

      {/* Bottom Skill Chips & Floating Pill Composer */}
      <div className="shrink-0 pt-2 pb-[max(0.25rem,env(safe-area-inset-bottom))] space-y-2 min-w-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {skills.map((sk) => {
            const active = sk.id === activeSkill?.id;
            return (
              <button
                key={sk.id}
                type="button"
                onClick={() => setActiveSkillId(sk.id)}
                className={`h-8 px-3 rounded-full text-[11.5px] font-semibold border shrink-0 transition-colors ${getChipColor(
                  sk.colorTone,
                  active
                )}`}
              >
                {sk.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onOpenAddSkill}
            className="h-8 px-3 rounded-full bg-white border border-black/[0.08] text-[11.5px] font-semibold text-[#0E0E12] flex items-center gap-1 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Skill
          </button>
        </div>

        <div className="bg-white rounded-[26px] border border-black/[0.06] shadow-floating p-3">
          {imageDataUrl && (
            <div className="relative inline-block mb-2">
              <img
                src={imageDataUrl}
                alt="Attached PYQ"
                className="h-14 w-14 rounded-[12px] object-cover border border-black/10"
              />
              <button
                type="button"
                onClick={() => setImageDataUrl(undefined)}
                aria-label="Remove image"
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#0B0B0F] text-white flex items-center justify-center"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Ask ApnaNil about GATE CSE 2027, paste a PYQ, or snap a doubt..."
            className="w-full resize-none bg-transparent text-[13.5px] text-[#0E0E12] placeholder:text-[#84889C] outline-none px-1"
          />

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImagePick}
            className="hidden"
          />

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach file or image"
                className="w-8 h-8 rounded-full hover:bg-[#F4F5FA] flex items-center justify-center text-[#84889C] hover:text-[#0E0E12]"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload photo doubt"
                className="w-8 h-8 rounded-full hover:bg-[#F4F5FA] flex items-center justify-center text-[#84889C] hover:text-[#0E0E12]"
              >
                <ImageIcon className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={toggleVoice}
                aria-label="Voice input"
                className={`h-8 px-2.5 rounded-full flex items-center gap-1.5 transition-colors ${
                  listening
                    ? 'bg-[#FCECF4] text-[#EA36A5]'
                    : 'hover:bg-[#F4F5FA] text-[#84889C] hover:text-[#0E0E12]'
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
            </div>

            <button
              type="button"
              disabled={sending || (!input.trim() && !imageDataUrl)}
              onClick={() => sendMessage()}
              aria-label="Send prompt"
              className="w-9 h-9 rounded-full bg-[#0B0B0F] text-white flex items-center justify-center disabled:opacity-35 active:scale-95 transition-transform"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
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
    </div>
  );
};
