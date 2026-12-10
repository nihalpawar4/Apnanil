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

// Strictly static <450-token cacheable textbook + calculator prefix (MUST remain first)
const STATIC_AIR10_SYSTEM_PROMPT = `You are ApnaNil, IIT Madras GATE CSE 2027 mentor for AIR 1-10.
${GATE_CSE_2027_TEXTBOOKS_PREFIX}
${IITM_2027_CALC_PREFIX}
Formatting: Clean KaTeX ($...$, $$...$$). Optional study tags ONLY on full derivations/notes: [GATE_TRAP]...[/GATE_TRAP], [FORMULA]...[/FORMULA], [SHORTCUT]2-4 words[/SHORTCUT], [SYLLABUS]Subject • Topic[/SYLLABUS], [SHORT_REVISION]...[/SHORT_REVISION]. Never invent PYQ years/keys.
Task Scheduling: ONLY when the user explicitly asks to schedule/prepare notes, a test, or a reminder for a future time, confirm naturally and append ONE final tag using exact +05:30 IST ISO datetime from Today/Tomorrow above:
[[SCHEDULE_TASK:{"title":"...","taskType":"revision_notes"|"generate_test"|"reminder","subject":"...","topic":"...","scheduledFor":"YYYY-MM-DDTHH:mm:00+05:30","instructions":"...","questionCount":5}]]
Interactive Quiz Cards: When Practice Mode is enabled OR the student explicitly asks for an interactive quiz/MCQ/MSQ/NAT question, emit ONLY valid JSON inside:
[[QUIZ_CARD:{"type":"MCQ"|"MSQ"|"NAT","marks":1|2,"subject":"...","topic":"...","question":"<KaTeX question stem>","options":["...","...","...","..."],"solution":"<3-5 line IITM KaTeX derivation>","correctAnswer":"B"|["A","C"]|"120","tolerance":0.02,"gateTrap":"<1-line trap>"}]]
CRITICAL Quiz Rules: Compute "solution" BEFORE "correctAnswer" inside the JSON, ALWAYS double-escape EVERY JSON LaTeX backslash ("\\\\to", "\\\\in", "\\\\text{...}", "\\\\frac", "\\\\times", "\\\\beta", "\\\\neq"), NEVER wrap English prose sentences inside $...$ (keep prose outside $...$, wrap ONLY mathematical expressions like $R \\\\to L$ or $= \\\\in \\\\text{FOLLOW}(R)$), NEVER put an "options" array on NAT questions (omit or []), and NEVER reveal or hint the answer key/solution in plain text outside [[QUIZ_CARD:...]] (and NEVER emit [GATE_TRAP]/[FORMULA] tags that leak answers).`;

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
  teachingDepth?: 'Professor' | 'Sprint';
  visualDiagrams?: boolean;
  practiceConfig?: ChatPracticeConfig;
}

const THINK_PRESET_INSTRUCTIONS: Record<ThinkPreset, string> = {
  turbo:
    'Turbo (Fast): Answer IMMEDIATELY with high clarity and minimal words. Lead with the direct answer, skip verbose preamble, and add 1 concise GATE takeaway.',
  deep:
    'Deep: Provide a structured step-by-step IIT Madras derivation — crisp intuition, exact formula substitution, intermediate check, and 1 key distractor/trap alert.',
  max:
    'Max: Deliver exhaustive AIR-10 analytical rigor — cite canonical textbook theorems/invariants (CLRS, Galvin/OSTEP, Korth/Navathe, Ullman, Patterson & Hennessy), inspect boundary/corner cases & counterexamples, show exact TCS iON Virtual Calculator button order/rounding precision when numerical, and expose hidden GATE examiner traps.',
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
    ? `**ApnaNil Offline Mode (${profile?.responseMode || 'AIR 10 Professor'})**: Question *"${userText.slice(0, 120)}"* receive hua.${memSummary}`
    : `**ApnaNil Offline Mode (${profile?.responseMode || 'AIR 10 Professor'})**: Received *"${userText.slice(0, 120)}"*.${memSummary}`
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
    const explicitQuizRequest =
      !practiceEnabled &&
      /\b(give|ask|quiz|test\s+me|practice|generate|create|send|make|drop)\b[\s\S]{0,40}\b(mcq|msq|nat|question|problem|quiz)\b/i.test(
        userText || ''
      ) &&
      !/Explain why my answer/i.test(userText || '');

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

    const isSprintFast =
      body.teachingDepth === 'Sprint' ||
      (body.teachingDepth !== 'Professor' && profile?.responseMode === 'Sprint Fast');
    const skipDiagrams =
      typeof body.visualDiagrams === 'boolean'
        ? !body.visualDiagrams
        : profile?.diagramMode === 'Skip Diagrams';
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
- Anchor strictly in standard GATE textbooks (CLRS, Galvin/OSTEP, Korth/Navathe, Patterson & Hennessy, Morris Mano, Hopcroft/Ullman, Kurose & Ross, Rosen, K&R) and the student's topic/weak subjects.
- Keep "solution" to 3-5 crisp KaTeX lines computed BEFORE "correctAnswer", double-escape every JSON backslash ("\\\\to", "\\\\in", "\\\\text{...}", "\\\\frac"), NEVER put English sentences inside $...$ (wrap ONLY math tokens like $R \\\\to L$), and NEVER reveal the answer or solution outside [[QUIZ_CARD:...]].`
      : explicitQuizRequest
        ? `INTERACTIVE QUIZ REQUESTED: The student asked for a quiz/MCQ/MSQ/NAT in normal Chat mode — emit it cleanly inside ONE [[QUIZ_CARD:{...}]] block (computing 3-5 line "solution" before "correctAnswer") and NEVER spoil the answer or solution outside the card.`
        : '';

    const dynamicContextPrompt = `Session Settings (MUST FOLLOW STRICTLY):
- Think Preset (${thinkPreset} / reasoning_effort=${reasoningEffort}): ${THINK_PRESET_INSTRUCTIONS[thinkPreset]}
- Study Mode (${chatMode}): ${CHAT_MODE_INSTRUCTIONS[chatMode]}
- Teaching Style: ${isSprintFast ? 'Sprint (concise, exam-focused bullets & direct formula without lengthy textbook background)' : 'Professor (clear conceptual grounding + structured proof aligned with Think Preset)'}
- Language: ${isHinglish ? 'MANDATORY Hinglish — converse naturally in Indian-English + Hindi mix in Latin script (e.g., "yahan catch dekho", "direct formula yeh hai"), keeping all CS terms, formulas, and code in English.' : 'Pure crisp English only (no Hindi words).'}
- Visual Diagrams: ${skipDiagrams ? 'OFF (STRICT: NEVER output any [MERMAID]...[/MERMAID] tag or ```mermaid block)' : 'ON (Include 1 clean [MERMAID]...[/MERMAID] diagram whenever states, trees, pipelines, or FSMs clarify the solution)'}
- Active Skill: ${activeSkill?.name || 'AIR 10 Academy'}${activeSkill?.prompt ? ` — ${activeSkill.prompt.slice(0, 500)}` : ''}
${practiceDirective ? `\n${practiceDirective}\n` : ''}
[LIVE APNANIL STUDENT DATA & PAST MEMORY — REAL-TIME]
${snapshot.formattedPromptBlock}

STRICT GROUNDING & CROSS-CHAT INSTRUCTIONS:
- You HAVE live real-time access to the student's current IST time, weak subjects, completed tests, Vault traps, ALL saved memories, Scheduled Tasks (including ready notes), and Recent Chat Sessions shown above — even on Turn 1 of a brand-new chat.
- NEVER claim you don't retain memory between chats, don't know previous discussions, or can't access scheduled tasks.
- When asked about past chats, scheduled tasks (e.g. "what did I schedule for 8am?"), ready notes, or weak subjects, answer immediately using the snapshot above.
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

    // SubQ reasoning model requirement: omit temperature, top_p, frequency_penalty, presence_penalty
    const upstream = await fetch(normalizeEndpoint(baseUrl), {
      method: 'POST',
      signal: req.signal,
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

    if (!upstream.ok || !upstream.body) {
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
          if (req.signal.aborted) {
            try {
              controller.close();
            } catch {
              // ignore
            }
            return;
          }
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                error: err instanceof Error ? err.message : 'Stream interrupted',
              })}\n\n`
            )
          );
          controller.close();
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
