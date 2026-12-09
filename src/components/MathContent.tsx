'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import renderMathInElement from 'katex/contrib/auto-render';
import {
  decodeHtmlEntitiesBasic,
  isRichHtmlContent,
  normalizeMathDelimiters,
} from '@/lib/mathNormalize';

interface MathContentProps {
  content: string;
  className?: string;
  inverse?: boolean;
}

export const MathContent: React.FC<MathContentProps> = ({
  content,
  className = '',
  inverse = false,
}) => {
  const normalized = useMemo(() => normalizeMathDelimiters(content || ''), [content]);
  const htmlMode = useMemo(() => isRichHtmlContent(normalized), [normalized]);
  const htmlContainerRef = useRef<HTMLDivElement>(null);

  const sanitizedHtml = useMemo(() => {
    if (!htmlMode || typeof window === 'undefined') return '';
    // Keep math delimiters intact while preserving safe GateR HTML tags
    const prepped = normalized.replace(/\n\n/g, '<br />');
    return DOMPurify.sanitize(prepped, {
      ADD_TAGS: ['math', 'annotation', 'semantics', 'mrow', 'mi', 'mo', 'mn'],
      ADD_ATTR: ['style', 'type', 'target', 'width', 'height', 'alt', 'src'],
    });
  }, [htmlMode, normalized]);

  useEffect(() => {
    if (!htmlMode || !htmlContainerRef.current) return;
    try {
      renderMathInElement(htmlContainerRef.current, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\[', right: '\\]', display: true },
          { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
        strict: false,
        trust: true,
      });
    } catch {
      // Never crash rendering if a legacy macro fails
    }
  }, [htmlMode, sanitizedHtml]);

  const baseText = inverse ? 'text-white' : 'text-[#2B2D38]';
  const strongText = inverse ? 'text-white font-bold' : 'text-[#0E0E12] font-semibold';
  const codeInline = inverse
    ? 'bg-white/15 text-white px-1.5 py-0.5 rounded-md text-[13px] font-mono break-words'
    : 'bg-[#F4F5FA] text-[#0E0E12] px-1.5 py-0.5 rounded-md text-[13px] font-mono break-words';

  if (htmlMode) {
    return (
      <div
        ref={htmlContainerRef}
        className={`math-html-prose ${baseText} max-w-full min-w-0 overflow-hidden break-words leading-relaxed text-[14.5px] ${className}`}
        dangerouslySetInnerHTML={{
          __html:
            sanitizedHtml ||
            decodeHtmlEntitiesBasic(normalized).replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ''),
        }}
      />
    );
  }

  return (
    <div
      className={`${baseText} max-w-full min-w-0 overflow-hidden break-words leading-relaxed text-[14.5px] space-y-2.5 ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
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
          img: ({ src, alt }) => (
            <img
              src={src}
              alt={alt || 'GATE Diagram'}
              className="max-w-full h-auto rounded-[12px] my-2"
            />
          ),
          table: ({ children }) => (
            <div className="w-full max-w-full overflow-x-auto rounded-[16px] border border-black/[0.06] my-2">
              <table className="w-full min-w-[300px] text-left border-collapse text-[12.5px]">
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
        {normalized}
      </ReactMarkdown>
    </div>
  );
};
