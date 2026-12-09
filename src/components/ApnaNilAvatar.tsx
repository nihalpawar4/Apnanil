'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';

interface ApnaNilAvatarProps {
  src?: string;
  fallbackLabel?: string;
  size?: 36 | 44 | 72;
  state?: 'idle' | 'thinking' | 'trap-alert';
  onClick?: () => void;
  className?: string;
}

export const ApnaNilAvatar: React.FC<ApnaNilAvatarProps> = ({
  src,
  fallbackLabel = 'AN',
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
        : 'ring-2 ring-white';

  const isMonogramAn = !src || src === 'monogram:AN' || imgFailed;
  const isMonogramIitm = src === 'monogram:IITM' && !imgFailed;
  const fontSize =
    size >= 72
      ? 'text-[22px]'
      : size >= 44
        ? 'text-[13.5px]'
        : 'text-[11px]';

  const content = isMonogramIitm ? (
    <div
      className={`w-full h-full bg-[#0B0B0F] text-[#ECECFD] font-extrabold tracking-tight flex items-center justify-center select-none ${
        size >= 72 ? 'text-[16px]' : 'text-[10px]'
      }`}
    >
      IITM
    </div>
  ) : isMonogramAn ? (
    <div
      className={`w-full h-full hero-gradient text-white font-extrabold tracking-tight flex items-center justify-center select-none ${fontSize}`}
    >
      {fallbackLabel.slice(0, 2).toUpperCase()}
    </div>
  ) : (
    <img
      src={src}
      alt="Profile avatar"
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
          state === 'idle'
            ? { scale: 1 }
            : state === 'thinking'
              ? { scale: [1, 1.045, 1] }
              : { scale: [1, 1.06, 1] }
        }
        transition={
          state === 'idle'
            ? { duration: 0.2 }
            : { duration: 1.5, repeat: Infinity, ease: 'easeInOut' }
        }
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
        state === 'idle'
          ? { scale: 1 }
          : state === 'thinking'
            ? { scale: [1, 1.045, 1] }
            : { scale: [1, 1.06, 1] }
      }
      transition={
        state === 'idle'
          ? { duration: 0.2 }
          : { duration: 1.5, repeat: Infinity, ease: 'easeInOut' }
      }
      style={{ width: size, height: size }}
      className={wrapperClass}
    >
      {content}
    </motion.div>
  );
};
