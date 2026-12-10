'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  SlidersHorizontal,
  Plus,
  LogOut,
  Settings,
  Image as ImageIcon,
  Trash2,
  AlertTriangle,
  Loader2,
  Brain,
  ChevronRight,
  Bell,
  CalendarClock,
  RefreshCw,
  Download,
  Info,
} from 'lucide-react';
import { ThemePreference, useTheme } from '@/context/ThemeContext';
import { useScheduledTasks } from '@/context/ScheduledTasksContext';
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
  APK_DOWNLOAD_FILENAME,
  APK_DOWNLOAD_URL,
  ApkAvailability,
  BeforeInstallPromptEvent,
  checkAndroidApkAvailability,
  isRunningStandalone,
  triggerPwaInstallPrompt,
} from '@/lib/pwaInstall';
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
  const { tasks: scheduledTasks, openTasksDrawer } = useScheduledTasks();
  const activeScheduledCount = scheduledTasks.filter(
    (t) =>
      t.status === 'pending' ||
      t.status === 'running' ||
      (t.status === 'completed' && !t.notified)
  ).length;
  const [standalone, setStandalone] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [apkHintOpen, setApkHintOpen] = useState(false);
  const [blockedHintOpen, setBlockedHintOpen] = useState(false);
  const [apkStatus, setApkStatus] = useState<ApkAvailability>({
    checking: true,
    available: false,
    sizeLabel: null,
  });
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [memorySheetOpen, setMemorySheetOpen] = useState(false);
  const [memoryCount, setMemoryCount] = useState(0);
  const [notifPerm, setNotifPerm] = useState<AppNotificationPermission>('default');
  useEffect(() => {
    if (open) {
      setNotifPerm(getNotificationPermissionState());
      setBlockedHintOpen(false);
      checkAndroidApkAvailability().then((status) => setApkStatus(status));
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
            className="w-full max-w-[430px] glass-sheet rounded-t-[30px] sm:rounded-[28px] p-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] shadow-floating space-y-4 max-h-[86dvh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-blue-500/12 dark:bg-[#2997FF]/18 text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center">
                  <Settings className="w-4 h-4" strokeWidth={1.75} />
                </div>
                <h3 className="text-[17px] font-bold text-[#0E0E12] dark:text-[#F5F5F7]">
                  App Settings
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Settings"
                className="w-8 h-8 rounded-full glass-inset text-[#0E0E12] dark:text-[#F5F5F7] flex items-center justify-center shrink-0 ui-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Compact Single-Row Live Status Pill */}
            <div className="space-y-1.5">
              <div className="rounded-full glass-pill px-3.5 py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 text-[11.5px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        cloudStatus === 'active'
                          ? 'bg-emerald-500'
                          : 'bg-[#2563EB] dark:bg-[#2997FF]'
                      }`}
                    />
                    <span>Cloud Sync</span>
                  </span>
                  <span className="text-[#7C849E] dark:text-[#6E6E73]">·</span>
                  <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        aiHealth?.ok
                          ? 'bg-emerald-500'
                          : aiHealth?.ok === false
                            ? 'bg-rose-500'
                            : 'bg-[#2563EB] dark:bg-[#2997FF]'
                      }`}
                    />
                    <span className="truncate">
                      SubQ Savant
                      {aiHealth?.checking
                        ? ' · Checking...'
                        : aiHealth?.ok
                          ? ` · ${
                              (aiHealth.latencyMs || 1) < 1000
                                ? `${aiHealth.latencyMs || 1}ms`
                                : `${((aiHealth.latencyMs || 1000) / 1000).toFixed(2)}s`
                            }`
                          : ''}
                    </span>
                  </span>
                </div>

                <button
                  type="button"
                  disabled={aiHealth?.checking}
                  onClick={() => void runAiSpeedDiagnostic()}
                  aria-label="Ping SubQ AI speed"
                  title="Test SubQ AI speed"
                  className="w-7 h-7 rounded-full glass-inset text-[#2563EB] dark:text-[#2997FF] flex items-center justify-center shrink-0 disabled:opacity-50 ui-press"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${aiHealth?.checking ? 'animate-spin' : ''}`}
                    strokeWidth={1.75}
                  />
                </button>
              </div>

              {aiHealth && !aiHealth.checking && !aiHealth.ok && (
                <p className="px-2 text-[11px] font-medium text-rose-600 dark:text-rose-300 truncate">
                  {aiHealth.error || `SubQ HTTP ${aiHealth.status || 500}`}
                </p>
              )}
            </div>

            {/* Group 1 — PREFERENCES */}
            <div className="space-y-1.5">
              <p className="px-1 text-[10.5px] font-bold tracking-wider uppercase text-[#7C849E] dark:text-[#6E6E73]">
                Preferences
              </p>
              <div className="glass-card !rounded-[22px] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                {/* Appearance */}
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    Appearance
                  </span>
                  <div className="glass-inset p-0.5 rounded-xl grid grid-cols-3 gap-0.5">
                    {(
                      [
                        { id: 'light', label: 'Light' },
                        { id: 'dark', label: 'Dark' },
                        { id: 'system', label: 'Auto' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTheme(opt.id as ThemePreference)}
                        className={`h-7 px-2.5 rounded-[10px] text-[11.5px] font-bold transition-colors ${
                          theme === opt.id
                            ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                            : 'text-[#4E5468] dark:text-[#A1A1A6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Language */}
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    Language
                  </span>
                  <div className="glass-inset p-0.5 rounded-xl grid grid-cols-2 gap-0.5">
                    {(['English', 'Hinglish'] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() =>
                          onUpdateProfile({ ...profile, language: lang })
                        }
                        className={`h-7 px-2.5 rounded-[10px] text-[11.5px] font-bold transition-colors ${
                          profile.language === lang
                            ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                            : 'text-[#4E5468] dark:text-[#A1A1A6]'
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Teaching Style */}
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    Teaching Style
                  </span>
                  <div className="glass-inset p-0.5 rounded-xl grid grid-cols-2 gap-0.5">
                    {(
                      [
                        { id: 'AIR 10 Professor', label: 'Professor' },
                        { id: 'Sprint Fast', label: 'Sprint' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() =>
                          onUpdateProfile({ ...profile, responseMode: mode.id })
                        }
                        className={`h-7 px-2.5 rounded-[10px] text-[11.5px] font-bold transition-colors ${
                          profile.responseMode === mode.id
                            ? 'bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] shadow-sm'
                            : 'text-[#4E5468] dark:text-[#A1A1A6]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Visual Diagrams (iOS Switch) */}
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                      Visual Diagrams
                    </p>
                    <p className="text-[11px] text-[#7C849E] dark:text-[#6E6E73]">
                      Mermaid trace trees
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={profile.diagramMode === 'Visual Diagrams ON'}
                    aria-label="Toggle Visual Diagrams"
                    onClick={() =>
                      onUpdateProfile({
                        ...profile,
                        diagramMode:
                          profile.diagramMode === 'Visual Diagrams ON'
                            ? 'Skip Diagrams'
                            : 'Visual Diagrams ON',
                      })
                    }
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                      profile.diagramMode === 'Visual Diagrams ON'
                        ? 'bg-[#2563EB] dark:bg-[#2997FF]'
                        : 'bg-black/15 dark:bg-white/20'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                        profile.diagramMode === 'Visual Diagrams ON'
                          ? 'translate-x-5'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Group 2 — AI & PERSONALIZATION */}
            <div className="space-y-1.5">
              <p className="px-1 text-[10.5px] font-bold tracking-wider uppercase text-[#7C849E] dark:text-[#6E6E73]">
                AI &amp; Personalization
              </p>
              <div className="glass-card !rounded-[22px] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setMemorySheetOpen(true)}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    <Brain className="w-4 h-4 text-[#2563EB] dark:text-[#2997FF] shrink-0" strokeWidth={1.75} />
                    AI Memory
                  </span>
                  <span className="flex items-center gap-1 text-[12px] font-semibold text-[#7C849E] dark:text-[#A1A1A6] tabular-nums">
                    {memoryCount} saved
                    <ChevronRight className="w-4 h-4 opacity-70" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openTasksDrawer();
                  }}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    <CalendarClock className="w-4 h-4 text-[#2563EB] dark:text-[#2997FF] shrink-0" strokeWidth={1.75} />
                    Scheduled Tasks
                  </span>
                  <span className="flex items-center gap-1 text-[12px] font-semibold text-[#7C849E] dark:text-[#A1A1A6] tabular-nums">
                    {activeScheduledCount} active
                    <ChevronRight className="w-4 h-4 opacity-70" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPersonalization();
                  }}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    <SlidersHorizontal className="w-4 h-4 text-[#2563EB] dark:text-[#2997FF] shrink-0" strokeWidth={1.75} />
                    Sprint Plan
                  </span>
                  <span className="flex items-center gap-1 text-[12px] font-semibold text-[#7C849E] dark:text-[#A1A1A6] tabular-nums">
                    Day {profile.sprintDay}/50
                    <ChevronRight className="w-4 h-4 opacity-70" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAvatarPicker();
                  }}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    <ImageIcon className="w-4 h-4 text-[#2563EB] dark:text-[#2997FF] shrink-0" strokeWidth={1.75} />
                    Profile &amp; Avatar
                  </span>
                  <span className="flex items-center gap-1 text-[12px] font-semibold text-[#7C849E] dark:text-[#A1A1A6]">
                    Customize
                    <ChevronRight className="w-4 h-4 opacity-70" />
                  </span>
                </button>
              </div>
            </div>

            {/* Group 3 — NOTIFICATIONS & ANDROID APP */}
            <div className="space-y-1.5">
              <p className="px-1 text-[10.5px] font-bold tracking-wider uppercase text-[#7C849E] dark:text-[#6E6E73]">
                Notifications &amp; Android App
              </p>
              <div className="glass-card !rounded-[22px] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                {/* Notifications Row */}
                <div className="px-3.5 py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2.5 text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                      <Bell className="w-4 h-4 text-[#2563EB] dark:text-[#2997FF] shrink-0" strokeWidth={1.75} />
                      Notifications
                    </span>

                    {notifPerm === 'granted' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void sendAppNotification({
                            title: 'ApnaNil Reminder Check',
                            body: 'Notifications are active on this device.',
                          })
                        }
                        className="h-7 px-3 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11.5px] font-bold ui-press"
                      >
                        Enabled
                      </button>
                    ) : notifPerm === 'default' ? (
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
                        className="h-7 px-3 rounded-full bg-blue-500/15 dark:bg-[#2997FF]/20 text-[#2563EB] dark:text-[#2997FF] text-[11.5px] font-bold ui-press"
                      >
                        Enable
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setBlockedHintOpen((v) => !v)}
                        className="h-7 px-3 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11.5px] font-bold inline-flex items-center gap-1 ui-press"
                      >
                        Blocked
                        <Info className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {blockedHintOpen && (
                    <p className="text-[11px] text-[#7C849E] dark:text-[#A1A1A6] pl-6">
                      Allow notifications for this site in your browser or Android Site Settings.
                    </p>
                  )}
                </div>

                {/* Android App Row */}
                <div className="px-3.5 py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7] truncate">
                        ApnaNil.apk
                      </span>
                      <span className="text-[11px] font-medium text-[#7C849E] dark:text-[#6E6E73] tabular-nums shrink-0">
                        {apkStatus.sizeLabel ||
                          (apkStatus.checking
                            ? 'Checking...'
                            : standalone
                              ? 'Installed'
                              : 'PWA Ready')}
                      </span>
                    </div>

                    {apkStatus.available ? (
                      <a
                        href={APK_DOWNLOAD_URL}
                        download={APK_DOWNLOAD_FILENAME}
                        onClick={() => setApkHintOpen(true)}
                        className="h-7 px-3 rounded-full bg-[#0E0E12] dark:bg-[#F5F5F7] text-white dark:text-[#000000] text-[11.5px] font-bold inline-flex items-center gap-1 shrink-0 ui-press"
                      >
                        <Download className="w-3 h-3" />
                        Download
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          triggerPwaInstallPrompt({
                            deferredPrompt,
                            onPromptUsed: () => setDeferredPrompt(null),
                            onShowGuide: () => setGuideOpen((v) => !v),
                          })
                        }
                        className="h-7 px-3 rounded-full glass-pill text-[#2563EB] dark:text-[#2997FF] text-[11.5px] font-bold shrink-0 ui-press"
                      >
                        Install App
                      </button>
                    )}
                  </div>

                  {apkHintOpen && (
                    <p className="text-[11px] text-[#7C849E] dark:text-[#A1A1A6]">
                      Open the downloaded APK and allow &lsquo;Install from this source&rsquo; if prompted.
                    </p>
                  )}

                  {guideOpen && (
                    <p className="text-[11px] text-[#2563EB] dark:text-[#2997FF]">
                      In your browser menu, tap Install app or Add to Home Screen.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Group 4 — DATA & ACCOUNT */}
            <div className="space-y-1.5">
              <p className="px-1 text-[10.5px] font-bold tracking-wider uppercase text-[#7C849E] dark:text-[#6E6E73]">
                Data
              </p>
              <div className="glass-card !rounded-[22px] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                {onResetProgress && (
                  <div className="px-3.5 py-2.5">
                    {!resetConfirmOpen ? (
                      <button
                        type="button"
                        onClick={() => setResetConfirmOpen(true)}
                        className="w-full py-0.5 flex items-center justify-between gap-2 text-rose-600 dark:text-rose-400 text-[13px] font-semibold"
                      >
                        <span className="flex items-center gap-2.5">
                          <Trash2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                          Reset All Progress
                        </span>
                        <ChevronRight className="w-4 h-4 opacity-70" />
                      </button>
                    ) : (
                      <div className="space-y-2 py-0.5">
                        <p className="text-[11.5px] font-semibold text-rose-600 dark:text-rose-300 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          Wipe all tests, streaks, notes, syllabus progress, and local cache back to 0?
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={resetting}
                            onClick={() => setResetConfirmOpen(false)}
                            className="h-8 rounded-full glass-inset text-[#0E0E12] dark:text-[#F5F5F7] text-[12px] font-semibold"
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
                            className="h-8 rounded-full bg-rose-600 text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                          >
                            {resetting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Confirm Reset
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSignOut();
                    onClose();
                  }}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <span className="flex items-center gap-2.5 text-[13px] font-semibold text-[#0E0E12] dark:text-[#F5F5F7]">
                    <LogOut className="w-4 h-4 text-[#7C849E] dark:text-[#A1A1A6] shrink-0" strokeWidth={1.75} />
                    Sign Out
                  </span>
                  <span className="text-[11.5px] font-medium text-[#7C849E] dark:text-[#6E6E73] truncate max-w-[160px]">
                    {userLabel || 'Aspirant'}
                  </span>
                </button>
              </div>
            </div>

            {/* Quiet Minimal Footer */}
            <p className="text-center text-[11px] font-medium text-[#7C849E] dark:text-[#6E6E73] pt-0.5">
              ApnaNil · {ANDROID_PACKAGE_ID} · subq-savant-1.4
            </p>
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
