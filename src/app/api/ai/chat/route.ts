import { NextRequest } from 'next/server';
import { AISkill, ChatMessage, ReasoningLevel, UserProfile } from '@/types';
import { parseStructuredAiOutput } from '@/lib/aiTags';
import { resolveSubqModel } from '@/lib/generateTestServer';

export const runtime = 'nodejs';

interface ChatRequestBody {
  history?: ChatMessage[];
  userText: string;
  imageDataUrl?: string;
  images?: string[];
  activeSkill?: AISkill | null;
  profile?: UserProfile;
  reasoningLevel?: ReasoningLevel;
}

function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.subq.ai/v1').trim().replace(/\/+$/, '');
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
}

function buildOfflineStructuredString(
  userText: string,
  profile?: UserProfile,
  skill?: AISkill | null
): string {
  const isHinglish = profile?.language === 'Hinglish';
  return `[GATE_TRAP]Set \`SUBQ_API_KEY\` in environment variables to enable live SubQ SSE streaming responses.[/GATE_TRAP]
[SHORTCUT]${skill?.name || 'AIR 10 Academy'}[/SHORTCUT]
[SYLLABUS]${profile?.focusSubject || 'GATE CSE 2027'}[/SYLLABUS]
${
  isHinglish
    ? `**ApnaNil Offline Mode (${profile?.responseMode || 'AIR 10 Professor'})**: Question *"${userText.slice(0, 120)}"* receive hua. Live SubQ streaming aur multi-image analysis ke liye \`SUBQ_API_KEY\` configure karein.`
    : `**ApnaNil Offline Mode (${profile?.responseMode || 'AIR 10 Professor'})**: Received *"${userText.slice(0, 120)}"*. Configure \`SUBQ_API_KEY\` on the server to unlock live SubQ streaming and multimodal Vision analysis.`
}
[SHORT_REVISION]Verify theorem preconditions, units, and boundary cases on every GATE question.[/SHORT_REVISION]`;
}

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  try {
    const body = (await req.json()) as ChatRequestBody;
    const {
      history = [],
      userText,
      imageDataUrl,
      images = [],
      activeSkill,
      profile,
    } = body;

    const attachedImages = [
      ...(Array.isArray(images) ? images : []),
      ...(imageDataUrl ? [imageDataUrl] : []),
    ]
      .filter((u) => typeof u === 'string' && u.startsWith('data:image/'))
      .slice(0, 15);

    const rawReasoning =
      body.reasoningLevel || profile?.reasoningLevel || 'low';
    const reasoningEffort: ReasoningLevel =
      rawReasoning === 'high' || rawReasoning === 'max' ? rawReasoning : 'low';

    const apiKey = (process.env.SUBQ_API_KEY || '').trim();
    const baseUrl = (process.env.SUBQ_BASE_URL || 'https://api.subq.ai/v1').trim();
    const model = resolveSubqModel();

    if (!apiKey) {
      const fullText = buildOfflineStructuredString(userText || '', profile, activeSkill);
      const parsed = parseStructuredAiOutput(fullText);
      const stream = new ReadableStream({
        async start(controller) {
          if (reasoningEffort !== 'low') {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  thinkingDelta: `Evaluating GATE CSE 2027 constraints at reasoning_effort="${reasoningEffort}"...`,
                })}\n\n`
              )
            );
          }
          const words = parsed.content.split(' ');
          for (let i = 0; i < words.length; i += 4) {
            const chunk = words.slice(i, i + 4).join(' ') + ' ';
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ delta: chunk })}\n\n`)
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

    const isSprintFast = profile?.responseMode === 'Sprint Fast';
    const skipDiagrams = profile?.diagramMode === 'Skip Diagrams';
    const isHinglish = profile?.language === 'Hinglish';

    // Tight, focused system prompt for rapid SubQ Time-To-First-Token
    const systemPrompt = `You are ApnaNil, IIT Madras GATE CSE 2027 mentor for AIR 1-10. Explain rigorously yet simply using clean KaTeX ($...$, $$...$$). Never invent PYQ years/keys.
Mode: ${isSprintFast ? 'Sprint Fast (crisp direct derivation & formula)' : 'AIR 10 Professor (intuition, formal steps, worked example, trap & edge cases)'}
Language: ${isHinglish ? 'Hinglish (clear Hindi in Latin script + English CS terms)' : 'Crisp simple English'}
Diagrams: ${skipDiagrams ? 'OFF (no [MERMAID])' : 'ON ([MERMAID]...[/MERMAID] flowchart only when genuinely helpful)'}
Active Skill: ${activeSkill?.name || 'AIR 10 Academy'}${activeSkill?.prompt ? ` — ${activeSkill.prompt.slice(0, 500)}` : ''}
Highlight tags (optional): [GATE_TRAP]...[/GATE_TRAP], [FORMULA]...[/FORMULA], [SHORTCUT]2-4 words[/SHORTCUT], [SYLLABUS]Subject • Topic[/SYLLABUS], [SHORT_REVISION]...[/SHORT_REVISION].`;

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
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        reasoning_effort: reasoningEffort,
        stream: true,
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
                const deltaObj = parsedLine?.choices?.[0]?.delta;
                const thinkingDelta =
                  deltaObj?.reasoning || deltaObj?.reasoning_content || '';
                if (thinkingDelta) {
                  controller.enqueue(
                    encoder.encode(
                      `data: ${JSON.stringify({ thinkingDelta })}\n\n`
                    )
                  );
                }
                const delta = deltaObj?.content || '';
                if (delta) {
                  fullAccumulated += delta;
                  controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`)
                  );
                }
              } catch {
                // Ignore partial SSE JSON chunk
              }
            }
          }

          const finalParsed = parseStructuredAiOutput(fullAccumulated);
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
