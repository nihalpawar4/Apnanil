'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Mail, Lock, User as UserIcon, X, Sparkles } from 'lucide-react';
import { ApnaNilMascot } from './ApnaNilMascot';
import { AndroidApkSection } from './AndroidApkSection';
import { ThemeToggleButton } from '@/context/ThemeContext';
import {
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '@/lib/firebase';
import {
  BeforeInstallPromptEvent,
  isRunningStandalone,
} from '@/lib/pwaInstall';

export const LoginView: React.FC = () => {
  const [mode, setMode] = useState<'google' | 'email-signin' | 'email-signup'>(
    'google'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [standalone, setStandalone] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  useEffect(() => {
    setStandalone(isRunningStandalone());
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in failed. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password.trim()) {
      setError('Enter both email and password.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'email-signup') {
        await signUpWithEmail(email.trim(), password, name);
      } else {
        await signInWithEmail(email.trim(), password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh bg-gradient-to-b from-[#EEF4FF] via-[#F4F3FF] to-[#FAF3F8] dark:bg-none dark:bg-[#08080C] flex flex-col justify-center px-5 py-8 overflow-y-auto">
      {/* Subtle cobalt ambient radial highlight for both Light & Dark Mode */}
      <div
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(59,130,246,0.14),transparent_62%)] dark:bg-[radial-gradient(ellipse_at_50%_18%,rgba(30,123,255,0.22),transparent_60%)]"
        aria-hidden="true"
      />

      <div className="absolute top-4 right-4 z-20">
        <ThemeToggleButton />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
        className="relative z-10 w-full max-w-[400px] mx-auto space-y-5"
      >
        {/* Top Wordmark + Hero Mascot */}
        <div className="flex flex-col items-center text-center">
          <div className="inline-flex items-start gap-0.5 mb-2">
            <h1 className="text-[28px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F4F5FA] leading-none">
              ApnaNil
            </h1>
            <Sparkles
              className="w-4 h-4 text-[#1E7BFF] dark:text-[#5BB4FF] -mt-0.5 shrink-0"
              aria-hidden="true"
            />
          </div>

          <div className="relative my-2 flex items-center justify-center">
            <ApnaNilMascot size={192} floating fallbackState="idle" />
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ delay: 0.15, duration: 0.3 }}
              className="absolute -top-1 -right-4 sm:-right-6 z-20 rounded-2xl rounded-bl-sm bg-white/90 dark:bg-[#14141F]/90 backdrop-blur-md border border-white/90 dark:border-white/[0.12] px-3 py-1.5 shadow-[0_6px_22px_rgba(37,99,235,0.12)] dark:shadow-[0_6px_22px_rgba(0,0,0,0.5)] max-w-[132px] text-left"
            >
              <p className="text-[11px] font-bold leading-snug text-[#0E0E12] dark:text-[#F4F5FA]">
                Ready to crack GATE 2027?
              </p>
            </motion.div>
          </div>

          <h2 className="text-[23px] sm:text-[25px] font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F4F5FA] leading-[1.2] max-w-[300px] mt-1">
            Your AIR 10 journey starts with a simple prompt!
          </h2>
          <p className="text-[12.5px] font-medium text-[#5C6075] dark:text-[#A1A6BE] mt-1.5">
            GATE CSE 2027 • 12 Subjects, PYQs &amp; IITM Mentor
          </p>
        </div>

        {/* Strict Firebase Auth Actions */}
        <div className="space-y-3">
          {error && (
            <div className="rounded-[18px] bg-[#FCECF4] dark:bg-rose-500/15 border border-[#EA36A5]/25 dark:border-rose-400/25 px-3.5 py-2.5 text-[12px] font-medium text-[#9F1764] dark:text-rose-300 text-center">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogle}
            className="w-full h-12 rounded-full bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] shadow-[0_8px_24px_rgba(11,11,15,0.18)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2.5 text-[14px] font-semibold disabled:opacity-60 ui-press"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            {loading && mode === 'google' ? 'Signing in...' : 'Continue with Google'}
          </button>

          {mode === 'google' ? (
            <div className="space-y-2.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('email-signin');
                }}
                className="w-full h-11 rounded-full bg-white/85 dark:bg-[#14141F]/90 backdrop-blur-md border border-black/[0.06] dark:border-white/[0.10] hover:bg-white dark:hover:bg-[#1A1A28] text-[13.5px] font-semibold text-[#0E0E12] dark:text-[#F4F5FA] flex items-center justify-center gap-2 shadow-sm ui-press"
              >
                <Mail className="w-4 h-4 text-[#5C6075] dark:text-[#A1A6BE]" />
                Sign in with Email
              </button>
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('email-signup');
                  }}
                  className="text-[12.5px] font-semibold text-[#1E7BFF] dark:text-[#5BB4FF] hover:underline py-1"
                >
                  New aspirant? Create an account
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleEmailAuth}
              className="rounded-[24px] bg-white/90 dark:bg-[#12121A]/90 backdrop-blur-xl border border-black/[0.05] dark:border-white/[0.08] p-4 space-y-2.5 shadow-sm"
            >
              {mode === 'email-signup' && (
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#84889C] dark:text-[#A1A6BE] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Full name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-10 pl-10 pr-3.5 rounded-[14px] bg-[#F4F5FA] dark:bg-[#1A1A26] border border-transparent dark:border-white/[0.1] text-[13.5px] text-[#0E0E12] dark:text-[#F4F5FA] outline-none"
                  />
                </div>
              )}

              <div className="relative">
                <Mail className="w-4 h-4 text-[#84889C] dark:text-[#A1A6BE] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  placeholder="aspirant@iitmadras.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-10 pl-10 pr-3.5 rounded-[14px] bg-[#F4F5FA] dark:bg-[#1A1A26] border border-transparent dark:border-white/[0.1] text-[13.5px] text-[#0E0E12] dark:text-[#F4F5FA] outline-none"
                />
              </div>

              <div className="relative">
                <Lock className="w-4 h-4 text-[#84889C] dark:text-[#A1A6BE] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 pl-10 pr-3.5 rounded-[14px] bg-[#F4F5FA] dark:bg-[#1A1A26] border border-transparent dark:border-white/[0.1] text-[13.5px] text-[#0E0E12] dark:text-[#F4F5FA] outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-full bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] font-semibold text-[13px] flex items-center justify-center gap-1.5 ui-press"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : mode === 'email-signup'
                      ? 'Create Account'
                      : 'Sign In'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center justify-between text-[11.5px] pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode(
                      mode === 'email-signin' ? 'email-signup' : 'email-signin'
                    );
                  }}
                  className="font-semibold text-[#1E7BFF] dark:text-[#5BB4FF]"
                >
                  {mode === 'email-signin' ? 'Create account' : 'Back to Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('google');
                  }}
                  className="text-[#84889C] dark:text-[#A1A6BE]"
                >
                  Use Google Sign-In
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Direct App Install / Download Card (Hidden inside standalone APK/PWA) */}
        {!standalone && (
          <div className="rounded-[22px] bg-white/75 dark:bg-[#12121A]/85 backdrop-blur-md border border-black/[0.04] dark:border-white/[0.08] p-3.5">
            <AndroidApkSection
              deferredPrompt={deferredPrompt}
              onPromptUsed={() => setDeferredPrompt(null)}
              onShowGuide={() => setInstallGuideOpen(true)}
            />
          </div>
        )}
      </motion.div>

      {/* 1-Step Add to Home Screen Guide Modal */}
      <AnimatePresence>
        {installGuideOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 dark:bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-4"
            onClick={() => setInstallGuideOpen(false)}
          >
            <motion.div
              initial={{ y: 30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] max-h-[85dvh] overflow-y-auto bg-white dark:bg-[#12121A] border border-black/[0.05] dark:border-white/[0.08] rounded-[28px] p-5 shadow-floating space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[17px] font-bold text-[#0E0E12] dark:text-[#F4F5FA]">
                  Add to Home Screen
                </h3>
                <button
                  type="button"
                  onClick={() => setInstallGuideOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] text-[#0E0E12] dark:text-[#F4F5FA] flex items-center justify-center ui-press"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-[13px] text-[#2B2D38] dark:text-[#CBD0E3] leading-relaxed">
                Install <strong>ApnaNil</strong> as a full-screen standalone app with zero browser bars:
              </p>
              <ul className="text-[12.5px] text-[#2B2D38] dark:text-[#CBD0E3] space-y-1.5 bg-[#F4F5FA] dark:bg-[#1A1A26] rounded-[18px] p-3.5">
                <li>
                  <strong>Android Chrome:</strong> Tap browser menu (3 dots) →{' '}
                  <strong>Install app</strong> / <strong>Add to Home screen</strong>.
                </li>
                <li>
                  <strong>iPhone Safari:</strong> Tap Share →{' '}
                  <strong>Add to Home Screen</strong>.
                </li>
              </ul>
              <button
                type="button"
                onClick={() => setInstallGuideOpen(false)}
                className="w-full h-11 rounded-full bg-[#0B0B0F] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] text-[13px] font-semibold ui-press"
              >
                Got it
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
