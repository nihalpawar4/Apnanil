'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Brain,
  Plus,
  Trash2,
  X,
  MessageSquare,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { AiMemoryDocument } from '@/types';
import {
  emptyAiMemory,
  loadAiMemory,
  saveAiMemory,
} from '@/lib/storageService';
import { useToast } from '@/context/ToastContext';

interface AiMemorySheetProps {
  open: boolean;
  uid?: string;
  onClose: () => void;
  onCountChange?: (factsCount: number) => void;
}

export const AiMemorySheet: React.FC<AiMemorySheetProps> = ({
  open,
  uid,
  onClose,
  onCountChange,
}) => {
  const [memory, setMemory] = useState<AiMemoryDocument>(() => emptyAiMemory());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newFactInput, setNewFactInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    loadAiMemory(uid)
      .then((doc) => {
        if (!mounted) return;
        setMemory(doc);
        onCountChange?.(doc.facts.length);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [open, uid, onCountChange]);

  const handleAddFact = async () => {
    const text = newFactInput.trim();
    if (saving) return;
    if (!text) {
      showToast('Enter a memory note first', 'info');
      return;
    }
    setSaving(true);
    try {
      const deduped = [
        text.slice(0, 160),
        ...memory.facts.filter(
          (f) => f.toLowerCase() !== text.toLowerCase()
        ),
      ].slice(0, 25);
      const updated = await saveAiMemory(
        {
          ...memory,
          facts: deduped,
        },
        uid
      );
      setMemory(updated);
      onCountChange?.(updated.facts.length);
      setNewFactInput('');
      setJustSaved(true);
      showToast('Memory saved', 'success');
      window.setTimeout(() => setJustSaved(false), 1200);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFact = async (idx: number) => {
    if (saving) return;
    setSaving(true);
    try {
      const nextFacts = memory.facts.filter((_, i) => i !== idx);
      const updated = await saveAiMemory(
        {
          ...memory,
          facts: nextFacts,
        },
        uid
      );
      setMemory(updated);
      onCountChange?.(updated.facts.length);
      showToast('Memory removed', 'info');
    } finally {
      setSaving(false);
    }
  };

  const handleClearAll = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await saveAiMemory(emptyAiMemory(), uid);
      setMemory(updated);
      onCountChange?.(0);
      setConfirmClear(false);
      showToast('Memory cleared', 'info');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] bg-black/35 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] glass-sheet rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[85dvh] overflow-y-auto overflow-x-hidden min-w-0"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#ECECFD] text-[#3A42F8] flex items-center justify-center shrink-0">
                  <Brain className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[17px] font-bold text-[#0E0E12] truncate">
                    ApnaNil AI Memory
                  </h3>
                  <p className="text-[11.5px] text-[#84889C] truncate">
                    Persistent cross-session facts &amp; recall
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI memory sheet"
                className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* + Add Custom Memory */}
            <div className="space-y-1.5">
              <label
                htmlFor="custom-memory-input"
                className="text-[11.5px] font-bold text-[#84889C] block"
              >
                Add Custom Memory
              </label>
              <div className="flex items-center gap-2 min-w-0">
                <input
                  id="custom-memory-input"
                  type="text"
                  value={newFactInput}
                  onChange={(e) => setNewFactInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddFact();
                    }
                  }}
                  placeholder="e.g., Teach OS & DBMS in Hinglish with shortcuts"
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#F4F5FA] text-[12.5px] text-[#0E0E12] placeholder:text-[#84889C] outline-none"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleAddFact()}
                  className={`h-10 px-3.5 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[12px] font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-50 ui-press ${
                    !newFactInput.trim() ? 'opacity-50' : ''
                  }`}
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Saving...
                    </>
                  ) : justSaved ? (
                    'Saved ✓'
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      Save
                    </>
                  )}
                </button>
              </div>
            </div>

            {loading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-[12.5px] text-[#84889C]">
                <Loader2 className="w-4 h-4 animate-spin text-[#3A42F8]" />
                Loading memory...
              </div>
            ) : (
              <>
                {/* What ApnaNil Remembers About You */}
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] font-bold text-[#0E0E12]">
                      What ApnaNil Remembers About You ({memory.facts.length}/25)
                    </p>
                  </div>

                  {memory.facts.length === 0 ? (
                    <div className="rounded-2xl bg-[#F4F5FA] p-3.5 text-[12px] text-[#84889C]">
                      No saved facts yet. Ask doubts in ApnaNil AI or add a custom study preference above.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {memory.facts.map((fact, idx) => (
                        <div
                          key={`${idx}-${fact.slice(0, 20)}`}
                          className="rounded-2xl bg-[#FAF9FE] border border-black/[0.04] px-3.5 py-2.5 flex items-start justify-between gap-2.5 min-w-0"
                        >
                          <p className="text-[12.5px] text-[#2B2D38] leading-snug break-words min-w-0">
                            {fact}
                          </p>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDeleteFact(idx)}
                            aria-label="Delete fact"
                            className="w-6 h-6 rounded-full bg-white text-[#84889C] hover:text-[#9F1764] flex items-center justify-center shrink-0 border border-black/[0.05]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Session Recall */}
                <div className="space-y-2 min-w-0">
                  <p className="text-[12px] font-bold text-[#0E0E12] flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[#3A42F8]" />
                    Recent Session Recall ({memory.recentSessions.length}/8)
                  </p>

                  {memory.recentSessions.length === 0 ? (
                    <div className="rounded-2xl bg-[#F4F5FA] p-3.5 text-[12px] text-[#84889C]">
                      No recent study sessions summarized yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {memory.recentSessions.map((sess) => (
                        <div
                          key={sess.chatId}
                          className="rounded-2xl bg-[#F4F5FA] p-3 space-y-1 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-bold text-[#0E0E12] truncate">
                              {sess.topic}
                            </span>
                            <span className="text-[10.5px] font-semibold text-[#84889C] shrink-0 tabular-nums">
                              {sess.date}
                            </span>
                          </div>
                          <p className="text-[12px] text-[#2B2D38] leading-snug break-words">
                            {sess.summary}
                          </p>
                          {sess.unresolvedDoubt && (
                            <p className="text-[11px] font-semibold text-[#9F1764] break-words">
                              Open doubt: {sess.unresolvedDoubt}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Clear All Memory */}
                {(memory.facts.length > 0 ||
                  memory.recentSessions.length > 0 ||
                  Boolean(memory.lastStudyGoal)) && (
                  <div className="rounded-[18px] bg-[#FCECF4]/75 border border-[#EA36A5]/20 p-3 space-y-2">
                    {!confirmClear ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        className="w-full h-9 rounded-full bg-white text-[#9F1764] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 border border-[#EA36A5]/20"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear All Memory
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11.5px] font-semibold text-[#9F1764] flex items-start gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          Clear all saved AI memory facts and session recall?
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => setConfirmClear(false)}
                            className="h-9 rounded-full bg-white text-[#2B2D38] text-[12px] font-semibold"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleClearAll()}
                            className="h-9 rounded-full bg-[#0B0B0F] text-white text-[12px] font-bold"
                          >
                            {saving ? 'Clearing...' : 'Confirm Clear'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
