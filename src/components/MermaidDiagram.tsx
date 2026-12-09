'use client';

import React, { useEffect, useId, useState } from 'react';

interface MermaidDiagramProps {
  code: string;
}

export const MermaidDiagram: React.FC<MermaidDiagramProps> = ({ code }) => {
  const uniqueId = useId().replace(/:/g, '');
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
          themeVariables: {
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

        const { svg: rendered } = await mermaid.render(`mmd_${uniqueId}`, cleanCode);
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
  }, [code, uniqueId]);

  if (failed) {
    return (
      <div className="w-full max-w-full overflow-x-auto rounded-[18px] bg-[#F4F5FA] border border-black/[0.05] p-3 text-[12px] font-mono text-[#2B2D38]">
        {code}
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="w-full max-w-full rounded-[18px] bg-[#F4F5FA] p-4 text-[12px] text-[#84889C] text-center">
        Rendering visual diagram...
      </div>
    );
  }

  return (
    <div
      className="w-full max-w-full overflow-x-auto rounded-[20px] bg-[#FAF9FE] border border-black/[0.05] p-3 flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
