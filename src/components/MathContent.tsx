'use client';

import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import {
  KATEX_OPTIONS,
  isRichHtmlContent,
  normalizeMathDelimiters,
  renderHtmlWithMath,
} from '@/lib/mathNormalize';

interface MathContentProps {
  content: string;
  isHtml?: boolean;
  className?: string;
  inverse?: boolean;
}

const ALLOWED_HTML_TAGS = [
  'p',
  'br',
  'div',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'sub',
  'sup',
  'small',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'img',
  'a',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
];

const ALLOWED_HTML_ATTRS = [
  'class',
  'style',
  'src',
  'alt',
  'title',
  'width',
  'height',
  'href',
  'target',
  'rel',
  'colspan',
  'rowspan',
  'type',
  'start',
];

export const MathContent: React.FC<MathContentProps> = ({
  content,
  isHtml,
  className = '',
  inverse = false,
}) => {
  const rawContent = content || '';
  const htmlMode = useMemo(() => {
    if (typeof isHtml === 'boolean') return isHtml;
    return isRichHtmlContent(rawContent);
  }, [isHtml, rawContent]);

  const renderedHtml = useMemo(() => {
    if (!htmlMode) return '';
    const sanitizer =
      typeof window !== 'undefined' && typeof DOMPurify?.sanitize === 'function'
        ? (unsafe: string) =>
            DOMPurify.sanitize(unsafe, {
              ALLOWED_TAGS: ALLOWED_HTML_TAGS,
              ALLOWED_ATTR: ALLOWED_HTML_ATTRS,
            })
        : undefined;

    return renderHtmlWithMath(rawContent, sanitizer);
  }, [htmlMode, rawContent]);

  const normalizedMarkdown = useMemo(() => {
    if (htmlMode) return '';
    return normalizeMathDelimiters(rawContent);
  }, [htmlMode, rawContent]);

  const baseText = inverse ? 'text-white' : 'text-[#2B2D38]';
  const strongText = inverse
    ? 'text-white font-bold'
    : 'text-[#0E0E12] font-semibold';
  const codeInline = inverse
    ? 'bg-white/15 text-white px-1.5 py-0.5 rounded-md text-[0.9em] font-mono break-words'
    : 'bg-[#F4F5FA] text-[#0E0E12] px-1.5 py-0.5 rounded-md text-[0.9em] font-mono break-words';

  if (htmlMode) {
    return (
      <div
        suppressHydrationWarning
        className={`math-html-prose ${baseText} max-w-full min-w-0 overflow-x-hidden break-words leading-relaxed text-[14.5px] ${className}`}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  return (
    <div
      className={`${baseText} max-w-full min-w-0 overflow-x-hidden break-words leading-relaxed text-[14.5px] space-y-2.5 ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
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
          p: ({ children }) => (
            <p className="leading-[1.62] max-w-full">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1 text-[14px] max-w-full">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1 text-[14px] max-w-full">
              {children}
            </ol>
          ),
          strong: ({ children }) => (
            <strong className={strongText}>{children}</strong>
          ),
          img: ({ src, alt }) => (
            <img
              src={src}
              alt={alt || 'GATE Diagram'}
              className="max-w-full h-auto rounded-xl my-2"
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
            <thead className="bg-[#F4F5FA] text-[#0E0E12] font-bold">
              {children}
            </thead>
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
          pre: ({ children }) => (
            <pre className="w-full max-w-full bg-[#F4F5FA] border border-black/[0.05] rounded-2xl p-3 overflow-x-auto whitespace-pre text-xs leading-relaxed text-[#0E0E12] font-mono my-2">
              {children}
            </pre>
          ),
          code: ({ className: codeClass, children }) => {
            const isBlock = Boolean(
              (codeClass && codeClass.includes('language-')) ||
                String(children).includes('\n')
            );
            if (isBlock) {
              return <code className="font-mono whitespace-pre">{children}</code>;
            }
            return <code className={codeInline}>{children}</code>;
          },
        }}
      >
        {normalizedMarkdown}
      </ReactMarkdown>
    </div>
  );
};
