import { NextRequest, NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { prisma } from '@/lib/prisma'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const origin = request.headers.get('origin') ?? 'http://localhost:3000'

  // Create the Stripe Checkout Session first (no Payment row yet — session.id unknown)
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    line_items: [
      {
        price_data: {
          currency: 'usd',
          unit_amount: 500, // $5.00
          product_data: { name: 'MicroManus - 5 Credits' },
        },
        quantity: 1,
      },
    ],
    metadata: { userId: user.id, credits: '5' },
    // {CHECKOUT_SESSION_ID} is a Stripe-injected template literal, not JS
    success_url: `${origin}/paywall?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url:  `${origin}/paywall?canceled=true`,
  })

  // Create a pending Payment row now that we have session.id
  await prisma.payment.create({
    data: {
      stripeSessionId: session.id,
      userId:          user.id,
      status:          'pending',
      creditsGranted:  5,
    },
  })

  return NextResponse.json({ url: session.url })
}

