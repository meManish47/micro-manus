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
  const trimmedCode = code?.trim()
  const credits = VALID_COUPONS[trimmedCode?.toUpperCase()]

  if (!credits) {
    return NextResponse.json({ error: 'Invalid coupon code' }, { status: 400 })
  }

  // Check if user has already redeemed a coupon
  const existingUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { couponRedeemed: true, creditBalance: true },
  })

  if (!existingUser) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 })
  }

  if (existingUser.couponRedeemed) {
    return NextResponse.json({ error: 'Coupon already used' }, { status: 400 })
  }

  // Redeem coupon: increment credits and mark as redeemed
  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { 
      creditBalance: { increment: credits },
      couponRedeemed: true,
    },
    select: { creditBalance: true },
  })

  return NextResponse.json({ success: true, creditBalance: updatedUser.creditBalance })
}
