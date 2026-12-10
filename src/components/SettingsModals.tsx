'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, SlidersHorizontal, Plus, LogOut, Settings, Image as ImageIcon, Cloud, HardDrive, Smartphone, Trash2, AlertTriangle, Loader2, Zap, CheckCircle2, Brain, ChevronRight, Sun, Moon, Monitor, Bell } from 'lucide-react';
import { ThemePreference, useTheme } from '@/context/ThemeContext';
import {
  AppNotificationPermission,
  getNotificationPermissionState,
  requestAppNotifications,
  sendAppNotification,
} from '@/lib/notifications';
import { AISkill, SkillColorTone, UserProfile } from '@/types';
import {
  CloudSyncStatus,
  getCloudSyncStatus,
  subscribeCloudSyncStatus,
} from '@/lib/dbClient';
import { getFirebaseClient } from '@/lib/firebase';
import { fetchWithFirebaseAuth, getAuthHeaders } from '@/lib/authHeaders';
import { loadAiMemory } from '@/lib/storageService';
import {
  ANDROID_PACKAGE_ID,
  BeforeInstallPromptEvent,
  isRunningStandalone,
} from '@/lib/pwaInstall';
import { AndroidApkSection } from './AndroidApkSection';
import { AiMemorySheet } from './AiMemorySheet';

function useModalBodyLock(open: boolean) {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
}

/* -------------------------------------------------------------------------- */
/* Clean Settings Modal (Personalization, Language, Diagrams, APK, Reset)     */
/* -------------------------------------------------------------------------- */
interface SettingsModalProps {
  open: boolean;
  uid?: string;
  profile: UserProfile;
  userLabel?: string | null;
  onClose: () => void;
  onUpdateProfile: (next: UserProfile) => void;
  onOpenPersonalization: () => void;
  onOpenAvatarPicker: () => void;
  onResetProgress?: () => Promise<void>;
  onSignOut: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  uid,
  profile,
  userLabel,
  onClose,
  onUpdateProfile,
  onOpenPersonalization,
  onOpenAvatarPicker,
  onResetProgress,
  onSignOut,
}) => {
  const { theme, setTheme } = useTheme();
  const [standalone, setStandalone] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [memorySheetOpen, setMemorySheetOpen] = useState(false);
  const [memoryCount, setMemoryCount] = useState(0);
  const [notifPerm, setNotifPerm] = useState<AppNotificationPermission>('default');
  useEffect(() => {
    if (open) {
      setNotifPerm(getNotificationPermissionState());
    }
  }, [open]);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>(() =>
    getCloudSyncStatus()
  );

  useEffect(() => {
    if (!open && typeof window === 'undefined') return;
    const refreshMemCount = () => {
      loadAiMemory(uid)
        .then((doc) => setMemoryCount(doc.facts.length))
        .catch(() => {});
    };
    if (open) refreshMemCount();
    window.addEventListener('apnanil:memory-updated', refreshMemCount);
    return () => {
      window.removeEventListener('apnanil:memory-updated', refreshMemCount);
    };
  }, [open, uid]);
  const [aiHealth, setAiHealth] = useState<{
    checking: boolean;
    ok?: boolean;
    status?: number;
    latencyMs?: number;
    model?: string;
    keyConfigured?: boolean;
    error?: string;
  } | null>(null);

  const runAiSpeedDiagnostic = async () => {
    setAiHealth({ checking: true });
    try {
      const authHeaders = await getAuthHeaders(false);
      if (!authHeaders.Authorization) {
        setAiHealth({
          checking: false,
          ok: false,
          status: 401,
          error: 'Sign in first to run authenticated SubQ check.',
        });
        return;
      }
      const res = await fetchWithFirebaseAuth(`/api/ai/health?t=${Date.now()}`, {
        method: 'POST',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: number;
        latencyMs?: number;
        model?: string;
        keyConfigured?: boolean;
        error?: string;
      };
      setAiHealth({
        checking: false,
        ok: Boolean(data.ok),
        status: data.status ?? res.status,
        latencyMs: data.latencyMs,
        model: data.model || 'subq-savant-1.4',
        keyConfigured: data.keyConfigured,
        error: data.error,
      });
    } catch (err) {
      setAiHealth({
        checking: false,
        ok: false,
        status: 500,
        error: err instanceof Error ? err.message : 'Diagnostic request failed',
      });
    }
  };

  useModalBodyLock(open);

  useEffect(() => {
    setStandalone(isRunningStandalone());
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    const unsubSync = subscribeCloudSyncStatus((s) => setCloudStatus(s));
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      unsubSync();
    };
  }, []);

  return (
    <>
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] glass-sheet rounded-t-[30px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[85dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center">
                  <Settings className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[17px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                    App Settings
                  </h3>
                  <p className="text-[11.5px] text-[#7C849E] dark:text-[#A1A1A6]">
                    SubQ AIR 10 Engine &amp; Account Preferences
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full glass-inset text-[#0E0E12] dark:text-[#F5F5F7] flex items-center justify-center shrink-0 ui-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* System Status & SubQ Speed Check */}
            <div className="rounded-[18px] glass-inset p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#84889C]">
                  System Status • apna-nil
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 ${
                    cloudStatus === 'active'
                      ? 'bg-[#E7F8EE] text-[#177A48]'
                      : 'bg-[#ECECFD] text-[#3A42F8]'
                  }`}
                >
                  {cloudStatus === 'active' ? (
                    <Cloud className="w-3 h-3" />
                  ) : (
                    <HardDrive className="w-3 h-3" />
                  )}
                  {cloudStatus === 'active'
                    ? 'Cloud Sync: Active'
                    : 'Cloud Sync: Local Fallback'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-black/[0.04]">
                <div className="min-w-0">
                  <p className="text-[12px] font-bold text-[#0E0E12]">
                    SubQ AI Engine
                  </p>
                  <p className="text-[11px] text-[#84889C] truncate">
                    Model: subq-savant-1.4
                  </p>
                </div>
                <button
                  type="button"
                  disabled={aiHealth?.checking}
                  onClick={() => void runAiSpeedDiagnostic()}
                  className="h-8 px-3 rounded-xl bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[11.5px] font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60 ui-press"
                >
                  {aiHealth?.checking ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5 text-[#FCECF4] dark:text-[#3A42F8]" />
                  )}
                  {aiHealth?.checking ? 'Pinging...' : 'Test AI Speed'}
                </button>
              </div>

              {aiHealth && !aiHealth.checking && (
                <div
                  className={`rounded-xl px-3 py-2 text-[11.5px] font-semibold flex items-start gap-1.5 ${
                    aiHealth.ok
                      ? 'bg-[#E7F8EE] text-[#177A48]'
                      : 'bg-[#FCECF4] text-[#9F1764]'
                  }`}
                >
                  {aiHealth.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span className="break-words">
                    {aiHealth.ok
                      ? `SubQ Connected · ${
                          (aiHealth.latencyMs || 1) < 1000
                            ? `${aiHealth.latencyMs || 1} ms`
                            : `${((aiHealth.latencyMs || 1000) / 1000).toFixed(2)} s`
                        } (${aiHealth.model})`
                      : aiHealth.error || `SubQ HTTP ${aiHealth.status || 500}`}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              {/* Appearance Theme Picker */}
              <div className="rounded-[18px] glass-inset p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                      Appearance
                    </p>
                    <p className="text-[11px] text-[#7C849E] dark:text-[#A1A1A6]">
                      Watery Light Glass, Pitch-Black Dark, or Auto
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-[#2563EB] dark:text-[#2997FF] capitalize">
                    {theme === 'system' ? 'Auto' : theme}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 glass-card !rounded-xl p-1">
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'system', label: 'Auto', icon: Monitor },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTheme(opt.id as ThemePreference)}
                        className={`h-8 rounded-lg text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors ui-press ${
                          active
                            ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000]'
                            : 'text-[#4E5468] dark:text-[#A1A1A6]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Language */}
              <div className="flex items-center justify-between p-3.5 rounded-[18px] bg-[#F4F5FA]">
                <div>
                  <p className="text-[13px] font-bold text-[#0E0E12]">Language</p>
                  <p className="text-[11px] text-[#84889C]">
                    Explanations in English or Hinglish
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProfile({
                      ...profile,
                      language: profile.language === 'English' ? 'Hinglish' : 'English',
                    })
                  }
                  className="h-8 px-3.5 rounded-full bg-white text-[12px] font-bold text-[#3A42F8] shadow-sm"
                >
                  {profile.language}
                </button>
              </div>

              {/* Visual Diagrams Toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-[18px] bg-[#F4F5FA]">
                <div>
                  <p className="text-[13px] font-bold text-[#0E0E12]">
                    Visual Diagrams
                  </p>
                  <p className="text-[11px] text-[#84889C]">
                    Mermaid flowcharts &amp; trace trees
                  </p>
                </div>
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
                  className={`h-8 px-3 rounded-full text-[11.5px] font-bold shadow-sm ${
                    profile.diagramMode === 'Visual Diagrams ON'
                      ? 'bg-[#EBF4FF] text-[#2648B8]'
                      : 'bg-white text-[#84889C]'
                  }`}
                >
                  {profile.diagramMode === 'Visual Diagrams ON' ? 'ON' : 'Skipped'}
                </button>
              </div>

              {/* Response Mode Toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-[18px] bg-[#F4F5FA]">
                <div>
                  <p className="text-[13px] font-bold text-[#0E0E12]">
                    Teaching Depth
                  </p>
                  <p className="text-[11px] text-[#84889C]">
                    Professor (full derivation) vs Sprint
                  </p>
                </div>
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
                  className="h-8 px-3 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[11.5px] font-bold"
                >
                  {profile.responseMode === 'AIR 10 Professor' ? 'Professor' : 'Sprint'}
                </button>
              </div>

              {/* Customize Avatars */}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAvatarPicker();
                }}
                className="w-full h-11 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#0E0E12] text-[13px] font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <ImageIcon className="w-4 h-4 text-[#3A42F8]" />
                Customize Avatars &amp; Upload Photo
              </button>

              {/* Personalization Button */}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPersonalization();
                }}
                className="w-full h-11 rounded-full bg-[#ECECFD] text-[#3A42F8] text-[13px] font-bold flex items-center justify-center gap-2"
              >
                <SlidersHorizontal className="w-4 h-4" />
                Edit Sprint Personalization (Day {profile.sprintDay}/50)
              </button>

              {/* ApnaNil AI Memory Manager Row */}
              <button
                type="button"
                onClick={() => setMemorySheetOpen(true)}
                className="w-full px-4 h-11 rounded-full bg-[#F4F5FA] hover:bg-[#ECECFD] text-[#0E0E12] text-[13px] font-bold flex items-center justify-between gap-2 transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Brain className="w-4 h-4 text-[#3A42F8] shrink-0" />
                  <span className="truncate">ApnaNil AI Memory</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2 py-0.5 rounded-full bg-white text-[11px] font-bold text-[#3A42F8] tabular-nums shadow-sm">
                    {memoryCount} saved
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#84889C]" />
                </span>
              </button>

              {/* Notifications Toggle Row */}
              <div className="rounded-[20px] glass-inset p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Bell className="w-4 h-4 text-[#2563EB] dark:text-[#2997FF] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                        Notifications
                      </p>
                      <p className="text-[11px] text-[#4E5468] dark:text-[#A1A1A6] truncate">
                        Alerts for scheduled notes &amp; completed tests
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${
                      notifPerm === 'granted'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : notifPerm === 'denied'
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : 'glass-pill text-[#4E5468] dark:text-[#A1A1A6]'
                    }`}
                  >
                    {notifPerm === 'granted'
                      ? 'Enabled'
                      : notifPerm === 'denied'
                        ? 'Blocked in Browser'
                        : notifPerm === 'unsupported'
                          ? 'Unsupported'
                          : 'Off'}
                  </span>
                </div>

                {notifPerm === 'default' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await requestAppNotifications();
                      setNotifPerm(next);
                      if (next === 'granted') {
                        await sendAppNotification({
                          title: 'ApnaNil Notifications Ready',
                          body: 'You will be alerted when scheduled notes or tests finish.',
                        });
                      }
                    }}
                    className="w-full h-9 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[12px] font-bold flex items-center justify-center gap-1.5 ui-press"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    Enable Notifications
                  </button>
                )}

                {notifPerm === 'granted' && (
                  <button
                    type="button"
                    onClick={() =>
                      void sendAppNotification({
                        title: 'ApnaNil Reminder Check',
                        body: 'Notifications are active on this device.',
                      })
                    }
                    className="w-full h-9 rounded-full glass-pill text-[12px] font-semibold text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center gap-1.5 ui-press"
                  >
                    Send Test Notification
                  </button>
                )}

                {notifPerm === 'denied' && (
                  <p className="text-[11px] text-rose-700 dark:text-rose-300">
                    Notifications are blocked by browser/OS settings. Allow site notifications in browser Site Settings to enable alerts.
                  </p>
                )}
              </div>

              {/* Android App / Download APK Section */}
              <div className="rounded-[20px] bg-[#FAF9FE] border border-black/[0.04] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12.5px] font-bold text-[#0E0E12] flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#3A42F8]" />
                    Android App
                  </p>
                  {standalone && (
                    <span className="px-2 py-0.5 rounded-full bg-[#E7F8EE] text-[#177A48] text-[10.5px] font-bold">
                      Installed App Mode
                    </span>
                  )}
                </div>
                <AndroidApkSection
                  deferredPrompt={deferredPrompt}
                  onPromptUsed={() => setDeferredPrompt(null)}
                  onShowGuide={() => setGuideOpen(!guideOpen)}
                  showSecondaryPwaButton={false}
                />
              </div>

              {guideOpen && (
                <p className="rounded-[14px] bg-[#EBF4FF] p-3 text-[12px] text-[#2648B8]">
                  In your mobile browser menu, tap <strong>Install app</strong> or{' '}
                  <strong>Add to Home Screen</strong> for full-screen standalone mode.
                </p>
              )}

              {/* App Info */}
              <div className="rounded-[18px] bg-[#F4F5FA] p-3.5 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[12px] font-bold text-[#0E0E12]">App Info</span>
                <span className="text-[11px] font-mono font-semibold text-[#84889C] break-all">
                  Package ID: {ANDROID_PACKAGE_ID}
                </span>
              </div>

              {/* Reset All Progress to Zero */}
              {onResetProgress && (
                <div className="rounded-[18px] bg-[#FCECF4]/75 border border-[#EA36A5]/20 p-3.5 space-y-2">
                  {!resetConfirmOpen ? (
                    <button
                      type="button"
                      onClick={() => setResetConfirmOpen(true)}
                      className="w-full h-10 rounded-full bg-white text-[#9F1764] text-[12.5px] font-bold flex items-center justify-center gap-1.5 border border-[#EA36A5]/20"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Reset All Progress to Zero
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[12px] font-semibold text-[#9F1764] flex items-start gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        Wipe all tests, streaks, notes, syllabus progress, and local cache back to 0?
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={resetting}
                          onClick={() => setResetConfirmOpen(false)}
                          className="h-9 rounded-full bg-white text-[#2B2D38] text-[12px] font-semibold"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={resetting}
                          onClick={async () => {
                            setResetting(true);
                            try {
                              await onResetProgress();
                              setMemoryCount(0);
                              setResetConfirmOpen(false);
                              onClose();
                            } finally {
                              setResetting(false);
                            }
                          }}
                          className="h-9 rounded-full bg-[#9F1764] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                        >
                          {resetting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Confirm Reset
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onSignOut();
                onClose();
              }}
              className="w-full h-11 rounded-full bg-[#FCECF4] text-[#9F1764] text-[13px] font-semibold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sign out ({userLabel || 'Aspirant'})
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    <AiMemorySheet
      open={memorySheetOpen}
      uid={uid}
      onClose={() => setMemorySheetOpen(false)}
      onCountChange={setMemoryCount}
    />
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* Personalization Modal                                                      */
/* -------------------------------------------------------------------------- */
interface PersonalizationModalProps {
  open: boolean;
  profile: UserProfile;
  onClose: () => void;
  onSave: (next: UserProfile) => void;
}

export const PersonalizationModal: React.FC<PersonalizationModalProps> = ({
  open,
  profile,
  onClose,
  onSave,
}) => {
  const [targetRank, setTargetRank] = useState(profile.targetRank);
  const [focusSubject, setFocusSubject] = useState(profile.focusSubject);
  const [weakInput, setWeakInput] = useState(profile.weakSubjects.join(', '));
  const [sprintDay, setSprintDay] = useState(profile.sprintDay);
  const [dailyGoalHours, setDailyGoalHours] = useState(profile.dailyGoalHours);

  useModalBodyLock(open);

  useEffect(() => {
    setTargetRank(profile.targetRank);
    setFocusSubject(profile.focusSubject);
    setWeakInput(profile.weakSubjects.join(', '));
    setSprintDay(profile.sprintDay);
    setDailyGoalHours(profile.dailyGoalHours);
  }, [profile, open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] glass-sheet rounded-t-[30px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[85dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#FCECF4] text-[#EA36A5] flex items-center justify-center">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[17px] font-bold text-[#0E0E12]">
                    Sprint Personalization
                  </h3>
                  <p className="text-[11.5px] text-[#84889C]">
                    Saved in real time to Firestore
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11.5px] font-semibold text-[#84889C] block mb-1">
                  Target Rank &amp; Score
                </label>
                <input
                  type="text"
                  value={targetRank}
                  onChange={(e) => setTargetRank(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11.5px] font-semibold text-[#84889C] block mb-1">
                    Sprint Day (1–50)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={sprintDay}
                    onChange={(e) =>
                      setSprintDay(Math.max(1, Math.min(50, Number(e.target.value) || 1)))
                    }
                    className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] font-bold text-[#0E0E12] outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11.5px] font-semibold text-[#84889C] block mb-1">
                    Daily Goal (Hours)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={dailyGoalHours}
                    onChange={(e) =>
                      setDailyGoalHours(
                        Math.max(1, Math.min(16, Number(e.target.value) || 6))
                      )
                    }
                    className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] font-bold text-[#0E0E12] outline-none tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11.5px] font-semibold text-[#84889C] block mb-1">
                  Today&apos;s Focus Subject
                </label>
                <input
                  type="text"
                  value={focusSubject}
                  onChange={(e) => setFocusSubject(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] font-semibold text-[#0E0E12] outline-none"
                />
              </div>

              <div>
                <label className="text-[11.5px] font-semibold text-[#84889C] block mb-1">
                  Weak Subjects (comma separated)
                </label>
                <input
                  type="text"
                  value={weakInput}
                  onChange={(e) => setWeakInput(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] text-[#0E0E12] outline-none"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const startMs = Date.now() - Math.max(0, sprintDay - 1) * 86400000;
                onSave({
                  ...profile,
                  targetRank: targetRank.trim() || 'AIR 1–10 (90+ / 100)',
                  focusSubject: focusSubject.trim() || 'OS & Algo',
                  weakSubjects: weakInput
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .slice(0, 12),
                  sprintDay,
                  sprintStartDate: new Date(startMs).toISOString().slice(0, 10),
                  dailyGoalHours,
                });
                onClose();
              }}
              className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13.5px] font-semibold"
            >
              Save Personalization
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/* -------------------------------------------------------------------------- */
/* Add Custom Skill Modal                                                     */
/* -------------------------------------------------------------------------- */
interface AddSkillModalProps {
  open: boolean;
  onClose: () => void;
  onAddSkill: (skill: AISkill) => void;
}

export const AddSkillModal: React.FC<AddSkillModalProps> = ({
  open,
  onClose,
  onAddSkill,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [tone, setTone] = useState<SkillColorTone>('ice');
  useModalBodyLock(open);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    onAddSkill({
      id: `custom-${Date.now()}`,
      name: name.trim(),
      description: description.trim() || 'Custom GATE CSE 2027 skill',
      prompt: prompt.trim(),
      colorTone: tone,
      isCustom: true,
    });
    setName('');
    setDescription('');
    setPrompt('');
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] glass-sheet rounded-t-[30px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating max-h-[85dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-full bg-[#EBF4FF] text-[#3A42F8] flex items-center justify-center">
                  <Plus className="w-4 h-4" />
                </div>
                <h3 className="text-[17px] font-bold text-[#0E0E12]">
                  Add Custom Skill
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[#F4F5FA] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <input
                type="text"
                required
                placeholder="Skill Name (e.g., C Pointer Memory Trace)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] text-[#0E0E12] outline-none"
              />

              <input
                type="text"
                placeholder="Short subtitle"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full h-11 px-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] text-[#0E0E12] outline-none"
              />

              <textarea
                rows={3}
                required
                placeholder="System instruction for ApnaNil when this skill is selected..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full p-3.5 rounded-[16px] bg-[#F4F5FA] text-[13px] text-[#0E0E12] outline-none"
              />

              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 'ice', label: 'Ice', bg: 'bg-[#EBF4FF]' },
                    { id: 'lavender', label: 'Lavender', bg: 'bg-[#ECECFD]' },
                    { id: 'blush', label: 'Blush', bg: 'bg-[#FCECF4]' },
                    { id: 'slate', label: 'Slate', bg: 'bg-[#F4F5FA]' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setTone(c.id)}
                    className={`h-9 rounded-full text-[11.5px] font-semibold ${
                      c.bg
                    } ${tone === c.id ? 'ring-2 ring-[#3A42F8]' : 'opacity-80'}`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                className="w-full h-11 rounded-full bg-[#0B0B0F] text-white text-[13.5px] font-semibold"
              >
                Save Skill to Firestore
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
