'use client';

import React from 'react';

interface SparklinePoint {
  day: string;
  accuracy: number;
}

export const SparklineChart: React.FC<{ data: SparklinePoint[] }> = ({ data }) => {
  const width = 320;
  const height = 112;
  const padX = 12;
  const padTop = 14;
  const padBottom = 10;

  const minVal = Math.max(0, Math.min(...data.map((d) => d.accuracy)) - 15);
  const maxVal = Math.min(100, Math.max(...data.map((d) => d.accuracy)) + 8);
  const range = Math.max(10, maxVal - minVal);

  const points = data.map((d, idx) => {
    const x = padX + (idx / Math.max(1, data.length - 1)) * (width - padX * 2);
    const y =
      padTop + ((maxVal - d.accuracy) / range) * (height - padTop - padBottom);
    return { x, y, ...d };
  });

  const linePath = points.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x} ${pt.y}`;
    const prev = points[idx - 1];
    const cx1 = prev.x + (pt.x - prev.x) * 0.45;
    const cx2 = pt.x - (pt.x - prev.x) * 0.45;
    return `${acc} C ${cx1} ${prev.y}, ${cx2} ${pt.y}, ${pt.x} ${pt.y}`;
  }, '');

  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = `${linePath} L ${last.x} ${height} L ${first.x} ${height} Z`;

  return (
    <div className="w-full select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[110px] overflow-visible"
        role="img"
        aria-label="Mon-Sun Accuracy Trend"
      >
        <defs>
          <linearGradient id="apnanilSparkStroke" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#3A42F8" />
            <stop offset="68%" stopColor="#6D4DF6" />
            <stop offset="100%" stopColor="#EA36A5" />
          </linearGradient>
          <linearGradient id="apnanilSparkArea" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#3A42F8" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#3A42F8" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0.2, 0.5, 0.8].map((ratio) => (
          <line
            key={ratio}
            x1={padX}
            y1={height * ratio}
            x2={width - padX}
            y2={height * ratio}
            stroke="currentColor"
            strokeOpacity="0.08"
            strokeWidth="1"
            className="text-[#0E0E12] dark:text-[#F4F5FA]"
          />
        ))}

        <path d={areaPath} fill="url(#apnanilSparkArea)" />
        <path
          d={linePath}
          fill="none"
          stroke="url(#apnanilSparkStroke)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle
          cx={last.x}
          cy={last.y}
          r="5"
          fill="var(--surface-card)"
          stroke="#3A42F8"
          strokeWidth="3"
        />
      </svg>

      <div className="flex items-center justify-between px-1.5 mt-1 text-[11px]">
        {data.map((d, idx) => (
          <span
            key={d.day}
            className={
              idx === data.length - 1
                ? 'font-bold text-[#0E0E12] dark:text-[#F4F5FA]'
                : 'font-medium text-[#84889C] dark:text-[#A1A6BE]'
            }
          >
            {d.day}
          </span>
        ))}
      </div>
    </div>
  );
};
