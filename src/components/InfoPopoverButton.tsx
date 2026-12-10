'use client';

import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';

interface InfoPopoverButtonProps {
  title: string;
  body: string;
  align?: 'left' | 'right';
  className?: string;
}

export const InfoPopoverButton: React.FC<InfoPopoverButtonProps> = ({
  title,
  body,
  align = 'right',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative inline-flex shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Explain ${title}`}
        aria-expanded={open}
        className="w-6 h-6 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] border border-black/[0.06] dark:border-white/[0.12] flex items-center justify-center text-[#84889C] dark:text-[#A1A6BE] hover:text-[#0E0E12] dark:hover:text-[#F4F5FA] ui-press"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={title}
          className={`ui-sheet-panel absolute top-full mt-2 z-40 w-64 max-w-[82vw] rounded-[18px] bg-white dark:bg-[#171722] border border-black/[0.08] dark:border-white/[0.12] shadow-xl p-3.5 text-left ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-start justify-between gap-2 mb-1">
            <p className="text-[12px] font-bold text-[#0E0E12] dark:text-[#F4F5FA] leading-snug">
              {title}
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close explanation"
              className="w-5 h-5 rounded-full bg-[#F4F5FA] dark:bg-white/[0.08] flex items-center justify-center text-[#84889C] dark:text-[#A1A6BE] shrink-0 ui-press"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <p className="text-[11.5px] leading-relaxed text-[#52566B] dark:text-[#A1A6BE]">
            {body}
          </p>
        </div>
      )}
    </div>
  );
};
