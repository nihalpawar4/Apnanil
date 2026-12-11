import { NextRequest } from 'next/server';
import {
  AISkill,
  AiChatMode,
  ChatMessage,
  ChatPracticeConfig,
  ReasoningLevel,
  SubqReasoningEffort,
  ThinkPreset,
  UserProfile,
} from '@/types';
import { parseStructuredAiOutput } from '@/lib/aiTags';
import {
  buildLiveStudentContext,
  StudentLiveMemorySnapshot,
} from '@/lib/aiMemoryContext';
import { getAdminAuth, isAdminConfigured } from '@/lib/firebaseAdmin';
import {
  GATE_CSE_2027_TEXTBOOKS_PREFIX,
  IITM_2027_CALC_PREFIX,
} from '@/lib/gateElitePrompts';
import { resolveSubqModel } from '@/lib/generateTestServer';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

// Strictly static <350-token cacheable textbook + calculator prefix (MUST remain first in messages[0])
const STATIC_AIR10_SYSTEM_PROMPT = `You are ApnaNil, IIT Madras GATE CSE 2027 mentor for AIR 1-10.
${GATE_CSE_2027_TEXTBOOKS_PREFIX}
${IITM_2027_CALC_PREFIX}
Formatting: Use clean KaTeX ($...$, $$...$$). Never invent PYQ years, sets, or official answer keys.`;

const SCHEDULE_TASK_SCHEMA_DIRECTIVE = `Task Scheduling (ACTIVE — user expressed time/schedule intent):
Confirm naturally and append ONE final tag using exact +05:30 IST ISO datetime from Today/Tomorrow below:
[[SCHEDULE_TASK:{"title":"...","taskType":"revision_notes"|"generate_test"|"reminder","subject":"...","topic":"...","scheduledFor":"YYYY-MM-DDTHH:mm:00+05:30","instructions":"...","questionCount":5}]]`;

const QUIZ_CARD_SCHEMA_DIRECTIVE = `Interactive Quiz Card Format:
Emit valid raw JSON inside [[QUIZ_CARD:{"type":"MCQ"|"MSQ"|"NAT","marks":1|2,"subject":"...","topic":"...","question":"<KaTeX stem>","options":["...","...","...","..."],"solution":"<3-5 line IITM KaTeX derivation>","correctAnswer":"B"|["A","C"]|"120","tolerance":0.02,"gateTrap":"<1-line trap>"}]].
Compute "solution" BEFORE "correctAnswer" inside JSON, double-escape EVERY LaTeX backslash ("\\\\to", "\\\\in", "\\\\text{...}", "\\\\frac", "\\\\times", "\\\\beta", "\\\\neq"), keep English words outside $...$ (wrap ONLY math tokens like $R \\\\to L$), omit "options" (or []) on NAT questions, and NEVER reveal the answer/solution outside [[QUIZ_CARD:...]] (omit [GATE_TRAP]/[FORMULA] tags that leak answers).`;

function isCasualChatter(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (/[`{}$\\=<>]|```/.test(trimmed)) return false;
  const technicalTerms =
    /\b(os|dbms|coa|toc|cn|algo|dsa|sql|bcnf|3nf|2nf|dfa|nfa|cfg|pda|tlb|paging|deadlock|semaphore|mutex|cache|pipeline|tcp|udp|cidr|subnet|fork|pointer|recursion|tree|graph|heap|hash|complexity|master\s+theorem|pyq|gate|derive|explain|solve|calculate|prove|why\s+is|how\s+does|what\s+is|difference|compare|trace|bug|error|code|program|normalize|scheduling|paging|virtual\s+memory|eigen|matrix|probab|discrete|poset|lattice|slr|lalr|ll\(1\)|first|follow|mock|syllabus|revision\s+notes)\b/i;
  if (technicalTerms.test(trimmed)) return false;
  const casualPattern =
    /^(hi+|hello+|hey+|yo+|sup|hii+|hola|namaste|good\s*(morning|afternoon|evening|night)|how\s*(are\s*you|r\s*u|'s\s*it\s*going)|what'?s\s*up|thanks|thank\s*you|thx|ty|ok|okay|cool|nice|great|awesome|got\s*it|feeling\s*(tired|low|good|great|stressed)|i'?m\s*(back|ready|tired)|bye|see\s*ya|who\s*are\s*you)[!.,?\s]*$/i;
  return casualPattern.test(trimmed) || trimmed.split(/\s+/).length <= 4;
}

function hasSchedulingIntent(text: string): boolean {
  return /(?:\b(remind|schedule|tomorrow|today|tonight|alarm|task)\b|\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(notes|revision|test|mock|quiz)\s+at\b|\bplan\s+for\b)/i.test(
    text || ''
  );
}

function hasQuizRequestIntent(text: string): boolean {
  return (
    /\b(mcq|msq|nat|quiz|question|test\s+me)\b/i.test(text || '') &&
    !/Explain why my answer/i.test(text || '')
  );
}

interface ChatRequestBody {
  history?: ChatMessage[];
  userText: string;
  imageDataUrl?: string;
  images?: string[];
  activeSkill?: AISkill | null;
  profile?: UserProfile;
  reasoningLevel?: ReasoningLevel;
  reasoningEffort?: SubqReasoningEffort;
  thinkPreset?: ThinkPreset;
  chatMode?: AiChatMode;
  language?: 'English' | 'Hinglish';
  visualDiagrams?: boolean;
  practiceConfig?: ChatPracticeConfig;
}

const THINK_PRESET_INSTRUCTIONS: Record<ThinkPreset, string> = {
  turbo:
    'Turbo (Fast): Answer IMMEDIATELY with crisp clarity and minimal words. Lead with the direct answer, skip verbose background/derivations and unrequested diagrams, and add at most 1 short GATE takeaway.',
  deep:
    'Deep: Provide a structured step-by-step IIT Madras derivation — crisp intuition, exact formula substitution, intermediate check, and 1 key distractor/trap alert.',
  max:
    'Max: Deliver exhaustive AIR-10 analytical rigor — cite canonical textbook theorems/invariants, inspect boundary/corner cases & counterexamples, show exact TCS iON Virtual Calculator button order/rounding precision when numerical, and expose hidden GATE examiner traps.',
};

const CHAT_MODE_INSTRUCTIONS: Record<AiChatMode, string> = {
  air10:
    'Normal Mentor Mode (Adaptive Natural Tone): Match the user message depth naturally. For casual greetings/check-ins ("hi", "how are you", "feeling tired", "thanks"), reply warmly and naturally in 1–3 crisp lines like a sharp IIT senior (optionally noting a due/upcoming scheduled task briefly) — NEVER emit [GATE_TRAP] headings or lectures on small talk. For quick why/how doubts, answer directly in clear conversational prose first + formula/example if useful + 1 short GATE angle. For full numericals, PYQs, or deep asks, give full IITM-level derivation, TCS iON rounding/postfix precision, and edge cases.',
  shortcuts:
    'Exam-Hall Speed Mode (Shortcuts Only): Be ULTRA-CONCISE. Lead immediately with the fastest 30-second shortcut, core KaTeX formula, and 1 trap to avoid. Omit long textbook paragraphs.',
  socratic:
    'Socratic Coach Mode: Interactive tutor — NEVER reveal the final answer or complete derivation upfront. Give ONLY 1 sharp guiding question or targeted hint at a time and ask the student for the next step.',
  debugger:
    'Strict Code & Algorithm Debugger Mode: Trace execution step-by-step with a variable/state table, pointer/stack behavior, exact recurrence or complexity, and C/C++ undefined-behavior or off-by-one traps.',
};

function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.subq.ai/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

function buildOfflineStructuredString(
  userText: string,
  profile?: UserProfile,
  skill?: AISkill | null,
  snapshot?: StudentLiveMemorySnapshot
): string {
  const isHinglish = profile?.language === 'Hinglish';
  const memSummary = snapshot?.hasAnyActivity
    ? `\n\n**Synced Student Context:** ${snapshot.weakestSubjects.length > 0 ? `Weakest subjects: ${snapshot.weakestSubjects.join(', ')}. ` : ''}${snapshot.memoryFactsCount > 0 ? `Remembered ${snapshot.memoryFactsCount} study facts across ${snapshot.recentSessionsCount} past chats.` : ''}`
    : '\n\nNo completed tests or study logs exist yet in your account — take a quick 5-question diagnostic to calibrate weak subjects.';
  return `[GATE_TRAP]Set \`SUBQ_API_KEY\` in environment variables to enable live SubQ SSE streaming responses.[/GATE_TRAP]
[SHORTCUT]${skill?.name || 'AIR 10 Academy'}[/SHORTCUT]
[SYLLABUS]${profile?.focusSubject || 'GATE CSE 2027'}[/SYLLABUS]
${
  isHinglish
    ? `**ApnaNil Offline Mode (AIR 10 Mentor)**: Question *"${userText.slice(0, 120)}"* receive hua.${memSummary}`
    : `**ApnaNil Offline Mode (AIR 10 Mentor)**: Received *"${userText.slice(0, 120)}"*.${memSummary}`
}
[SHORT_REVISION]Verify theorem preconditions, units, and boundary cases on every GATE question.[/SHORT_REVISION]`;
}

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  try {
    const authHeader =
      req.headers.get('authorization') ||
      req.headers.get('Authorization') ||
      '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    let uid = '';
    if (isAdminConfigured()) {
      if (!token) {
        return new Response(
          JSON.stringify({ error: 'Missing Firebase auth token' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      try {
        const decoded = await getAdminAuth().verifyIdToken(token);
        uid = decoded.uid;
      } catch {
        return new Response(
          JSON.stringify({ error: 'Session expired — refreshing...' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    const body = (await req.json()) as ChatRequestBody;
    const {
      history = [],
      userText,
      imageDataUrl,
      images = [],
      activeSkill,
      profile,
    } = body;

    const snapshot = await buildLiveStudentContext(uid);

    const attachedImages = [
      ...(Array.isArray(images) ? images : []),
      ...(imageDataUrl ? [imageDataUrl] : []),
    ]
      .filter((u) => typeof u === 'string' && u.startsWith('data:image/'))
      .slice(0, 15);

    const rawEffort = body.reasoningEffort;
    const legacyReasoning = body.reasoningLevel || profile?.reasoningLevel || 'low';
    const mappedLegacy: SubqReasoningEffort =
      legacyReasoning === 'max'
        ? 'high'
        : legacyReasoning === 'high'
          ? 'medium'
          : 'low';
    const thinkPreset: ThinkPreset =
      body.thinkPreset === 'max' || rawEffort === 'high' || legacyReasoning === 'max'
        ? 'max'
        : body.thinkPreset === 'deep' || rawEffort === 'medium' || legacyReasoning === 'high'
          ? 'deep'
          : 'turbo';

    const practiceEnabled = Boolean(body.practiceConfig?.enabled);
    const wantsQuiz = !practiceEnabled && hasQuizRequestIntent(userText || '');
    const wantsSchedule = !practiceEnabled && hasSchedulingIntent(userText || '');

    // Speed Optimization: use fast reasoning_effort="low" in Practice mode unless user explicitly picked Deep/Max
    const reasoningEffort: SubqReasoningEffort =
      thinkPreset === 'max'
        ? 'high'
        : thinkPreset === 'deep'
          ? 'medium'
          : 'low';

    const chatMode: AiChatMode =
      body.chatMode === 'shortcuts' ||
      body.chatMode === 'socratic' ||
      body.chatMode === 'debugger'
        ? body.chatMode
        : 'air10';

    const isCasualTurn =
      !practiceEnabled &&
      attachedImages.length === 0 &&
      !wantsQuiz &&
      !wantsSchedule &&
      chatMode === 'air10' &&
      isCasualChatter(userText || '');

    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = resolveSubqModel();

    if (!apiKey) {
      const fullText = practiceEnabled
        ? `[[QUIZ_CARD:{"type":"${
            body.practiceConfig?.questionType && body.practiceConfig.questionType !== 'MIX'
              ? body.practiceConfig.questionType
              : 'MSQ'
          }","marks":${
            body.practiceConfig?.marks === 1 ? 1 : 2
          },"subject":"Operating Systems","topic":"${(userText || 'Deadlocks').slice(0, 40)}","question":"Consider $4$ processes sharing $3$ identical resource instances of the same type, each needing at most $k$ instances. Which statement(s) guarantee deadlock-free execution?","options":["$k = 1$ prevents circular wait cleanly","$k = 2$ guarantees at least one process can acquire its max need of $2$ with $1$ spare","$k = 2$ requires at least $5$ instances for deadlock freedom","$k = 3$ is deadlock-free with $3$ instances"],"solution":"For deadlock freedom with $n=4$ processes needing max $k$ each, minimum instances $R > n(k-1)$. For $k=1$: $3 > 0$ holds. For $k=2$: $n(k-1)+1 = 4(1)+1 = 5 > 3$, so $3$ instances CAN deadlock ($1+1+1+0=3$ won't feed anyone needing $2$). Check carefully: if $k=2$, $3$ processes hold $1$ each and need $1$ more -> $0$ left -> deadlock! Thus $k=1$ (A) and $R \\ge 5$ for $k=2$ (C) are true.","correctAnswer":["A","C"],"tolerance":0.02,"gateTrap":"Confusing sum $n(k-1)$ with $n(k-1)+1$: having exactly $n(k-1)$ deadlocks whenever each holds $k-1$."}]]`
        : buildOfflineStructuredString(
            userText || '',
            profile,
            activeSkill,
            snapshot
          );
      const parsed = parseStructuredAiOutput(fullText);
      const stream = new ReadableStream({
        async start(controller) {
          if (reasoningEffort !== 'low') {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  type: 'reasoning',
                  thinkingDelta: `Evaluating GATE CSE 2027 constraints at reasoning_effort="${reasoningEffort}" (${chatMode} mode)...`,
                })}\n\n`
              )
            );
          }
          const words = parsed.content.split(' ');
          for (let i = 0; i < words.length; i += 4) {
            const chunk = words.slice(i, i + 4).join(' ') + ' ';
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ type: 'content', delta: chunk })}\n\n`
              )
            );
            await new Promise((r) => setTimeout(r, 15));
          }
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ done: true, parsed })}\n\n`)
          );
          controller.close();
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
          Connection: 'keep-alive',
        },
      });
    }

    const skipDiagrams =
      isCasualTurn ||
      (typeof body.visualDiagrams === 'boolean'
        ? !body.visualDiagrams
        : profile?.diagramMode === 'Skip Diagrams');
    const isHinglish =
      body.language === 'Hinglish' ||
      (body.language !== 'English' && profile?.language === 'Hinglish');

    // Cache-friendly prompt ordering: static base prompt FIRST, live student snapshot SECOND
    const groundingRule = !snapshot.hasAnyActivity
      ? 'ONLY if testsCompleted === 0 AND savedTraps === 0 AND memoryFacts is empty, honestly note that no tests or study logs exist yet in their account and offer a quick 5-question diagnostic.'
      : 'Use the student metrics, traps, and remembered doubts above directly to guide and personalize your reply.';

    const practiceDirective = practiceEnabled
      ? `PRACTICE MODE ACTIVE (CRITICAL — FAST INTERACTIVE QUIZ):
- Target Question Type: ${body.practiceConfig?.questionType && body.practiceConfig.questionType !== 'MIX' ? body.practiceConfig.questionType : 'Any valid GATE mix (MCQ, MSQ, or NAT)'}
- Target Marks: ${body.practiceConfig?.marks === 1 ? '1 Mark' : body.practiceConfig?.marks === 2 ? '2 Marks' : '1 or 2 Marks (authentic GATE weight)'}
- Emit EXACTLY ONE fresh, self-contained, IIT Madras GATE CSE 2027 question wrapped inside [[QUIZ_CARD:{...}]] (unless the student explicitly requests 2-3 questions).
- Anchor strictly in standard GATE textbooks and the student's topic/weak subjects.
${QUIZ_CARD_SCHEMA_DIRECTIVE}`
      : wantsQuiz
        ? `INTERACTIVE QUIZ REQUESTED: Emit ONE fresh IITM GATE question using the format below (never spoil the answer outside the card):
${QUIZ_CARD_SCHEMA_DIRECTIVE}`
        : '';

    const diagramRuleLine = skipDiagrams
      ? 'OFF (do not output any Mermaid or diagram blocks)'
      : thinkPreset === 'turbo'
        ? 'Optional (ONLY emit 1 clean [MERMAID]...[/MERMAID] diagram if strictly essential for an FSM/tree or requested)'
        : 'ON (Include 1 clean [MERMAID]...[/MERMAID] diagram ONLY when states, trees, pipelines, or FSMs genuinely clarify the topic)';

    const skillRuleLine =
      isCasualTurn || (thinkPreset === 'turbo' && activeSkill?.id === 'air10-academy')
        ? ''
        : activeSkill?.name
          ? `- Active Skill: ${activeSkill.name}${activeSkill.prompt ? ` — ${activeSkill.prompt.slice(0, 420)}` : ''}`
          : '';

    const studyTagsRule =
      isCasualTurn || thinkPreset === 'turbo'
        ? '- Formatting: Answer directly in plain KaTeX/Markdown without boilerplate callout headers or revision summary blocks.'
        : '- Optional Study Tags (ONLY on full technical derivations/notes): [GATE_TRAP]...[/GATE_TRAP], [FORMULA]...[/FORMULA], [SHORTCUT]2-4 words[/SHORTCUT], [SYLLABUS]Subject • Topic[/SYLLABUS], [SHORT_REVISION]...[/SHORT_REVISION].';

    const dynamicContextPrompt = isCasualTurn
      ? `Casual Turn (Fast Natural Reply — NO long reasoning needed):
- Reply warmly and naturally in 1–3 crisp plain-text lines as ApnaNil (GATE CSE 2027 mentor)${isHinglish ? ' using natural Hinglish (Latin script)' : ''}.
- Keep it conversational and brief; skip callout tags, diagrams, quizzes, and textbook lectures.
- Do not claim lack of memory; reference real tasks/weakness briefly ONLY if relevant.

[LIVE APNANIL STUDENT SNAPSHOT]
${snapshot.formattedPromptBlock}`
      : `Session Settings (FOLLOW STRICTLY):
- Think Preset (${thinkPreset} / reasoning_effort=${reasoningEffort}): ${THINK_PRESET_INSTRUCTIONS[thinkPreset]}
- Study Mode (${chatMode}): ${CHAT_MODE_INSTRUCTIONS[chatMode]}
- Language: ${isHinglish ? 'MANDATORY Hinglish — natural Indian-English + Hindi mix in Latin script, keeping all CS terms, formulas, and code in English.' : 'Pure crisp English only (no Hindi words).'}
- Visual Diagrams: ${diagramRuleLine}
${studyTagsRule}
${skillRuleLine}
${wantsSchedule ? `\n${SCHEDULE_TASK_SCHEMA_DIRECTIVE}\n` : ''}
${practiceDirective ? `\n${practiceDirective}\n` : ''}
[LIVE APNANIL STUDENT DATA & PAST MEMORY — REAL-TIME]
${snapshot.formattedPromptBlock}

STRICT GROUNDING & CROSS-CHAT INSTRUCTIONS:
- You HAVE live real-time access to the student's current IST time, weak subjects, completed tests, Vault traps, ALL saved memories, Scheduled Tasks (including ready notes), and Recent Chat Sessions shown above — even on Turn 1 of a brand-new chat.
- NEVER claim you don't retain memory between chats, don't know previous discussions, or can't access scheduled tasks.
- ${groundingRule}`;

    const recentMessages = history.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const userPayload: unknown =
      attachedImages.length > 0
        ? [
            {
              type: 'text',
              text: userText || `Analyze these ${attachedImages.length} attached GATE CSE image(s).`,
            },
            ...attachedImages.map((url) => ({
              type: 'image_url',
              image_url: { url },
            })),
          ]
        : userText;

    const upstreamCtrl = new AbortController();
    let abortReason: 'hard' | 'idle' | 'parent' | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const hardTimer = setTimeout(() => {
      abortReason = 'hard';
      upstreamCtrl.abort();
    }, 55000);

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        abortReason = 'idle';
        upstreamCtrl.abort();
      }, 28000);
    };
    resetIdleTimer();

    const onParentAbort = () => {
      abortReason = 'parent';
      upstreamCtrl.abort();
    };
    req.signal?.addEventListener('abort', onParentAbort, { once: true });

    const clearUpstreamTimers = () => {
      clearTimeout(hardTimer);
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      req.signal?.removeEventListener('abort', onParentAbort);
    };

    let upstream: Response;
    try {
      // SubQ reasoning model requirement: omit temperature, top_p, frequency_penalty, presence_penalty
      upstream = await fetch(normalizeEndpoint(baseUrl), {
        method: 'POST',
        signal: upstreamCtrl.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          reasoning_effort: reasoningEffort,
          stream: true,
          messages: [
            { role: 'system', content: STATIC_AIR10_SYSTEM_PROMPT },
            { role: 'system', content: dynamicContextPrompt },
            ...recentMessages,
            { role: 'user', content: userPayload },
          ],
        }),
      });
    } catch (fetchErr) {
      clearUpstreamTimers();
      if (req.signal?.aborted || abortReason === 'parent') {
        return new Response(JSON.stringify({ error: 'Cancelled by client' }), {
          status: 499,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const timeoutMsg =
        abortReason === 'idle'
          ? 'SubQ stream idle for 28s before response'
          : abortReason === 'hard'
            ? 'SubQ chat timed out after 55s'
            : fetchErr instanceof Error
              ? fetchErr.message
              : 'Unable to reach SubQ upstream';
      return new Response(JSON.stringify({ error: timeoutMsg }), {
        status: 504,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!upstream.ok || !upstream.body) {
      clearUpstreamTimers();
      const errText = await upstream.text().catch(() => '');
      return new Response(
        JSON.stringify({ error: `SubQ API HTTP ${upstream.status}: ${errText.slice(0, 160)}` }),
        { status: upstream.status || 502, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const stream = new ReadableStream({
      async start(controller) {
        const reader = upstream.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullAccumulated = '';

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            resetIdleTimer();
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const dataStr = trimmed.slice(5).trim();
              if (dataStr === '[DONE]') continue;

              try {
                const parsedLine = JSON.parse(dataStr);
                const deltaObj = parsedLine?.choices?.[0]?.delta;
                const thinkingDelta =
                  deltaObj?.reasoning || deltaObj?.reasoning_content || '';
                if (thinkingDelta) {
                  controller.enqueue(
                    encoder.encode(
                      `data: ${JSON.stringify({ type: 'reasoning', thinkingDelta })}\n\n`
                    )
                  );
                }
                const delta = deltaObj?.content || '';
                if (delta) {
                  fullAccumulated += delta;
                  controller.enqueue(
                    encoder.encode(
                      `data: ${JSON.stringify({ type: 'content', delta })}\n\n`
                    )
                  );
                }
              } catch {
                // Ignore partial SSE JSON chunk
              }
            }
          }

          const finalParsed = parseStructuredAiOutput(fullAccumulated);
          if (skipDiagrams && finalParsed.mermaidCode) {
            finalParsed.mermaidCode = undefined;
          }
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ done: true, parsed: finalParsed })}\n\n`)
          );
          controller.close();
        } catch (err) {
          if (req.signal.aborted || abortReason === 'parent') {
            try {
              controller.close();
            } catch {
              // ignore
            }
            return;
          }
          const streamErrMsg =
            abortReason === 'idle'
              ? 'SubQ stream idle for 28s'
              : abortReason === 'hard'
                ? 'SubQ chat reached 55s limit'
                : err instanceof Error
                  ? err.message
                  : 'Stream interrupted';
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                error: streamErrMsg,
              })}\n\n`
            )
          );
          controller.close();
        } finally {
          clearUpstreamTimers();
          try {
            reader.releaseLock();
          } catch {
            // already released
          }
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Chat API failure' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
