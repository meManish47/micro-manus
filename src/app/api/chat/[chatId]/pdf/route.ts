import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { marked } from 'marked'
import puppeteer from 'puppeteer'
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { GoogleGenAI } from '@google/genai'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ chatId: string }> }
) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { chatId } = await params
    const { apiKey, provider, baseURL } = await request.json()

    if (!apiKey) {
      return NextResponse.json({ error: 'API key required to generate PDF' }, { status: 400 })
    }

    // ── Verify ownership ──────────────────────────────────────────────────────
    const chat = await prisma.chat.findUnique({ where: { id: chatId } })
    if (!chat || chat.userId !== user.id) {
      return NextResponse.json({ error: 'Chat not found' }, { status: 404 })
    }

    // ── Extract final assistant answer ────────────────────────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const messages = chat.messages as any[]
    let finalAnswer = ''
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i]
      const isAssistant = msg.role === 'assistant' || msg.role === 'model'
      const hasToolCall  = Boolean(msg.tool_calls) || Boolean(msg.parts?.some((p: { functionCall?: unknown }) => p.functionCall))
      if (isAssistant && !hasToolCall) {
        // content may be a string (Anthropic/OpenAI) or parts array (Gemini)
        finalAnswer = typeof msg.content === 'string'
          ? msg.content
          : (msg.parts as { text?: string }[] | undefined)?.map(p => p.text ?? '').join('') ?? ''
        break
      }
    }

    if (!finalAnswer) {
      return NextResponse.json({ error: 'No final answer found to generate PDF' }, { status: 400 })
    }

    // ── Reformat via LLM ──────────────────────────────────────────────────────
    let formattedMarkdown = ''
    const systemPrompt =
      "Convert the following research answer into well-structured Markdown with clear headings (##), " +
      "bullet points, and bold key terms where appropriate. Do not add new information, only restructure what's given."

    if (provider === 'anthropic') {
      const client = new Anthropic({ apiKey })
      const response = await client.messages.create({
        model: 'claude-sonnet-4-5',
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: 'user', content: finalAnswer }],
      })
      const block = response.content[0]
      formattedMarkdown = block.type === 'text' ? block.text : finalAnswer

    } else if (provider === 'openai' || provider === 'kimi') {
      const client = new OpenAI({
        apiKey,
        baseURL: provider === 'kimi' ? (baseURL ?? 'https://api.moonshot.cn/v1') : undefined,
      })
      const response = await client.chat.completions.create({
        model: provider === 'kimi' ? 'moonshot-v1-8k' : 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: finalAnswer },
        ],
      })
      formattedMarkdown = response.choices[0].message.content ?? finalAnswer

    } else if (provider === 'gemini') {
      const ai = new GoogleGenAI({ apiKey })
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash',
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${finalAnswer}` }] }],
      })
      formattedMarkdown = response.text ?? finalAnswer

    } else {
      // Unknown provider — use the raw answer as-is
      formattedMarkdown = finalAnswer
    }

    // ── MD → HTML ─────────────────────────────────────────────────────────────
    const htmlBody = await Promise.resolve(marked.parse(formattedMarkdown))

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>MicroManus Research Report</title>
  <style>
    body {
      font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
      line-height: 1.7;
      color: #2d3748;
      max-width: 800px;
      margin: 0 auto;
      padding: 48px 40px;
    }
    h1, h2, h3, h4 {
      color: #1a202c;
      margin-top: 1.8em;
      margin-bottom: 0.5em;
      font-weight: 700;
      line-height: 1.3;
    }
    h1 { font-size: 2em; border-bottom: 3px solid #6c63ff; padding-bottom: 10px; color: #4a3f8f; }
    h2 { font-size: 1.5em; color: #6c63ff; }
    h3 { font-size: 1.2em; color: #553c9a; }
    p { margin-bottom: 1em; }
    ul, ol { margin-bottom: 1em; padding-left: 28px; }
    li { margin-bottom: 0.4em; }
    strong { color: #1a202c; font-weight: 700; }
    em { color: #4a5568; }
    code {
      background: #f0ecff;
      padding: 2px 6px;
      border-radius: 4px;
      font-family: 'Courier New', Courier, monospace;
      font-size: 0.88em;
      color: #553c9a;
    }
    pre {
      background: #f7f6ff;
      border: 1px solid #ddd6fe;
      padding: 16px;
      border-radius: 8px;
      overflow-x: auto;
    }
    pre code { color: #2d3748; background: none; padding: 0; }
    blockquote {
      border-left: 4px solid #6c63ff;
      margin: 1em 0;
      padding: 8px 16px;
      color: #4a5568;
      background: #f7f6ff;
      border-radius: 0 4px 4px 0;
    }
    .report-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 40px;
      padding-bottom: 20px;
      border-bottom: 1px solid #e2e8f0;
    }
    .report-title { font-size: 0.85em; color: #718096; }
    .report-date { font-size: 0.8em; color: #a0aec0; margin-top: 2px; }
  </style>
</head>
<body>
  <div class="report-header">
    <div>
      <div class="report-title">MicroManus Research Report</div>
      <div class="report-date">Generated ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
    </div>
  </div>
  ${htmlBody}
</body>
</html>`

    // ── Puppeteer → PDF ───────────────────────────────────────────────────────
    const browser = await puppeteer.launch({
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    })
    try {
      const page = await browser.newPage()
      await page.setContent(html, { waitUntil: 'domcontentloaded' })
      const pdfBuffer = await page.pdf({
        format: 'A4',
        margin: { top: '20px', right: '20px', bottom: '20px', left: '20px' },
        printBackground: true,
      })
      return new NextResponse(Buffer.from(pdfBuffer), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="micromanus-report.pdf"',
        },
      })
    } finally {
      await browser.close()
    }

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[pdf] Error generating PDF:', message)
    return NextResponse.json(
      { error: `PDF generation failed: ${message}` },
      { status: 500 }
    )
  }
}
