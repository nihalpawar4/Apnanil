'use client';

import React, { useEffect, useId, useState } from 'react';
import { useTheme } from '@/context/ThemeContext';

interface MermaidDiagramProps {
  code: string;
}

export const MermaidDiagram: React.FC<MermaidDiagramProps> = ({ code }) => {
  const uniqueId = useId().replace(/:/g, '');
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    const cleanCode = code.trim();
    if (!cleanCode) return;

    (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          themeVariables: isDark
            ? {
                primaryColor: '#1E1E2E',
                primaryTextColor: '#F4F5FA',
                primaryBorderColor: '#818CF8',
                lineColor: '#818CF8',
                secondaryColor: '#291F33',
                tertiaryColor: '#182235',
                background: '#12121A',
                mainBkg: '#1E1E2E',
                nodeBorder: '#818CF8',
                clusterBkg: '#161622',
                clusterBorder: '#3F4462',
                titleColor: '#F4F5FA',
                edgeLabelBackground: '#171722',
                fontFamily: 'Plus Jakarta Sans, sans-serif',
                fontSize: '13px',
              }
            : {
                primaryColor: '#ECECFD',
                primaryTextColor: '#0E0E12',
                primaryBorderColor: '#3A42F8',
                lineColor: '#3A42F8',
                secondaryColor: '#FCECF4',
                tertiaryColor: '#EBF4FF',
                fontFamily: 'Plus Jakarta Sans, sans-serif',
                fontSize: '13px',
              },
        });

        const { svg: rendered } = await mermaid.render(
          `mmd_${uniqueId}_${isDark ? 'd' : 'l'}`,
          cleanCode
        );
        if (mounted) {
          setSvg(rendered);
          setFailed(false);
        }
      } catch {
        if (mounted) {
          setFailed(true);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [code, uniqueId, isDark]);

  if (failed) {
    return (
      <div className="w-full max-w-full overflow-x-auto rounded-[18px] bg-[#F4F5FA] dark:bg-[#1A1A26] border border-black/[0.05] dark:border-white/[0.08] p-3 text-[12px] font-mono text-[#2B2D38] dark:text-[#CBD0E3]">
        {code}
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="w-full max-w-full rounded-[18px] bg-[#F4F5FA] dark:bg-[#1A1A26] p-4 text-[12px] text-[#84889C] dark:text-[#A1A6BE] text-center">
        Rendering visual diagram...
      </div>
    );
  }

  return (
    <div
      className="w-full max-w-full overflow-x-auto rounded-[20px] bg-[#FAF9FE] dark:bg-[#171722] border border-black/[0.05] dark:border-white/[0.08] p-3 flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
