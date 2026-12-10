'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { BlueParticleOrb, ParticleOrbState } from './BlueParticleOrb';

interface ApnaNilMascotProps {
  /** Pixel box size (width = height). */
  size?: number;
  /** Render soft concentric dotted circular halo behind the mascot (AI empty hero). */
  withDottedHalo?: boolean;
  /** Gently bobbing idle motion on hero screens. */
  floating?: boolean;
  /** Fallback BlueParticleOrb state when mascot image fails or isn't present yet. */
  fallbackState?: ParticleOrbState;
  className?: string;
}

/**
 * Renders the 3D ApnaNil study mascot (`/apnanil-mascot.png`) with transparent cutout
 * and falls back gracefully to the 60fps `BlueParticleOrb` if the image fails to load.
 */
export const ApnaNilMascot: React.FC<ApnaNilMascotProps> = ({
  size = 176,
  withDottedHalo = false,
  floating = true,
  fallbackState = 'idle',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {/* Subtle cobalt ambient wash behind mascot for seamless Light & Dark contrast */}
      <div
        className="pointer-events-none absolute inset-[8%] rounded-full bg-[radial-gradient(circle,rgba(59,130,246,0.22)_0%,rgba(91,180,255,0.08)_55%,transparent_75%)] dark:bg-[radial-gradient(circle,rgba(59,130,246,0.28)_0%,rgba(91,180,255,0.10)_58%,transparent_76%)] blur-xl"
        aria-hidden="true"
      />

      {withDottedHalo && (
        <svg
          viewBox="0 0 200 200"
          className="pointer-events-none absolute -inset-4 w-[calc(100%+2rem)] h-[calc(100%+2rem)] text-[#2563EB]/25 dark:text-[#5BB4FF]/25"
          aria-hidden="true"
        >
          <circle
            cx="100"
            cy="100"
            r="92"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeDasharray="2 6"
          />
          <circle
            cx="100"
            cy="100"
            r="76"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="1.5 5"
            opacity="0.7"
          />
          <circle
            cx="100"
            cy="100"
            r="60"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="1.5 5"
            opacity="0.45"
          />
        </svg>
      )}

      {imgFailed ? (
        <BlueParticleOrb
          size={Math.min(size, 156)}
          state={fallbackState}
        />
      ) : (
        <motion.div
          animate={floating ? { y: [0, -6, 0] } : undefined}
          transition={
            floating
              ? {
                  duration: 3.6,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }
              : undefined
          }
          className="relative z-10 w-full h-full flex items-center justify-center"
        >
          <img
            src="/apnanil-mascot.png"
            alt="ApnaNil AI study mascot"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain drop-shadow-[0_12px_22px_rgba(30,90,210,0.16)] dark:drop-shadow-[0_12px_26px_rgba(30,123,255,0.28)]"
          />
        </motion.div>
      )}
    </div>
  );
};
