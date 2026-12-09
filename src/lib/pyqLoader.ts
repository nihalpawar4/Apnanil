import { Question } from '@/types';

export interface GateRPyqItem {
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

const DB_NAME = 'apnanil_gater_idb_v1';
const STORE_NAME = 'pyq_store';
const CACHE_KEY = 'all_gater_pyqs_v1';

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readFromIdb(): Promise<GateRPyqItem[] | null> {
  try {
    const db = await openIdb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(CACHE_KEY);
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? (req.result as GateRPyqItem[]) : null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeToIdb(items: GateRPyqItem[]): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(items, CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB write error gracefully
  }
}

export async function loadGateRPyqs(forceRefresh = false): Promise<GateRPyqItem[]> {
  if (!forceRefresh) {
    const cached = await readFromIdb();
    if (cached && cached.length > 0) return cached;
  }

  // Primary: local static asset generated from khushit-shah/gater-frontend
  try {
    const res = await fetch('/data/gater-pyqs.json', {
      cache: forceRefresh ? 'reload' : 'force-cache',
    });
    if (res.ok) {
      const data = (await res.json()) as GateRPyqItem[];
      if (Array.isArray(data) && data.length > 0) {
        await writeToIdb(data);
        return data;
      }
    }
  } catch {
    // Fall back to /api/pyqs
  }

  const fallbackRes = await fetch('/api/pyqs?sync=1');
  const fallbackJson = (await fallbackRes.json()) as { questions?: Question[] };
  return (fallbackJson.questions || []).map((q) => ({
    id: q.id,
    title: `GATE CSE ${q.year || ''} ${q.questionNumber || ''}`.trim(),
    year: q.year || 2023,
    paperSet: q.paperSet,
    marks: q.marks,
    type: q.type,
    subject: q.subject,
    topicTags: [q.topic],
    stemHtml: q.question,
    optionsHtml: q.options,
    link: '',
  }));
}

export function gaterItemToExamQuestion(item: GateRPyqItem): Question {
  return {
    id: item.id,
    type: item.type,
    subject: item.subject,
    topic: item.topicTags.join(', ') || item.subject,
    marks: item.marks,
    question: item.stemHtml,
    options: item.optionsHtml,
    // Preserve academic integrity: do NOT fabricate an answer key if not in GateR JSON
    correctAnswer: item.type === 'MSQ' ? ['Verify on GateOverflow'] : 'Verify on GateOverflow',
    explanation: item.link
      ? `Official community discussion & verified solution available at [GateOverflow](${item.link}). Use **"Ask ApnaNil About This Q"** below for a full 8-point AI breakdown.`
      : 'Use "Ask ApnaNil About This Q" for a complete step-by-step derivation.',
    wrongOptionReasons:
      'Open GateOverflow link or tap "Ask ApnaNil About This Q" to inspect option-by-option misconceptions.',
    gateTrap: `Official ${item.title} problem — check ${item.topicTags[0] || item.subject} edge cases carefully.`,
    shortcutFormula: `Verify units, constraints & tags: ${item.topicTags.join(', ') || item.subject}.`,
    source: 'VERIFIED_PYQ',
    year: item.year,
    paperSet: item.paperSet,
    questionNumber: item.title.split('Question:')[1]?.trim(),
  };
}
