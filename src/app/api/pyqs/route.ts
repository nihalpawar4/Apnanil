import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { VERIFIED_PYQ_FALLBACK_PACK } from '@/data/verifiedPyqs';
import { Question } from '@/types';

export const runtime = 'nodejs';

interface RawGateRRecord {
  id: string;
  title: string;
  year: number;
  paperSet?: string;
  marks: 1 | 2;
  type: 'MCQ' | 'MSQ' | 'NAT';
  subject: string;
  topicTags: string[];
  stemHtml: string;
  optionsHtml?: string[];
  link: string;
}

let cachedDataset: RawGateRRecord[] | null = null;

function readLocalGateRDataset(): RawGateRRecord[] {
  if (cachedDataset) return cachedDataset;
  const filePath = path.join(process.cwd(), 'public', 'data', 'gater-pyqs.json');
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as RawGateRRecord[];
      if (Array.isArray(parsed)) {
        cachedDataset = parsed;
        return parsed;
      }
    } catch {
      // Fall back cleanly
    }
  }
  return [];
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const subject = searchParams.get('subject');
  const year = searchParams.get('year');
  const marks = searchParams.get('marks');
  const topic = searchParams.get('topic');
  const q = searchParams.get('q')?.trim().toLowerCase() || '';
  const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit')) || 40));

  const gaterList = readLocalGateRDataset();
  const converted: Question[] = gaterList.slice(0, 600).map((item) => ({
    id: item.id,
    type: item.type,
    subject: item.subject,
    topic: item.topicTags.join(', ') || item.subject,
    marks: item.marks,
    question: item.stemHtml,
    options: item.optionsHtml,
    correctAnswer: item.type === 'MSQ' ? ['See GateOverflow'] : 'See GateOverflow',
    explanation: item.link
      ? `GateOverflow Solution: ${item.link}`
      : 'Ask ApnaNil AI for 8-Point PYQ Analysis.',
    wrongOptionReasons: 'Refer to GateOverflow discussion or Ask ApnaNil AI.',
    gateTrap: `${item.title} (${item.topicTags.join(', ') || item.subject})`,
    shortcutFormula: item.topicTags[0] || item.subject,
    source: 'VERIFIED_PYQ',
    year: item.year,
    paperSet: item.paperSet,
    questionNumber: item.title.split('Question:')[1]?.trim(),
    gateOverflowLink: item.link,
  }));

  const combined = [...VERIFIED_PYQ_FALLBACK_PACK, ...converted];
  const filtered = combined.filter((item) => {
    if (
      subject &&
      subject !== 'ALL' &&
      subject !== 'All Subjects (Full Mock)' &&
      item.subject.toLowerCase() !== subject.toLowerCase()
    ) {
      return false;
    }
    if (year && year !== 'ALL' && String(item.year || '') !== year) return false;
    if (marks && marks !== 'ALL' && String(item.marks) !== marks) return false;
    if (topic && topic !== 'ALL' && !item.topic.toLowerCase().includes(topic.toLowerCase())) {
      return false;
    }
    if (q && !item.question.toLowerCase().includes(q) && !item.topic.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  return NextResponse.json({
    totalDatasetCount: gaterList.length || VERIFIED_PYQ_FALLBACK_PACK.length,
    filteredCount: filtered.length,
    questions: filtered.slice(0, limit),
    sourceInfo:
      gaterList.length > 0
        ? `Loaded ${gaterList.length.toLocaleString()} GateR / GateOverflow PYQs + ${VERIFIED_PYQ_FALLBACK_PACK.length} curated verified PYQs`
        : `Curated Verified GATE CSE PYQ Pack (${VERIFIED_PYQ_FALLBACK_PACK.length} questions)`,
  });
}
