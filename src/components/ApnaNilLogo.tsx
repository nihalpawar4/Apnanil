'use client';

import React from 'react';

interface ApnaNilLogoProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  className?: string;
}

/**
 * Official ApnaNil Brand Mark rendering the high-res 3D mascot + orb icon
 * generated from `public/apnanil-logo-master.png` inside a crisp squircle frame.
 */
export const ApnaNilLogo: React.FC<ApnaNilLogoProps> = ({
  size = 40,
  showWordmark = false,
  subtitle,
  className = '',
}) => {
  const icon = (
    <span
      style={{ width: size, height: size }}
      className="inline-flex items-center justify-center rounded-[28%] overflow-hidden shadow-sm border border-black/[0.06] dark:border-white/[0.12] bg-[#050914] shrink-0 select-none"
    >
      <img
        src="/icons/icon-192.png?v=3"
        alt="ApnaNil"
        width={size}
        height={size}
        className="w-full h-full object-cover"
        draggable={false}
      />
    </span>
  );

  if (!showWordmark) {
    return (
      <span className={`inline-flex items-center shrink-0 ${className}`}>
        {icon}
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      {icon}
      <span className="min-w-0 text-left leading-tight">
        <span className="block font-extrabold tracking-tight text-[#0E0E12] dark:text-[#F5F5F7] text-[18px]">
          ApnaNil
        </span>
        {subtitle && (
          <span className="block text-[11px] font-semibold text-[#84889C] dark:text-[#A1A1A6] truncate">
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
};
