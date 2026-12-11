'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export type ToastVariant = 'info' | 'success' | 'error';

interface ToastState {
  id: number;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);
  const idRef = useRef(0);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'success') => {
      const clean = String(message || '').trim();
      if (!clean) return;
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
      }
      const nextId = ++idRef.current;
      setToast({ id: nextId, message: clean, variant });
      if (typeof window !== 'undefined') {
        timerRef.current = window.setTimeout(() => {
          setToast((prev) => (prev?.id === nextId ? null : prev));
          timerRef.current = null;
        }, 2400);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-[calc(5.2rem+env(safe-area-inset-bottom))] md:bottom-6 z-[85] flex justify-center px-4 pointer-events-none"
        >
          <div
            key={toast.id}
            className="ui-sheet-panel pointer-events-auto w-fit max-w-[min(390px,calc(100vw-24px))] mx-auto rounded-full bg-[#1C1C1E]/92 dark:bg-[#1C1C1E]/95 text-white border border-black/[0.08] dark:border-white/[0.12] backdrop-blur-xl px-4 py-2 text-[13px] font-medium shadow-floating flex items-center gap-2 min-w-0"
          >
            {toast.variant === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : toast.variant === 'info' ? (
              <Info className="w-4 h-4 text-[#60A5FA] shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span className="truncate">{toast.message}</span>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: () => {},
    };
  }
  return ctx;
}
