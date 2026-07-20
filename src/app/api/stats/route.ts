import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Fetch all chats for this user
  const chats = await prisma.chat.findMany({
    where:   { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select:  { id: true, title: true, createdAt: true },
  })

  // Aggregate ChatTurn cost + count per chat in one query
  const aggregates = await prisma.chatTurn.groupBy({
    by:     ['chatId'],
    where:  { chatId: { in: chats.map(c => c.id) } },
    _sum:   { costUsd: true },
    _count: { id: true },
  })

  const aggregateMap = new Map(
    aggregates.map(a => [a.chatId, { totalCost: a._sum.costUsd ?? 0, turnCount: a._count.id }])
  )

  const user_ = await prisma.user.findUnique({
    where:  { id: user.id },
    select: { creditBalance: true },
  })

  return NextResponse.json({
    creditBalance: user_?.creditBalance ?? 0,
    chats: chats.map(c => ({
      chatId:    c.id,
      title:     c.title ?? '(untitled)',
      createdAt: c.createdAt,
      totalCost: aggregateMap.get(c.id)?.totalCost  ?? 0,
      turnCount: aggregateMap.get(c.id)?.turnCount  ?? 0,
    })),
  })
}
