import { NextRequest } from 'next/server';
import { AIR10_ACADEMY_SYSTEM_CORE } from '@/data/defaultSkills';
import { AISkill, ChatMessage, UserProfile } from '@/types';

export const runtime = 'nodejs';

interface ChatRequestBody {
  history?: ChatMessage[];
  userText: string;
  imageDataUrl?: string;
  activeSkill?: AISkill | null;
  profile?: UserProfile;
}

function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.subq.ai/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

function parseStructuredOutput(raw: string) {
  const extract = (tag: string, text: string) => {
    const regex = new RegExp(`\\[${tag}\\]([\\s\\S]*?)\\[\\/${tag}\\]`, 'i');
    const match = text.match(regex);
    if (!match) return { val: undefined, rest: text };
    return { val: match[1].trim(), rest: text.replace(regex, '').trim() };
  };

  let working = raw;
  const trap = extract('GATE_TRAP', working);
  working = trap.rest;
  const formula = extract('FORMULA', working);
  working = formula.rest;
  const shortcut = extract('SHORTCUT', working);
  working = shortcut.rest;
  const syllabus = extract('SYLLABUS', working);
  working = syllabus.rest;
  const revision = extract('SHORT_REVISION', working);
  working = revision.rest;
  const mermaid = extract('MERMAID', working);
  working = mermaid.rest;

  return {
    content: working.trim(),
    trapAlert: trap.val,
    formulaBlock: formula.val,
    shortcutLabel: shortcut.val,
    syllabusTag: syllabus.val,
    revisionNote: revision.val,
    mermaidCode: mermaid.val
      ? mermaid.val.replace(/^```(?:mermaid)?/i, '').replace(/```$/i, '').trim()
      : undefined,
  };
}

function buildOfflineStructuredString(
  userText: string,
  profile?: UserProfile,
  skill?: AISkill | null
): string {
  const isHinglish = profile?.language === 'Hinglish';
  const showDiagrams = profile?.diagramMode !== 'Skip Diagrams';
  const lower = userText.toLowerCase();

  if (lower.includes('start today') || lower.includes('daily') || lower.includes('session')) {
    return `[GATE_TRAP]Do not mark any subtopic Mastered solely after reading theory — solve at least 15 timed PYQs with zero calculation slips first.[/GATE_TRAP]
[FORMULA]**Sprint Day ${profile?.sprintDay || 18} / 50 Objective**\n- Target: **${profile?.targetRank || 'AIR 1–10 (90+ / 100)'}**\n- Focus Area: **${profile?.focusSubject || 'OS & Algorithms'}**[/FORMULA]
[SHORTCUT]Daily Mentor Plan[/SHORTCUT]
[SYLLABUS]Day ${profile?.sprintDay || 18} • Sprint[/SYLLABUS]
${
  showDiagrams
    ? `[MERMAID]flowchart LR
    A[Recall Yesterday Traps] --> B[Core Theory & Math]
    B --> C[3 Progressive Examples]
    C --> D[Timed PYQ Drill]
    D --> E[Log Mistakes][/MERMAID]`
    : ''
}
${
  isHinglish
    ? `### Aaj ka AIR 10 Academy Session (Day ${profile?.sprintDay || 18} / 50)\n\n1. **Prior Study & Mistakes Check:** Sabse pehle ${profile?.weakSubjects?.join(', ') || 'Operating Systems & Algorithms'} ke pichle flagged mistakes revise karo.\n2. **Today's Objective:** Intuition $\\to$ mathematical derivation $\\to$ IIT-GATE examples $\\to$ timed PYQs.\n3. **Homework & Spaced Recall:** 15-Q drill complete karke mistakes tag karo (\`Conceptual\` / \`Calculation\` / \`Guessing\`).`
    : `### Today's AIR 10 Academy Session (Day ${profile?.sprintDay || 18} / 50)\n\n1. **Check Mistakes & Revision Due:** Review flagged errors in ${profile?.weakSubjects?.join(', ') || 'Operating Systems & Algorithms'}.\n2. **Today's Core Objective:** Achieve zero-error mastery on **${profile?.focusSubject || 'OS & Algorithms'}**.\n3. **Homework & Spaced Recall:** Complete a 15-question timed drill, tag errors (\`Conceptual\` / \`Calculation\` / \`Guessing\`), and schedule Day +1 / +3 / +7 revision.`
}
[SHORT_REVISION]What I Learned → Must Remember → Mistakes → Homework → Spaced Revision (D+1, D+3, D+7).[/SHORT_REVISION]`;
  }

  return `[GATE_TRAP]Configure \`SUBQ_API_KEY\` in your Vercel / \`.env.local\` environment variables to unlock live SubQ streaming inference.[/GATE_TRAP]
[FORMULA]$$T(n) = 3T(n/3) + n \\log n \\implies T(n) = \\Theta(n \\log^2 n)$$[/FORMULA]
[SHORTCUT]${skill?.name || 'AIR 10 Academy'}[/SHORTCUT]
[SYLLABUS]${profile?.focusSubject || 'GATE CSE 2027'}[/SYLLABUS]
${
  showDiagrams
    ? `[MERMAID]flowchart TD
    Q[Read Problem Carefully] --> U[Check Units & Edge Cases]
    U --> F[Apply Exact Theorem]
    F --> V[Verify Boundary n=0,1][/MERMAID]`
    : ''
}
${
  isHinglish
    ? `**ApnaNil Offline Preview (${profile?.responseMode || 'AIR 10 Professor'})**: Tumhara question *"${userText.slice(0, 120)}"* receive hua. Live SubQ SSE streaming aur Vision image parsing ke liye server environment mein \`SUBQ_API_KEY\` set karo.`
    : `**ApnaNil Offline Preview (${profile?.responseMode || 'AIR 10 Professor'})**: Received *"${userText.slice(0, 120)}"*. Set \`SUBQ_API_KEY\` in \`.env.local\` or Vercel Environment Variables to enable live SubQ streaming derivations and Vision photo analysis.`
}
[SHORT_REVISION]Always verify theorem preconditions (positive weights for Dijkstra, non-trivial semantic property for Rice Theorem, unit consistency in EMAT).[/SHORT_REVISION]`;
}

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  try {
    const body = (await req.json()) as ChatRequestBody;
    const { history = [], userText, imageDataUrl, activeSkill, profile } = body;

    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = (process.env.SUBQ_MODEL || 'subq-savant-1.4').trim();

    // Simulated fast SSE stream when SUBQ_API_KEY is not configured yet
    if (!apiKey) {
      const fullText = buildOfflineStructuredString(userText || '', profile, activeSkill);
      const parsed = parseStructuredOutput(fullText);
      const stream = new ReadableStream({
        async start(controller) {
          const words = parsed.content.split(' ');
          for (let i = 0; i < words.length; i += 4) {
            const chunk = words.slice(i, i + 4).join(' ') + ' ';
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ delta: chunk })}\n\n`)
            );
            await new Promise((r) => setTimeout(r, 20));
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
          Connection: 'keep-alive',
        },
      });
    }

    const isSprintFast = profile?.responseMode === 'Sprint Fast';
    const skipDiagrams = profile?.diagramMode === 'Skip Diagrams';
    const isHinglish = profile?.language === 'Hinglish';

    const systemPrompt = `${AIR10_ACADEMY_SYSTEM_CORE}

STUDENT CONTEXT:
- Target: ${profile?.targetRank || 'AIR 1–10 (90+ / 100)'}
- 50-Day Sprint Day: ${profile?.sprintDay || 18} / 50
- Focus Subject: ${profile?.focusSubject || 'OS & Algorithms'}
- Weak Subjects: ${profile?.weakSubjects?.join(', ') || 'None listed'}
- Response Mode: ${isSprintFast ? 'SPRINT FAST (concise, crisp, direct solution & key formula)' : 'AIR 10 PROFESSOR (10-step zero-to-mastery pedagogy: why it exists, everyday analogy, intuition, formal definition, prerequisite math + derivation, symbols/traps, simple->intermediate->hard examples, cross-subject links, progressive practice)'}
- Language: ${isHinglish ? 'Hinglish (Hindi in Latin script + crisp English CS terms)' : 'Simple, crystal-clear English'}
- Visual Diagrams: ${skipDiagrams ? 'SKIP DIAGRAMS (do NOT emit [MERMAID] blocks; text/math only)' : 'DIAGRAMS ON (when useful for DFA/NFA, recursion trees, pipelines, OS scheduling, packets, ER models, emit clean valid Mermaid flowchart/sequence code inside [MERMAID]...[/MERMAID])'}

ACTIVE SKILL (${activeSkill?.name || 'GATE CSE 2027 — AIR 10 ACADEMY'}):
${activeSkill?.prompt || ''}

STRUCTURED TAGS (optional wrappers around dedicated highlight blocks):
[GATE_TRAP]1-2 sentence warning exposing the subtle IIT examiner trap[/GATE_TRAP]
[FORMULA]Key KaTeX formulas and validity conditions[/FORMULA]
[SHORTCUT]2-4 word shortcut label[/SHORTCUT]
[SYLLABUS]Subject • Subtopic[/SYLLABUS]
[SHORT_REVISION]1-2 sentence high-yield takeaway[/SHORT_REVISION]
${skipDiagrams ? '' : '[MERMAID]valid mermaid flowchart LR or TD diagram without markdown fences[/MERMAID]'}`;

    const recentMessages = history.slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const userPayload: unknown = imageDataUrl
      ? [
          { type: 'text', text: userText || 'Analyze this GATE CSE image.' },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : userText;

    const upstream = await fetch(normalizeEndpoint(baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: true,
        temperature: isSprintFast ? 0.3 : 0.45,
        messages: [
          { role: 'system', content: systemPrompt },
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
                const delta = parsedLine?.choices?.[0]?.delta?.content || '';
                if (delta) {
                  fullAccumulated += delta;
                  controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`)
                  );
                }
              } catch {
                // Ignore partial SSE JSON lines
              }
            }
          }

          const finalParsed = parseStructuredOutput(fullAccumulated);
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ done: true, parsed: finalParsed })}\n\n`)
          );
          controller.close();
        } catch (err) {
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
