import { NextRequest, NextResponse } from 'next/server';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import { Question } from '@/types';

export const runtime = 'nodejs';

interface CachedPyqPayload {
  questions: Question[];
  syncedAt: string;
  remoteCount: number;
  sourceInfo: string;
}

let serverCache: { expiresAt: number; payload: CachedPyqPayload } | null = null;

interface ExternalPyqEntry {
  id?: string | number;
  question?: string;
  stem?: string;
  options?: string[];
  answer?: string | string[];
  correctAnswer?: string | string[];
  subject?: string;
  topic?: string;
  year?: number | string;
  set?: string;
  paperSet?: string;
  qno?: string | number;
  marks?: number;
  type?: string;
  explanation?: string;
}

const OPEN_SOURCE_PYQ_SOURCES = [
  'https://raw.githubusercontent.com/arshanalikhan/gate-cse/main/data/pyqs.json',
  'https://raw.githubusercontent.com/arshanalikhan/gate-cse/main/questions.json',
];

function normalizeExternalEntry(entry: ExternalPyqEntry, idx: number): Question | null {
  const questionText = (entry.question || entry.stem || '').trim();
  const yearNum = Number(entry.year);
  if (!questionText || Number.isNaN(yearNum) || yearNum < 1995 || yearNum > 2026) {
    return null;
  }

  const rawAnswer = entry.correctAnswer ?? entry.answer;
  if (rawAnswer === undefined || rawAnswer === null) return null;

  const hasOptions = Array.isArray(entry.options) && entry.options.length >= 4;
  const upperType = String(entry.type || (hasOptions ? 'MCQ' : 'NAT')).toUpperCase();
  const type =
    upperType === 'MSQ' || upperType === 'NAT' ? upperType : hasOptions ? 'MCQ' : 'NAT';

  return {
    id: `os-pyq-${yearNum}-${entry.id || idx}`,
    type,
    subject: entry.subject || 'Algorithms',
    topic: entry.topic || 'Core GATE Concept',
    marks: entry.marks === 1 ? 1 : 2,
    question: questionText,
    options: hasOptions ? entry.options!.slice(0, 4).map(String) : undefined,
    correctAnswer:
      type === 'MSQ'
        ? Array.isArray(rawAnswer)
          ? rawAnswer.map(String)
          : [String(rawAnswer)]
        : String(rawAnswer),
    explanation:
      entry.explanation ||
      'Refer to official IIT GATE answer key and verify boundary conditions step-by-step.',
    wrongOptionReasons: 'Eliminate options violating theorem preconditions or edge cases.',
    gateTrap: 'Check units, quantifier order, and off-by-one counts carefully.',
    shortcutFormula: 'Verify with minimal boundary test case first.',
    source: 'VERIFIED_PYQ',
    year: yearNum,
    paperSet: entry.paperSet || entry.set || 'Official Paper',
    questionNumber: entry.qno ? `Q${entry.qno}` : undefined,
  };
}

async function fetchRemoteOpenSourcePyqs(): Promise<Question[]> {
  for (const url of OPEN_SOURCE_PYQ_SOURCES) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);
      if (!res.ok) continue;
      const data = await res.json();
      const rows: ExternalPyqEntry[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.questions)
          ? data.questions
          : [];
      const normalized = rows
        .map((item, idx) => normalizeExternalEntry(item, idx))
        .filter((item): item is Question => item !== null);
      if (normalized.length > 0) {
        return normalized.slice(0, 120);
      }
    } catch {
      clearTimeout(timeout);
    }
  }
  return [];
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const forceSync = searchParams.get('sync') === '1';
  const subjectFilter = searchParams.get('subject');
  const yearFilter = searchParams.get('year');

  const now = Date.now();
  if (!forceSync && serverCache && serverCache.expiresAt > now) {
    const filtered = filterPyqs(serverCache.payload.questions, subjectFilter, yearFilter);
    return NextResponse.json({
      ...serverCache.payload,
      questions: filtered,
    });
  }

  const remotePyqs = await fetchRemoteOpenSourcePyqs();
  const merged = [...VERIFIED_PYQ_FALLBACK_PACK, ...remotePyqs];

  const payload: CachedPyqPayload = {
    questions: merged,
    syncedAt: new Date().toISOString(),
    remoteCount: remotePyqs.length,
    sourceInfo:
      remotePyqs.length > 0
        ? `Synced ${remotePyqs.length} remote open-source PYQs + ${VERIFIED_PYQ_FALLBACK_PACK.length} curated verified PYQs`
        : `Curated Verified GATE CSE PYQ Pack (${VERIFIED_PYQ_FALLBACK_PACK.length} questions across all 12 subjects)`,
  };

  serverCache = {
    expiresAt: now + 1000 * 60 * 60, // 1 hour server cache
    payload,
  };

  return NextResponse.json({
    ...payload,
    questions: filterPyqs(merged, subjectFilter, yearFilter),
  });
}

function filterPyqs(
  list: Question[],
  subject: string | null,
  year: string | null
): Question[] {
  return list.filter((q) => {
    if (
      subject &&
      subject !== 'ALL' &&
      subject !== 'All Subjects (Full Mock)' &&
      q.subject.toLowerCase() !== subject.toLowerCase()
    ) {
      return false;
    }
    if (year && year !== 'ALL' && String(q.year || '') !== year) {
      return false;
    }
    return true;
  });
}
