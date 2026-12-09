/**
 * Unified Math & HTML Normalization for GateR PYQs (HTML + MathJax)
 * and ApnaNil AI Responses (Markdown + LaTeX).
 */

const DOUBLE_ESCAPED_LATEX_CMDS = [
  'frac',
  'Sigma',
  'sigma',
  'theta',
  'Theta',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'Delta',
  'epsilon',
  'varepsilon',
  'lambda',
  'Lambda',
  'mu',
  'nu',
  'omega',
  'Omega',
  'pi',
  'Pi',
  'rho',
  'tau',
  'phi',
  'Phi',
  'psi',
  'Psi',
  'log',
  'ln',
  'exp',
  'sin',
  'cos',
  'tan',
  'times',
  'cdot',
  'div',
  'pm',
  'mp',
  'le',
  'leq',
  'ge',
  'geq',
  'ne',
  'neq',
  'approx',
  'equiv',
  'implies',
  'iff',
  'to',
  'rightarrow',
  'Rightarrow',
  'leftarrow',
  'Leftarrow',
  'leftrightarrow',
  'in',
  'notin',
  'subset',
  'subseteq',
  'cup',
  'cap',
  'setminus',
  'emptyset',
  'forall',
  'exists',
  'neg',
  'land',
  'lor',
  'sum',
  'prod',
  'int',
  'infty',
  'sqrt',
  'text',
  'textbf',
  'textit',
  'textsf',
  'texttt',
  'mathbf',
  'mathcal',
  'mathbb',
  'mathrm',
  'operatorname',
  'left',
  'right',
  'begin',
  'end',
  'overline',
  'underline',
  'hat',
  'bar',
  'binom',
  'choose',
  'lfloor',
  'rfloor',
  'lceil',
  'rceil',
  'langle',
  'rangle',
  'quad',
  'qquad',
  'mid',
  'vdots',
  'cdots',
  'ddots',
];

const DOUBLE_ESCAPE_REGEX = new RegExp(
  `\\\\\\\\(${DOUBLE_ESCAPED_LATEX_CMDS.join('|')})\\b`,
  'g'
);

export function decodeHtmlEntitiesBasic(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&le;/g, '\\le ')
    .replace(/&ge;/g, '\\ge ')
    .replace(/&ne;/g, '\\ne ')
    .replace(/&rarr;/g, '\\rightarrow ')
    .replace(/&larr;/g, '\\leftarrow ')
    .replace(/&harr;/g, '\\leftrightarrow ')
    .replace(/&times;/g, '\\times ')
    .replace(/&minus;/g, '-')
    .replace(/&nbsp;/g, ' ');
}

function cleanMathSegment(inner: string): string {
  let s = inner;
  // Remove <br/> tags embedded inside MathJax blocks (common in GateR HTML)
  s = s.replace(/<br\s*\/?>/gi, '\n');
  // Decode HTML entities inside math so matrices (&amp;) & inequalities (&le;) render
  s = decodeHtmlEntitiesBasic(s);
  // Collapse double-escaped LaTeX commands without touching matrix row breaks (\\)
  s = s.replace(DOUBLE_ESCAPE_REGEX, '\\$1');
  // Convert eqnarray to KaTeX-supported aligned
  s = s.replace(/\\begin\{eqnarray\*?\}/g, '\\begin{aligned}');
  s = s.replace(/\\end\{eqnarray\*?\}/g, '\\end{aligned}');
  return s.trim();
}

export function normalizeMathDelimiters(raw: string): string {
  if (!raw) return '';
  let text = String(raw);

  // Convert \[...\] -> $$...$$ and \(...\) -> $...$
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => {
    return `\n$$${cleanMathSegment(inner)}$$\n`;
  });
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => {
    return `$${cleanMathSegment(inner)}$`;
  });

  // Clean existing $$...$$ blocks
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_, inner) => {
    return `$$${cleanMathSegment(inner)}$$`;
  });

  // Clean existing inline $...$ blocks (avoid matching across $$)
  text = text.replace(/(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)/g, (_, inner) => {
    return `$${cleanMathSegment(inner)}$`;
  });

  // Also fix stray double-escaped commands outside delimiters if any
  text = text.replace(DOUBLE_ESCAPE_REGEX, '\\$1');

  return text;
}

export function isRichHtmlContent(text: string): boolean {
  const hasHtmlTag =
    /<(?:p|ol|ul|table|tbody|tr|td|th|pre|div|img|sup|sub|blockquote)\b/i.test(
      text
    );
  const looksLikeMarkdown =
    /^#{1,4}\s/m.test(text) || /```/.test(text) || /^\s*[-*]\s+/m.test(text);
  return hasHtmlTag && !looksLikeMarkdown;
}
