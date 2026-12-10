'use client';

import React, { useEffect, useRef } from 'react';

export type ParticleOrbState = 'idle' | 'thinking' | 'listening';

interface BlueParticleOrbProps {
  size?: number;
  state?: ParticleOrbState;
  className?: string;
}

interface SpherePoint {
  x: number;
  y: number;
  z: number;
  isWaveRing: boolean;
  phaseOffset: number;
}

function buildFibonacciSpherePoints(count: number, includeWaveBand: boolean): SpherePoint[] {
  const points: SpherePoint[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    const y = 1 - (i / Math.max(count - 1, 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    points.push({
      x: Math.cos(theta) * radiusAtY,
      y,
      z: Math.sin(theta) * radiusAtY,
      isWaveRing: false,
      phaseOffset: theta,
    });
  }

  // Dense equatorial ribbon points give the signature traveling bright cyan wave crest
  if (includeWaveBand) {
    const ringCount = Math.round(count * 0.24);
    for (let i = 0; i < ringCount; i++) {
      const t = (i / ringCount) * Math.PI * 2;
      const spreadY = ((i % 5) - 2) * 0.055;
      const y = spreadY + Math.sin(t * 2.0) * 0.08;
      const r = Math.sqrt(Math.max(0.05, 1 - y * y));
      points.push({
        x: Math.cos(t) * r,
        y,
        z: Math.sin(t) * r,
        isWaveRing: true,
        phaseOffset: t,
      });
    }
  }

  return points;
}

/**
 * Self-contained 60fps 3D glowing sky-cobalt particle orb with equatorial wave ripple.
 * Pauses animation automatically when tab is hidden and renders a static frame for reduced motion.
 */
export const BlueParticleOrb: React.FC<BlueParticleOrbProps> = ({
  size = 140,
  state = 'idle',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<ParticleOrbState>(state);
  stateRef.current = state;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const padRatio = size <= 36 ? 0.14 : 0.22;
    const logicalSize = size;
    canvas.width = Math.round(logicalSize * dpr);
    canvas.height = Math.round(logicalSize * dpr);

    const isMini = size <= 36;
    const baseCount = isMini ? 350 : 950;
    const points = buildFibonacciSpherePoints(baseCount, !isMini);

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let prefersReduced = reducedMotionQuery.matches;

    let rafId = 0;
    let running = !document.hidden && !prefersReduced;
    let startTime = performance.now();
    let elapsedAtPause = 0;

    const renderFrame = (timeSec: number) => {
      const activeState = stateRef.current;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, logicalSize, logicalSize);

      const cx = logicalSize / 2;
      const cy = logicalSize / 2;
      const baseRadius = (logicalSize * (1 - padRatio * 2)) / 2;

      const speedMul =
        activeState === 'thinking' ? 1.55 : activeState === 'listening' ? 1.25 : 0.45;
      const breathAmp =
        activeState === 'thinking' ? 0.035 : activeState === 'listening' ? 0.055 : 0.012;
      const breath = 1 + Math.sin(timeSec * (activeState === 'listening' ? 4.2 : 2.1)) * breathAmp;
      const sphereRadius = baseRadius * breath;

      // 1. Ambient outer cobalt-periwinkle glow + translucent inner sphere wash
      if (!isMini) {
        const outerGlow = ctx.createRadialGradient(
          cx,
          cy,
          sphereRadius * 0.35,
          cx,
          cy,
          sphereRadius * 1.48
        );
        const glowBoost = activeState === 'idle' ? 0.16 : 0.28;
        outerGlow.addColorStop(0, `rgba(59, 130, 246, ${glowBoost})`);
        outerGlow.addColorStop(0.55, `rgba(91, 180, 255, ${glowBoost * 0.65})`);
        outerGlow.addColorStop(1, 'rgba(30, 123, 255, 0)');
        ctx.fillStyle = outerGlow;
        ctx.beginPath();
        ctx.arc(cx, cy, sphereRadius * 1.48, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft translucent orb core so particles feel grounded on both pastel & obsidian canvases
      const coreGrad = ctx.createRadialGradient(
        cx - sphereRadius * 0.22,
        cy - sphereRadius * 0.24,
        sphereRadius * 0.08,
        cx,
        cy,
        sphereRadius * 1.02
      );
      coreGrad.addColorStop(0, 'rgba(130, 198, 255, 0.34)');
      coreGrad.addColorStop(0.45, 'rgba(56, 134, 255, 0.30)');
      coreGrad.addColorStop(0.85, 'rgba(48, 92, 245, 0.44)');
      coreGrad.addColorStop(1, 'rgba(91, 180, 255, 0.18)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereRadius, 0, Math.PI * 2);
      ctx.fill();

      // Subtle luminous rim halo
      ctx.strokeStyle =
        activeState === 'thinking'
          ? 'rgba(148, 222, 255, 0.45)'
          : activeState === 'listening'
            ? 'rgba(120, 212, 255, 0.52)'
            : 'rgba(110, 192, 255, 0.32)';
      ctx.lineWidth = isMini ? 0.85 : 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereRadius, 0, Math.PI * 2);
      ctx.stroke();

      // 2. 3D rotation & wave parameters
      const rotY = timeSec * 0.55 * speedMul;
      const tiltX = -0.26 + Math.sin(timeSec * 0.42) * 0.08;
      const tiltZ = 0.18;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(tiltX);
      const sinX = Math.sin(tiltX);
      const cosZ = Math.cos(tiltZ);
      const sinZ = Math.sin(tiltZ);

      const waveSpeed = activeState === 'thinking' ? 3.2 : activeState === 'listening' ? 4.4 : 1.8;
      const waveAmp = activeState === 'listening' ? 0.22 : activeState === 'thinking' ? 0.17 : 0.11;

      const projected: Array<{
        px: number;
        py: number;
        z: number;
        r: number;
        alpha: number;
        hotness: number;
      }> = [];

      for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        const waveDisplace =
          Math.sin(pt.phaseOffset * 2.5 - timeSec * waveSpeed) *
          Math.exp(-Math.abs(pt.y) * 3.8) *
          waveAmp;

        const radialPulse = 1 + (pt.isWaveRing ? waveDisplace * 0.75 : waveDisplace * 0.38);
        const px0 = pt.x * radialPulse;
        const py0 = (pt.y + (pt.isWaveRing ? waveDisplace * 0.55 : 0)) * radialPulse;
        const pz0 = pt.z * radialPulse;

        // Rotate around Y
        const x1 = px0 * cosY - pz0 * sinY;
        const z1 = px0 * sinY + pz0 * cosY;

        // Tilt around X
        const y2 = py0 * cosX - z1 * sinX;
        const z2 = py0 * sinX + z1 * cosX;

        // Gentle roll around Z for tilted equatorial ribbon matching mockup
        const x3 = x1 * cosZ - y2 * sinZ;
        const y3 = x1 * sinZ + y2 * cosZ;

        const perspective = 2.6 / (2.6 - z2);
        const px = cx + x3 * sphereRadius * perspective * 0.88;
        const py = cy + y3 * sphereRadius * perspective * 0.88;

        const depthNorm = (z2 + 1) * 0.5; // 0 (back) -> 1 (front)
        const eqProximity = Math.exp(-Math.pow(pt.y * 3.4, 2));
        const crestWave =
          0.5 + 0.5 * Math.sin(pt.phaseOffset * 2.0 - timeSec * waveSpeed + (pt.isWaveRing ? 0.4 : 0));
        const hotness = Math.min(
          1,
          (pt.isWaveRing ? 0.65 : 0.25) * eqProximity + crestWave * eqProximity * 0.75
        );

        const baseDotR = isMini ? 0.42 : 0.78;
        const dotR = baseDotR * (0.55 + depthNorm * 0.85) * (1 + hotness * (pt.isWaveRing ? 0.65 : 0.35));
        const depthAlpha = (0.16 + depthNorm * 0.74) * (0.72 + hotness * 0.28);

        projected.push({
          px,
          py,
          z: z2,
          r: dotR,
          alpha: Math.min(0.98, depthAlpha),
          hotness,
        });
      }

      // Painter's sort back-to-front so bright front crest pops cleanly
      projected.sort((a, b) => a.z - b.z);

      for (let i = 0; i < projected.length; i++) {
        const d = projected[i];
        // Interpolate palette strictly across #1E7BFF -> #5BB4FF -> #D8F0FF
        let red: number;
        let green: number;
        let blue: number;
        if (d.hotness < 0.55) {
          const t = d.hotness / 0.55;
          red = Math.round(30 + (91 - 30) * t);
          green = Math.round(123 + (180 - 123) * t);
          blue = 255;
        } else {
          const t = (d.hotness - 0.55) / 0.45;
          red = Math.round(91 + (216 - 91) * t);
          green = Math.round(180 + (240 - 180) * t);
          blue = 255;
        }

        ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${d.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.px, d.py, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      if (!running) return;
      const elapsedSec = (now - startTime) / 1000;
      renderFrame(elapsedSec);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (prefersReduced || document.hidden) {
        renderFrame(1.4);
        return;
      }
      if (!running) {
        running = true;
        startTime = performance.now() - elapsedAtPause;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      running = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      elapsedAtPause = performance.now() - startTime;
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      prefersReduced = e.matches;
      if (prefersReduced) {
        stopLoop();
        renderFrame(1.4);
      } else if (!document.hidden) {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    reducedMotionQuery.addEventListener('change', handleMotionChange);

    if (prefersReduced || document.hidden) {
      renderFrame(1.4);
    } else {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
      reducedMotionQuery.removeEventListener('change', handleMotionChange);
    };
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className={`block shrink-0 pointer-events-none select-none ${className}`}
      aria-hidden="true"
    />
  );
};
