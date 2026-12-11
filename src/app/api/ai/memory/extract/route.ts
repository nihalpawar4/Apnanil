import { NextRequest, NextResponse } from 'next/server';
import {
  invalidateStudentMemoryCache,
  loadAiMemoryServer,
  mergeAndSaveAiMemory,
} from '@/lib/aiMemoryContext';
import { getAdminAuth, getAdminDb, isAdminConfigured } from '@/lib/firebaseAdmin';
import { sanitizeAndParseJson } from '@/lib/jsonRepair';
import { callSubqChatCompletion, hasSubqApiKey } from '@/lib/subqClient';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

interface ExtractBody {
  action?: 'extract' | 'invalidate';
  chatId?: string;
  threadTitle?: string;
  userText?: string;
  assistantContent?: string;
}

interface RawExtractedMemory {
  skip?: boolean;
  newFacts?: string[];
  studyGoal?: string;
  sessionTopic?: string;
  sessionSummary?: string;
  unresolvedDoubt?: string;
}

const TRIVIAL_GREETING_RE =
  /^(hi+|hello+|hey+|hii+|yo+|sup|ok+|okay+|k|thanks+|thank\s*you|thx|cool|nice|great|sure|yes|no|bye+|how\s+are\s+you\??)\W*$/i;
const SUBSTANTIVE_HINT_RE =
  /\b(gate|os|dbms|cn|coa|toc|algo|ds|dp|sql|tcp|c\b|math|test|note|pyq|schedule|remind|tomorrow|today|am|pm|weak|rank|syllabus|compiler|digital|paging|cache|deadlock|mock|trap|explain|solve|prove)\b/i;

function isTrivialTurn(userText: string, assistantContent: string): boolean {
  const clean = userText.trim();
  if (TRIVIAL_GREETING_RE.test(clean)) return true;
  if (clean.length < 15 && !SUBSTANTIVE_HINT_RE.test(clean)) return true;
  if (clean.length < 8 && assistantContent.trim().length < 220) return true;
  return false;
}

/**
 * Deterministic lightweight extractor fallback when SUBQ_API_KEY is absent locally.
 */
function buildDeterministicExtraction(params: {
  userText: string;
  assistantContent: string;
  threadTitle?: string;
}): RawExtractedMemory {
  const cleanUser = params.userText.replace(/\s+/g, ' ').trim();
  const facts: string[] = [];
  const doubtMatch = cleanUser.match(
    /(?:confused|doubt|struggl\w*|weak|stuck|forget\w*|hard|difficult)\s+(?:in|on|with|about)\s+([^.?;\n]{4,70})/i
  );
  if (doubtMatch?.[1]) {
    facts.push(`Doubt / weak area noted: ${doubtMatch[1].trim()}`);
  }
  const goalMatch = cleanUser.match(
    /(?:goal|target|focus|teach|practice)\s+(?:is|on|for|today)?\s*([^.?;\n]{4,70})/i
  );
  if (goalMatch?.[1] && !doubtMatch) {
    facts.push(`Studied focus: ${goalMatch[1].trim()}`);
  }
  if (facts.length === 0 && cleanUser.length >= 16) {
    facts.push(`Asked: ${cleanUser.slice(0, 95)}`);
  }

  return {
    newFacts: facts.slice(0, 2),
    studyGoal: goalMatch?.[1]?.trim() || '',
    sessionTopic:
      params.threadTitle?.slice(0, 40) ||
      doubtMatch?.[1]?.trim().slice(0, 40) ||
      cleanUser.slice(0, 38),
    sessionSummary: `Discussed ${cleanUser.slice(0, 80)}`,
    unresolvedDoubt: doubtMatch?.[1]?.trim() || '',
  };
}

export async function POST(req: NextRequest) {
  try {
    const authHeader =
      req.headers.get('authorization') ||
      req.headers.get('Authorization') ||
      '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    let uid = '';
    if (isAdminConfigured()) {
      if (!token) {
        return NextResponse.json(
          { error: 'Missing Firebase auth token' },
          { status: 401 }
        );
      }
      try {
        const decoded = await getAdminAuth().verifyIdToken(token);
        uid = decoded.uid;
      } catch {
        return NextResponse.json(
          { error: 'Session expired — refreshing...' },
          { status: 401 }
        );
      }
    } else if (token) {
      // Dev fallback without Firebase Admin SDK credentials
      uid = 'local-dev';
    } else {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    const body = (await req.json()) as ExtractBody;

    if (body.action === 'invalidate') {
      invalidateStudentMemoryCache(uid);
      return NextResponse.json({ ok: true, invalidated: true });
    }

    const userText = String(body.userText || '').trim();
    const assistantContent = String(body.assistantContent || '').trim();
    const chatId = String(body.chatId || `chat-${Date.now()}`).trim();

    if (!userText || isTrivialTurn(userText, assistantContent)) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const existing = await loadAiMemoryServer(uid);
    let extracted: RawExtractedMemory = {};

    if (!hasSubqApiKey()) {
      extracted = buildDeterministicExtraction({
        userText,
        assistantContent,
        threadTitle: body.threadTitle,
      });
    } else {
      const existingList = existing.facts.slice(0, 12).join('; ') || 'None yet';
      const systemPrompt = `You maintain concise cross-session student memory for a GATE CSE 2027 AI Tutor.
Return ONLY valid JSON:
{
  "skip": boolean,
  "newFacts": ["0-3 crisp study memory bullets: weak concepts, recurring traps, goals, or preferences. Never repeat existing facts."],
  "studyGoal": "1 short phrase if student stated an active study goal today, else empty string",
  "sessionTopic": "2-5 word topic label",
  "sessionSummary": "1 concise sentence summarizing concept/doubt covered",
  "unresolvedDoubt": "short phrase if student seemed stuck, else empty string"
}
Skip ONLY empty chatter.`;

      const userPrompt = `Existing facts: ${existingList}
Chat ID: ${chatId}
Student asked: ${userText.slice(0, 700)}
Assistant reply summary: ${assistantContent.slice(0, 900)}`;

      const subq = await callSubqChatCompletion({
        systemPrompt,
        userPrompt,
        reasoningEffort: 'low',
        timeoutMs: 25000,
        stream: false,
      });

      if (subq.ok && subq.content.trim()) {
        try {
          extracted = sanitizeAndParseJson<RawExtractedMemory>(subq.content);
        } catch {
          extracted = buildDeterministicExtraction({
            userText,
            assistantContent,
            threadTitle: body.threadTitle,
          });
        }
      } else {
        extracted = buildDeterministicExtraction({
          userText,
          assistantContent,
          threadTitle: body.threadTitle,
        });
      }
    }

    if (extracted.skip) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const today = new Date().toISOString().slice(0, 10);
    const cleanSummary = String(
      extracted.sessionSummary || `Covered ${userText.slice(0, 80)}`
    ).slice(0, 160);
    const updatedDoc = await mergeAndSaveAiMemory(uid, {
      newFacts: Array.isArray(extracted.newFacts) ? extracted.newFacts : [],
      studyGoal: extracted.studyGoal,
      session: {
        chatId,
        date: today,
        topic: String(extracted.sessionTopic || body.threadTitle || userText.slice(0, 35)).slice(0, 50),
        summary: cleanSummary,
        unresolvedDoubt: extracted.unresolvedDoubt
          ? String(extracted.unresolvedDoubt).slice(0, 80)
          : undefined,
        updatedAt: new Date().toISOString(),
      },
    });

    if (updatedDoc.savedCount > 0) {
      if (uid && uid !== 'local-dev' && isAdminConfigured()) {
        await getAdminDb()
          .doc(`users/${uid}/chats/${chatId}`)
          .set(
            {
              summary: cleanSummary,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          )
          .catch(() => undefined);
      }

      invalidateStudentMemoryCache(uid);
    }

    return NextResponse.json({
      ok: true,
      savedCount: updatedDoc.savedCount,
      factsCount: updatedDoc.facts.length,
      sessionsCount: updatedDoc.recentSessions.length,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Memory extraction error',
      },
      { status: 500 }
    );
  }
}
