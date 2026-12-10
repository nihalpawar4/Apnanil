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
      <div className="w-full max-w-full overflow-x-auto rounded-[18px] glass-inset p-3 text-[12px] font-mono text-[#0E0E12] dark:text-[#F5F5F7]">
        {code}
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="w-full max-w-full rounded-[18px] glass-inset p-4 text-[12px] text-[#7C849E] dark:text-[#A1A1A6] text-center">
        Rendering visual diagram...
      </div>
    );
  }

  return (
    <div
      className="w-full max-w-full overflow-x-auto rounded-[20px] glass-inset p-3 flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
