'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onsoundend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface UseVoiceInputOptions {
  lang?: string;
  onKeepTranscript: (transcript: string) => void;
  onSendTranscript: (transcript: string) => void;
  onError?: (message: string) => void;
}

export interface UseVoiceInputResult {
  listening: boolean;
  speechActive: boolean;
  liveTranscript: string;
  startListening: () => void;
  cancelListening: () => void;
  stopAndKeep: () => void;
  stopAndSend: () => void;
}

function getSpeechErrorMessage(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Mic permission blocked — enable microphone in browser settings';
    case 'no-speech':
      return "Didn't catch that — tap mic to try again";
    case 'audio-capture':
      return 'No microphone detected on this device';
    case 'network':
      return 'Voice recognition needs an active connection';
    default:
      return "Didn't catch that — tap mic to try again";
  }
}

/**
 * Mobile-safe SpeechRecognition hook for Android Chrome, iOS Safari, and PWA/TWA:
 * - Never acquires concurrent getUserMedia() audio streams (avoids exclusive Android mic lock).
 * - Accumulates final chunks by result index so words never duplicate on continuous streams.
 * - Supports Cancel (x), Stop & Edit (square), and Send Now (up arrow).
 */
export function useVoiceInput(
  options: UseVoiceInputOptions
): UseVoiceInputResult {
  const {
    lang = 'en-IN',
    onKeepTranscript,
    onSendTranscript,
    onError,
  } = options;

  const [listening, setListening] = useState(false);
  const [speechActive, setSpeechActive] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const finalizedChunksRef = useRef<Map<number, string>>(new Map());
  const combinedRef = useRef('');
  const actionHandledRef = useRef<'none' | 'cancelled' | 'kept' | 'sent'>('none');
  const pendingSendOnEndRef = useRef(false);

  const callbacksRef = useRef({
    onKeepTranscript,
    onSendTranscript,
    onError,
  });
  callbacksRef.current = {
    onKeepTranscript,
    onSendTranscript,
    onError,
  };

  const resetBuffers = useCallback(() => {
    finalizedChunksRef.current.clear();
    combinedRef.current = '';
    setLiveTranscript('');
    setSpeechActive(false);
  }, []);

  useEffect(() => {
    return () => {
      try {
        actionHandledRef.current = 'cancelled';
        recRef.current?.abort();
      } catch {
        // ignore cleanup error
      }
      recRef.current = null;
    };
  }, []);

  const startListening = useCallback(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      callbacksRef.current.onError?.(
        'Voice input is not supported in this browser'
      );
      return;
    }

    // Abort any dangling prior instance before starting cleanly
    if (recRef.current) {
      try {
        actionHandledRef.current = 'cancelled';
        recRef.current.abort();
      } catch {
        // ignore
      }
      recRef.current = null;
    }

    resetBuffers();
    actionHandledRef.current = 'none';
    pendingSendOnEndRef.current = false;

    const rec = new SR();
    rec.lang = lang || 'en-IN';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setListening(true);
    };

    rec.onsoundstart = () => {
      setSpeechActive(true);
    };

    rec.onspeechstart = () => {
      setSpeechActive(true);
    };

    rec.onspeechend = () => {
      setSpeechActive(false);
    };

    rec.onsoundend = () => {
      setSpeechActive(false);
    };

    rec.onresult = (event: SpeechRecognitionEventLike) => {
      setSpeechActive(true);
      const interimParts: string[] = [];
      const startIndex = Math.max(0, event.resultIndex || 0);

      for (let i = startIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript || '';
        if (!piece) continue;
        if (res.isFinal) {
          finalizedChunksRef.current.set(i, piece.trim());
        } else {
          interimParts.push(piece.trim());
        }
      }

      const orderedFinal = Array.from(finalizedChunksRef.current.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, txt]) => txt)
        .filter(Boolean)
        .join(' ');

      const interimText = interimParts.filter(Boolean).join(' ');
      const merged = [orderedFinal, interimText]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      combinedRef.current = merged;
      setLiveTranscript(merged);
    };

    rec.onerror = (evt: SpeechRecognitionErrorEventLike) => {
      const code = evt?.error;
      // Ignore abort fired after explicit cancel / edit / send
      if (code === 'aborted' && actionHandledRef.current !== 'none') {
        return;
      }
      const captured = combinedRef.current.trim();
      setListening(false);
      setSpeechActive(false);
      recRef.current = null;

      if (actionHandledRef.current !== 'none') return;
      if (captured) {
        actionHandledRef.current = 'kept';
        callbacksRef.current.onKeepTranscript(captured);
        resetBuffers();
        return;
      }
      actionHandledRef.current = 'cancelled';
      resetBuffers();
      callbacksRef.current.onError?.(getSpeechErrorMessage(code));
    };

    rec.onend = () => {
      setListening(false);
      setSpeechActive(false);
      recRef.current = null;

      const captured = combinedRef.current.trim();
      const handled = actionHandledRef.current;

      if (handled === 'cancelled' || handled === 'kept' || handled === 'sent') {
        resetBuffers();
        return;
      }

      if (pendingSendOnEndRef.current) {
        pendingSendOnEndRef.current = false;
        resetBuffers();
        if (captured) {
          actionHandledRef.current = 'sent';
          callbacksRef.current.onSendTranscript(captured);
        } else {
          callbacksRef.current.onError?.(
            "Didn't catch that — tap mic to try again"
          );
        }
        return;
      }

      resetBuffers();
      if (captured) {
        actionHandledRef.current = 'kept';
        callbacksRef.current.onKeepTranscript(captured);
      }
    };

    recRef.current = rec;
    try {
      setListening(true);
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
      resetBuffers();
      callbacksRef.current.onError?.(
        'Could not start microphone — tap mic to retry'
      );
    }
  }, [lang, resetBuffers]);

  const cancelListening = useCallback(() => {
    actionHandledRef.current = 'cancelled';
    pendingSendOnEndRef.current = false;
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    recRef.current = null;
    setListening(false);
    resetBuffers();
  }, [resetBuffers]);

  const stopAndKeep = useCallback(() => {
    const captured = combinedRef.current.trim();
    actionHandledRef.current = 'kept';
    pendingSendOnEndRef.current = false;
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    recRef.current = null;
    setListening(false);
    resetBuffers();
    if (captured) {
      callbacksRef.current.onKeepTranscript(captured);
    }
  }, [resetBuffers]);

  const stopAndSend = useCallback(() => {
    const captured = combinedRef.current.trim();
    if (captured) {
      actionHandledRef.current = 'sent';
      pendingSendOnEndRef.current = false;
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
      setListening(false);
      resetBuffers();
      callbacksRef.current.onSendTranscript(captured);
      return;
    }

    // No transcript yet: request stop cleanly and let onend submit any trailing buffered words
    pendingSendOnEndRef.current = true;
    try {
      recRef.current?.stop();
    } catch {
      pendingSendOnEndRef.current = false;
      setListening(false);
      resetBuffers();
      callbacksRef.current.onError?.(
        "Didn't catch that — tap mic to try again"
      );
    }
  }, [resetBuffers]);

  return {
    listening,
    speechActive,
    liveTranscript,
    startListening,
    cancelListening,
    stopAndKeep,
    stopAndSend,
  };
}

/**
 * Strips Markdown, LaTeX delimiters, code blocks, and custom ApnaNil tags
 * so Web Speech synthesis reads explanations naturally.
 */
export function stripMarkdownForSpeech(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\[MERMAID\][\s\S]*?\[\/MERMAID\]/gi, ' diagram omitted. ')
    .replace(/\[(?:\/)?(?:GATE_TRAP|FORMULA|SHORTCUT|SYLLABUS|SHORT_REVISION)\]/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' code block omitted. ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\\(?:textsf|texttt|textbf|textit|textrm|emph|underline|mathrm|frac|sqrt)\{([^}]*)\}/g, ' $1 ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_~>|]+/g, ' ')
    .replace(/[{}^]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface UseReadAloudResult {
  speakingId: string | null;
  toggleSpeak: (id: string, markdownText: string) => void;
  stopSpeaking: () => void;
}

export function useReadAloud(
  onUnsupported?: (msg: string) => void
): UseReadAloudResult {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);

  const stopSpeaking = useCallback(() => {
    activeIdRef.current = null;
    setSpeakingId(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, [stopSpeaking]);

  const toggleSpeak = useCallback(
    (id: string, markdownText: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        onUnsupported?.('Read aloud is not supported in this browser');
        return;
      }

      if (activeIdRef.current === id) {
        stopSpeaking();
        return;
      }

      const cleaned = stripMarkdownForSpeech(markdownText);
      if (!cleaned) return;

      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }

      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = 'en-IN';
      utterance.rate = 1.02;
      utterance.onend = () => {
        if (activeIdRef.current === id) {
          activeIdRef.current = null;
          setSpeakingId(null);
        }
      };
      utterance.onerror = () => {
        if (activeIdRef.current === id) {
          activeIdRef.current = null;
          setSpeakingId(null);
        }
      };

      activeIdRef.current = id;
      setSpeakingId(id);
      window.speechSynthesis.speak(utterance);
    },
    [onUnsupported, stopSpeaking]
  );

  return { speakingId, toggleSpeak, stopSpeaking };
}
