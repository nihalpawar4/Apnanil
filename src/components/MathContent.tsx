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
import {
  normalizeMathText,
  repairControlCharsAndLatex,
} from '@/lib/sanitizeQuizJson';
import { MermaidDiagram } from './MermaidDiagram';

interface MathContentProps {
  content: string;
  isHtml?: boolean;
  isStreaming?: boolean;
  className?: string;
  inverse?: boolean;
}

export interface StreamingSplitResult {
  stableContent: string;
  incompleteTail: string;
  incompleteMermaid: boolean;
}

/**
 * Safely splits an incomplete trailing $ / $$ / \[... math token or unclosed ```mermaid
 * block during live streaming so completed KaTeX blocks above remain rendered cleanly
 * with zero raw-LaTeX flashing or broken diagram re-renders.
 */
export function splitStreamingTail(raw: string): StreamingSplitResult {
  if (!raw) {
    return { stableContent: '', incompleteTail: '', incompleteMermaid: false };
  }

  let openFenceAt = -1;
  let openFenceIsMermaid = false;
  let openDisplayAt = -1;
  let openBracketAt = -1;
  let openInlineAt = -1;
  let inBacktick = false;

  for (let i = 0; i < raw.length; i++) {
    // Handle fenced code blocks (```)
    if (openFenceAt !== -1) {
      if (raw.startsWith('```', i)) {
        openFenceAt = -1;
        openFenceIsMermaid = false;
        i += 2;
      }
      continue;
    }

    if (raw[i] === '\\') {
      if (raw.startsWith('\\[', i) && openInlineAt === -1 && !inBacktick) {
        if (openBracketAt === -1) openBracketAt = i;
        i++;
        continue;
      }
      if (raw.startsWith('\\]', i) && openBracketAt !== -1 && !inBacktick) {
        openBracketAt = -1;
        i++;
        continue;
      }
      // Skip escaped character (\$ etc.)
      i++;
      continue;
    }

    if (raw.startsWith('```', i)) {
      const lineRest = raw.slice(i + 3, raw.indexOf('\n', i + 3) === -1 ? undefined : raw.indexOf('\n', i + 3)).trim().toLowerCase();
      openFenceAt = i;
      openFenceIsMermaid = lineRest === 'mermaid';
      openInlineAt = -1;
      inBacktick = false;
      i += 2;
      continue;
    }

    if (raw[i] === '`') {
      inBacktick = !inBacktick;
      continue;
    }
    if (inBacktick) continue;

    if (raw[i] === '\n' && raw[i + 1] === '\n' && openInlineAt !== -1) {
      // Blank line terminates unclosed single-$ so stray currency $ never locks subsequent math
      openInlineAt = -1;
    }

    if (raw.startsWith('$$', i) && openBracketAt === -1) {
      openInlineAt = -1;
      openDisplayAt = openDisplayAt === -1 ? i : -1;
      i++;
      continue;
    }

    if (raw[i] === '$' && openDisplayAt === -1 && openBracketAt === -1) {
      if (openInlineAt === -1) {
        openInlineAt = i;
      } else {
        openInlineAt = -1;
      }
    }
  }

  if (openFenceAt !== -1 && openFenceIsMermaid) {
    return {
      stableContent: raw.slice(0, openFenceAt).trimEnd(),
      incompleteTail: '',
      incompleteMermaid: true,
    };
  }

  const cutAt =
    openDisplayAt !== -1
      ? openDisplayAt
      : openBracketAt !== -1
        ? openBracketAt
        : openInlineAt;

  if (cutAt !== -1) {
    return {
      stableContent: raw.slice(0, cutAt).trimEnd(),
      incompleteTail: raw.slice(cutAt),
      incompleteMermaid: false,
    };
  }

  return {
    stableContent: raw,
    incompleteTail: '',
    incompleteMermaid: false,
  };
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

const MathContentInner: React.FC<MathContentProps> = ({
  content,
  isHtml,
  isStreaming = false,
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

  const { normalizedMarkdown, incompleteTail, incompleteMermaid } = useMemo(() => {
    if (htmlMode) {
      return {
        normalizedMarkdown: '',
        incompleteTail: '',
        incompleteMermaid: false,
      };
    }
    if (!isStreaming) {
      return {
        normalizedMarkdown: normalizeMathDelimiters(normalizeMathText(rawContent)),
        incompleteTail: '',
        incompleteMermaid: false,
      };
    }
    const split = splitStreamingTail(repairControlCharsAndLatex(rawContent));
    return {
      normalizedMarkdown: split.stableContent
        ? normalizeMathDelimiters(normalizeMathText(split.stableContent))
        : '',
      incompleteTail: split.incompleteTail,
      incompleteMermaid: split.incompleteMermaid,
    };
  }, [htmlMode, rawContent, isStreaming]);

  const baseText = inverse
    ? 'text-white dark:text-[#F4F5FA]'
    : 'text-[#2B2D38] dark:text-[#CBD0E3]';
  const strongText = inverse
    ? 'text-white dark:text-[#F4F5FA] font-bold'
    : 'text-[#0E0E12] dark:text-[#F4F5FA] font-semibold';
  const codeInline = inverse
    ? 'bg-white/15 text-white px-1.5 py-0.5 rounded-md text-[0.9em] font-mono break-words'
    : 'bg-[#F4F5FA] dark:bg-white/[0.08] text-[#0E0E12] dark:text-[#F4F5FA] px-1.5 py-0.5 rounded-md text-[0.9em] font-mono break-words';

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
      {normalizedMarkdown && (
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
          components={{
            h1: ({ children }) => (
              <h3
                className={`text-[17px] font-bold tracking-tight pt-1 ${
                  inverse
                    ? 'text-white dark:text-[#F4F5FA]'
                    : 'text-[#0E0E12] dark:text-[#F4F5FA]'
                }`}
              >
                {children}
              </h3>
            ),
            h2: ({ children }) => (
              <h4
                className={`text-[15.5px] font-bold tracking-tight pt-1 ${
                  inverse
                    ? 'text-white dark:text-[#F4F5FA]'
                    : 'text-[#0E0E12] dark:text-[#F4F5FA]'
                }`}
              >
                {children}
              </h4>
            ),
            h3: ({ children }) => (
              <h5
                className={`text-[14.5px] font-bold tracking-tight ${
                  inverse
                    ? 'text-white dark:text-[#F4F5FA]'
                    : 'text-[#0E0E12] dark:text-[#F4F5FA]'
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
              <div className="w-full max-w-full overflow-x-auto rounded-[16px] border border-black/[0.06] dark:border-white/[0.10] my-2">
                <table className="w-full min-w-[300px] text-left border-collapse text-[12.5px]">
                  {children}
                </table>
              </div>
            ),
            thead: ({ children }) => (
              <thead className="bg-[#F4F5FA] dark:bg-white/[0.06] text-[#0E0E12] dark:text-[#F4F5FA] font-bold">
                {children}
              </thead>
            ),
            th: ({ children }) => (
              <th className="px-3 py-2 border-b border-black/[0.06] dark:border-white/[0.10] whitespace-nowrap">
                {children}
              </th>
            ),
            td: ({ children }) => (
              <td className="px-3 py-2 border-b border-black/[0.04] dark:border-white/[0.06] text-[#2B2D38] dark:text-[#A1A1A6]">
                {children}
              </td>
            ),
            pre: ({ children }) => {
              const childArr = React.Children.toArray(children);
              const firstChild = childArr[0];
              if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(firstChild)) {
                const cls = String(firstChild.props?.className || '');
                if (cls.includes('language-mermaid')) {
                  if (isStreaming) {
                    return (
                      <div className="w-full max-w-full rounded-[18px] glass-inset p-3 text-[12px] text-[#84889C] dark:text-[#A1A1A6] text-center my-2">
                        Rendering diagram...
                      </div>
                    );
                  }
                  const mermaidSource = String(firstChild.props?.children || '').trim();
                  if (mermaidSource) {
                    return <MermaidDiagram code={mermaidSource} />;
                  }
                }
              }
              return (
                <pre className="w-full max-w-full glass-inset rounded-2xl p-3 overflow-x-auto whitespace-pre text-xs leading-relaxed text-[#0E0E12] dark:text-[#F5F5F7] font-mono my-2">
                  {children}
                </pre>
              );
            },
            code: ({ className: codeClass, children }) => {
              const isBlock = Boolean(
                (codeClass && codeClass.includes('language-')) ||
                  String(children).includes('\n')
              );
              if (isBlock) {
                return (
                  <code className={`${codeClass || ''} font-mono whitespace-pre`}>
                    {children}
                  </code>
                );
              }
              return <code className={codeInline}>{children}</code>;
            },
          }}
        >
          {normalizedMarkdown}
        </ReactMarkdown>
      )}

      {incompleteTail && (
        <span
          className={`inline-block font-mono text-[12.5px] leading-relaxed break-words ${
            inverse ? 'text-white/75' : 'text-[#84889C]'
          }`}
        >
          {incompleteTail}
        </span>
      )}

      {incompleteMermaid && (
        <div className="w-full max-w-full rounded-[18px] glass-inset p-3 text-[12px] text-[#84889C] dark:text-[#A1A1A6] text-center my-2">
          Rendering diagram...
        </div>
      )}
    </div>
  );
};

export const MathContent = React.memo(MathContentInner);
