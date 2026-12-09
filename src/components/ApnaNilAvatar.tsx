'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';

interface ApnaNilAvatarProps {
  size?: 36 | 44 | 72;
  state?: 'idle' | 'thinking' | 'trap-alert';
  className?: string;
}

export const ApnaNilAvatar: React.FC<ApnaNilAvatarProps> = ({
  size = 44,
  state = 'idle',
  className = '',
}) => {
  const [src, setSrc] = useState('/apnanil-avatar.png');

  const ringClass =
    state === 'trap-alert'
      ? 'ring-2 ring-[#EA36A5]/50'
      : state === 'thinking'
        ? 'ring-2 ring-[#3A42F8]/40'
        : 'ring-1 ring-black/[0.06]';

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
      className={`relative shrink-0 rounded-full overflow-hidden bg-[#ECECFD] shadow-sm ${ringClass} ${className}`}
    >
      <img
        src={src}
        alt="ApnaNil 3D Mentor Avatar"
        width={size}
        height={size}
        onError={() => {
          if (src !== '/apnanil-avatar.svg') {
            setSrc('/apnanil-avatar.svg');
          }
        }}
        className="w-full h-full object-cover select-none"
        draggable={false}
      />
    </motion.div>
  );
};
