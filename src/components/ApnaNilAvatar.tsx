'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ApnaNilLogo } from './ApnaNilLogo';

interface ApnaNilAvatarProps {
  src?: string;
  fallbackLabel?: string;
  size?: 32 | 36 | 44 | 72;
  state?: 'idle' | 'thinking' | 'trap-alert';
  onClick?: () => void;
  className?: string;
}

export const ApnaNilAvatar: React.FC<ApnaNilAvatarProps> = ({
  src,
  fallbackLabel,
  size = 44,
  state = 'idle',
  onClick,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const ringState =
    state === 'trap-alert'
      ? 'ring-2 ring-[#EA36A5]'
      : state === 'thinking'
        ? 'ring-2 ring-[#3A42F8]'
        : 'ring-2 ring-white dark:ring-white/15';

  const useCustomEmblem = !src || src === 'monogram:AN' || src === 'emblem:apnanil' || imgFailed;
  const isMonogramIitm = src === 'monogram:IITM' && !imgFailed;

  const content = isMonogramIitm ? (
    <div
      className={`w-full h-full bg-[#0B0B0F] dark:bg-[#1E1E2E] text-[#ECECFD] dark:text-[#A5B4FC] dark:border dark:border-white/[0.1] font-extrabold tracking-tight flex items-center justify-center select-none ${
        size >= 72 ? 'text-[16px]' : 'text-[10px]'
      }`}
    >
      IITM
    </div>
  ) : useCustomEmblem ? (
    <div className="w-full h-full flex items-center justify-center bg-[#FAF3F8] dark:bg-[#1A1A26]">
      <ApnaNilLogo size={size} />
    </div>
  ) : (
    <img
      src={src}
      alt={fallbackLabel || 'Profile avatar'}
      width={size}
      height={size}
      onError={() => setImgFailed(true)}
      className="w-full h-full object-cover rounded-full select-none bg-[#ECECFD]"
      draggable={false}
    />
  );

  const wrapperClass = `relative shrink-0 rounded-full overflow-hidden shadow-sm ${ringState} ${
    onClick ? 'cursor-pointer active:scale-95 transition-transform' : ''
  } ${className}`;

  if (onClick) {
    return (
      <motion.button
        type="button"
        onClick={onClick}
        aria-label="Customize avatar"
        animate={
          state === 'thinking'
            ? { scale: [1, 1.05, 1] }
            : state === 'trap-alert'
              ? { scale: [1, 1.07, 1] }
              : { scale: 1 }
        }
        transition={{
          duration: state === 'idle' ? 0.25 : 1.5,
          repeat: state === 'idle' ? 0 : Infinity,
          ease: 'easeInOut',
        }}
        style={{ width: size, height: size }}
        className={wrapperClass}
      >
        {content}
      </motion.button>
    );
  }

  return (
    <motion.div
      animate={
        state === 'thinking'
          ? { scale: [1, 1.04, 1] }
          : state === 'trap-alert'
            ? { scale: [1, 1.06, 1] }
            : { scale: 1 }
      }
      transition={{
        duration: state === 'idle' ? 0.25 : 1.6,
        repeat: state === 'idle' ? 0 : Infinity,
        ease: 'easeInOut',
      }}
      style={{ width: size, height: size }}
      className={wrapperClass}
    >
      {content}
    </motion.div>
  );
};
