import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ chatId: string }> }
) {
  // ── Auth ────────────────────────────────────────────────────────────────────
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { chatId } = await params

  // ── Fetch Chat ──────────────────────────────────────────────────────────────
  const chat = await prisma.chat.findUnique({
    where: { id: chatId },
    select: { userId: true },
  })

  if (!chat || chat.userId !== user.id) {
    return NextResponse.json({ error: 'Chat not found' }, { status: 404 })
  }

  // ── Fetch Turns ─────────────────────────────────────────────────────────────
  const turns = await prisma.chatTurn.findMany({
    where: { chatId },
    orderBy: { turnNumber: 'asc' },
    select: {
      model: true,
      inputTokens: true,
      outputTokens: true,
      cacheCreationTokens: true,
      cacheReadTokens: true,
      costUsd: true,
      turnNumber: true,
      createdAt: true,
    }
  })

  const totalCost = turns.reduce((sum, turn) => sum + turn.costUsd, 0)

  return NextResponse.json({
    totalCostUsd: Number(totalCost.toFixed(6)),
    turns,
  })
}
