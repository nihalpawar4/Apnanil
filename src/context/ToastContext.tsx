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
          className="fixed left-1/2 -translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 z-[70] px-4 pointer-events-none max-w-[calc(100vw-2rem)]"
        >
          <div
            key={toast.id}
            className="ui-sheet-panel pointer-events-auto rounded-full bg-[#0E0E12] dark:bg-[#F4F5FA] text-white dark:text-[#08080C] border border-black/[0.08] dark:border-white/[0.12] px-4 py-2 text-[12.5px] font-semibold shadow-floating flex items-center gap-2 max-w-full"
          >
            {toast.variant === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 dark:text-rose-600 shrink-0" />
            ) : toast.variant === 'info' ? (
              <Info className="w-4 h-4 text-indigo-300 dark:text-indigo-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#86EFAC] dark:text-[#177A48] shrink-0" />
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
