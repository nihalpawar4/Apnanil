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

const DB_NAME = 'apnanil_gater_idb_v2';
const STORE_NAME = 'pyq_store';
const CACHE_KEY = 'all_gater_pyqs_v2';

export function normalizeGateOverflowLink(raw?: string, idFallback?: string): string {
  const val = (raw || '').trim();
  if (val.startsWith('https://') || val.startsWith('http://')) return val;
  if (val.startsWith('/')) return `https://gateoverflow.in${val}`;
  if (/^\d+$/.test(val)) return `https://gateoverflow.in/${val}`;
  if (val) return `https://gateoverflow.in/${val.replace(/^\/+/, '')}`;
  if (idFallback && /^\d+$/.test(idFallback)) return `https://gateoverflow.in/${idFallback}`;
  return 'https://gateoverflow.in/';
}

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

  try {
    const res = await fetch('/data/gater-pyqs.json', {
      cache: forceRefresh ? 'reload' : 'force-cache',
    });
    if (res.ok) {
      const raw = (await res.json()) as GateRPyqItem[];
      if (Array.isArray(raw) && raw.length > 0) {
        const normalized = raw.map((q) => ({
          ...q,
          link: normalizeGateOverflowLink(q.link, q.id),
        }));
        await writeToIdb(normalized);
        return normalized;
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
    link: normalizeGateOverflowLink(q.gateOverflowLink, q.id),
  }));
}

export function gaterItemToExamQuestion(item: GateRPyqItem): Question {
  const link = normalizeGateOverflowLink(item.link, item.id);
  return {
    id: item.id,
    type: item.type,
    subject: item.subject,
    topic: item.topicTags.join(', ') || item.subject,
    marks: item.marks,
    question: item.stemHtml,
    options: item.optionsHtml,
    correctAnswer:
      item.type === 'MSQ' ? ['Verify on GateOverflow'] : 'Verify on GateOverflow',
    explanation: `Official GateOverflow discussion: [GateOverflow Discussion ↗](${link})`,
    wrongOptionReasons:
      'Use "Solve with ApnaNil AI" or open the GateOverflow Discussion link to cross-check options.',
    gateTrap: `${item.title} (${item.topicTags[0] || item.subject}) — verify boundary cases and units.`,
    shortcutFormula: `Check preconditions for ${item.topicTags.join(', ') || item.subject}.`,
    source: 'VERIFIED_PYQ',
    year: item.year,
    paperSet: item.paperSet,
    questionNumber: item.title.split('Question:')[1]?.trim(),
    gateOverflowLink: link,
  };
}
