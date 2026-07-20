import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { runAgentLoop, Provider } from '@/lib/agent'

export const dynamic = 'force-dynamic'
// Long-running agent loops need more than the default timeout
export const maxDuration = 120

export async function POST(request: NextRequest) {
  // ── Auth ────────────────────────────────────────────────────────────────────
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // ── Parse body ──────────────────────────────────────────────────────────────
  const {
    chatId: incomingChatId,
    userMessage,
    provider,
    model,
    apiKey,
    baseURL,
  } = await request.json() as {
    chatId?:     string
    userMessage: string
    provider:    Provider
    model:       string
    apiKey:      string
    baseURL?:    string
  }

  if (!userMessage?.trim()) {
    return NextResponse.json({ error: 'userMessage is required' }, { status: 400 })
  }
  if (!provider || !model || !apiKey) {
    return NextResponse.json({ error: 'provider, model, and apiKey are required' }, { status: 400 })
  }

  // ── Credit check ─────────────────────────────────────────────────────────────
  const dbUser = await prisma.user.findUnique({
    where:  { id: user.id },
    select: { creditBalance: true },
  })
  if (!dbUser || dbUser.creditBalance <= 0) {
    return NextResponse.json(
      { error: 'Insufficient credits. Please top up at /paywall.' },
      { status: 402 }
    )
  }

  // ── Load or create Chat ──────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let messages: any[]
  let chatId: string

  if (incomingChatId) {
    const chat = await prisma.chat.findUnique({ where: { id: incomingChatId } })
    if (!chat || chat.userId !== user.id) {
      return NextResponse.json({ error: 'Chat not found' }, { status: 404 })
    }
    messages = (chat.messages as unknown as any[]) ?? []
    chatId   = chat.id
  } else {
    const chat = await prisma.chat.create({
      data: {
        userId:   user.id,
        title:    userMessage.slice(0, 80),
        messages: [],
      },
    })
    messages = []
    chatId   = chat.id
  }

  // Append new user message
  messages = [...messages, { role: 'user', content: userMessage }]

  // ── Run agent loop ────────────────────────────────────────────────────────────
  let result
  try {
    result = await runAgentLoop({ messages, provider, model, apiKey, baseURL, chatId, userId: user.id })
  } catch (err: any) {
    console.error('[chat/route] Agent loop error:', err)
    // Map common API errors to a clean user-facing message
    if (err.status === 401 || err.status === 403) {
      return NextResponse.json({ error: 'Invalid API key or provider error' }, { status: 400 })
    }
    const message = err instanceof Error ? err.message : 'Unknown error'
    
    if (message === 'Model provider temporarily unavailable, please try again in a moment') {
      return NextResponse.json({ error: message }, { status: 503 })
    }
    
    return NextResponse.json({ error: `Agent error: ${message}` }, { status: 500 })
  }

  // ── Persist final messages ────────────────────────────────────────────────────
  await prisma.chat.update({
    where: { id: chatId },
    data:  { messages: result.messages },
  })

  // ── Deduct one credit per completed turn ──────────────────────────────────────
  // (1 credit = 1 full user→agent exchange, regardless of how many tool calls)
  if (!result.outOfCredits) {
    await prisma.user.update({
      where: { id: user.id },
      data:  { creditBalance: { decrement: 1 } },
    })
  }

  return NextResponse.json({
    chatId,
    answer:       result.answer,
    outOfCredits: result.outOfCredits ?? false,
  })
}
