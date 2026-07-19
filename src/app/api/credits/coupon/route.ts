import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

const VALID_COUPONS: Record<string, number> = {
  SID_DRDROID: 5,
}

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { code } = await request.json() as { code: string }
  const credits = VALID_COUPONS[code?.trim().toUpperCase()]

  if (!credits) {
    return NextResponse.json({ error: 'Invalid or expired coupon' }, { status: 400 })
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { creditBalance: { increment: credits } },
  })

  return NextResponse.json({ success: true, creditsGranted: credits })
}
