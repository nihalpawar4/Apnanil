'use client';

import React, { useId } from 'react';

interface ApnaNilLogoProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  className?: string;
}

/**
 * Custom ApnaNil SVG Brand Emblem:
 * Curved squircle with luminous royal-blue -> violet -> magenta gradient,
 * sharp white geometric gateway peak (abstract "A") crowned with a 4-point
 * IIT precision star. Zero plain letter badges or generic emojis.
 */
export const ApnaNilLogo: React.FC<ApnaNilLogoProps> = ({
  size = 40,
  showWordmark = false,
  subtitle,
  className = '',
}) => {
  const gradId = useId().replace(/:/g, '');

  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 drop-shadow-sm"
      aria-label="ApnaNil Logo"
    >
      <defs>
        <linearGradient
          id={`${gradId}-bg`}
          x1="4"
          y1="4"
          x2="60"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#3B66FF" />
          <stop offset="52%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#E6399B" />
        </linearGradient>
        <linearGradient
          id={`${gradId}-sheen`}
          x1="14"
          y1="6"
          x2="50"
          y2="54"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Curved Squircle Container */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill={`url(#${gradId}-bg)`}
      />
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill={`url(#${gradId}-sheen)`}
      />

      {/* Four-Point Precision Star Crowning the Peak */}
      <path
        d="M32 9.5L34.1 14.3L38.9 16.4L34.1 18.5L32 23.3L29.9 18.5L25.1 16.4L29.9 14.3L32 9.5Z"
        fill="#FFFFFF"
      />

      {/* Geometric Gateway Peak forming Abstract "A" */}
      <path
        d="M17.5 49.5L29.1 24.5C30.2 22.1 33.8 22.1 34.9 24.5L46.5 49.5H40.1L32 31.3L23.9 49.5H17.5Z"
        fill="#FFFFFF"
      />
      {/* Stylized Precision Crossbar / Portal Accent */}
      <path
        d="M25.6 40.6H38.4L36.2 44.8H27.8L25.6 40.6Z"
        fill="#FFFFFF"
        fillOpacity="0.92"
      />
    </svg>
  );

  if (!showWordmark) {
    return <span className={`inline-flex items-center ${className}`}>{svg}</span>;
  }

  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      {svg}
      <span className="min-w-0 text-left leading-tight">
        <span className="block font-extrabold tracking-tight text-[#0E0E12] text-[18px]">
          ApnaNil
        </span>
        {subtitle && (
          <span className="block text-[11px] font-semibold text-[#84889C] truncate">
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
};
