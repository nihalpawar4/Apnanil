'use client';

import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

interface MathMarkdownProps {
  content: string;
  className?: string;
  inverse?: boolean;
}

export const MathMarkdown: React.FC<MathMarkdownProps> = ({
  content,
  className = '',
  inverse = false,
}) => {
  const baseText = inverse ? 'text-white' : 'text-[#2B2D38]';
  const strongText = inverse ? 'text-white font-bold' : 'text-[#0E0E12] font-semibold';
  const codeInline = inverse
    ? 'bg-white/15 text-white px-1.5 py-0.5 rounded-md text-[13px] font-mono break-words'
    : 'bg-[#F4F5FA] text-[#0E0E12] px-1.5 py-0.5 rounded-md text-[13px] font-mono break-words';

  return (
    <div
      className={`${baseText} max-w-full min-w-0 overflow-hidden break-words leading-relaxed text-[14.5px] space-y-2.5 ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          h1: ({ children }) => (
            <h3
              className={`text-[17px] font-bold tracking-tight pt-1 ${
                inverse ? 'text-white' : 'text-[#0E0E12]'
              }`}
            >
              {children}
            </h3>
          ),
          h2: ({ children }) => (
            <h4
              className={`text-[15.5px] font-bold tracking-tight pt-1 ${
                inverse ? 'text-white' : 'text-[#0E0E12]'
              }`}
            >
              {children}
            </h4>
          ),
          h3: ({ children }) => (
            <h5
              className={`text-[14.5px] font-bold tracking-tight ${
                inverse ? 'text-white' : 'text-[#0E0E12]'
              }`}
            >
              {children}
            </h5>
          ),
          p: ({ children }) => <p className="leading-[1.62] max-w-full">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1 text-[14px] max-w-full">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1 text-[14px] max-w-full">{children}</ol>
          ),
          strong: ({ children }) => <strong className={strongText}>{children}</strong>,
          table: ({ children }) => (
            <div className="w-full max-w-full overflow-x-auto rounded-[16px] border border-black/[0.06] my-2">
              <table className="w-full min-w-[320px] text-left border-collapse text-[12.5px]">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#F4F5FA] text-[#0E0E12] font-bold">{children}</thead>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2 border-b border-black/[0.06] whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 border-b border-black/[0.04] text-[#2B2D38]">
              {children}
            </td>
          ),
          code: ({ className: codeClass, children }) => {
            const isBlock = Boolean(codeClass && codeClass.includes('language-'));
            if (isBlock) {
              return (
                <pre className="w-full max-w-full bg-[#F4F5FA] border border-black/[0.05] rounded-[16px] p-3.5 overflow-x-auto text-[12.5px] leading-relaxed text-[#0E0E12] font-mono my-2">
                  <code>{children}</code>
                </pre>
              );
            }
            return <code className={codeInline}>{children}</code>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
