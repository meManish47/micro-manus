import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { prisma } from '@/lib/prisma'

// Disable body parsing — we need raw bytes for signature verification
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const signature = request.headers.get('stripe-signature')
  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 })
  }

  // Read raw body as text — App Router does NOT pre-parse this
  const rawBody = await request.text()

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    console.error('[webhook] Signature verification failed:', message)
    return NextResponse.json({ error: `Webhook Error: ${message}` }, { status: 400 })
  }

  if (event.type === 'checkout.session.completed') {
    try {
      const session = event.data.object as Stripe.Checkout.Session

      // Idempotency check — skip if already processed
      const existing = await prisma.payment.findUnique({
        where: { stripeSessionId: session.id },
      })

      if (existing?.status === 'completed') {
        return NextResponse.json({ received: true, skipped: 'already processed' })
      }

      const userId = session.metadata?.userId
      if (!userId) {
        // Expected for stripe trigger (fake session has no metadata) — not a real error
        console.warn('[webhook] No userId in session metadata:', session.id)
        return NextResponse.json({ received: true, skipped: 'no userId in metadata' })
      }

      const creditsToGrant = parseInt(session.metadata?.credits ?? '5', 10)

      // Grant credits and mark payment completed in a transaction
      await prisma.$transaction([
        prisma.user.update({
          where: { id: userId },
          data: { creditBalance: { increment: creditsToGrant } },
        }),
        prisma.payment.upsert({
          where: { stripeSessionId: session.id },
          update: { status: 'completed', creditsGranted: creditsToGrant },
          create: {
            stripeSessionId: session.id,
            userId,
            status: 'completed',
            creditsGranted: creditsToGrant,
          },
        }),
      ])

      console.log(`[webhook] ✓ Granted ${creditsToGrant} credits to user ${userId}`)
    } catch (err) {
      console.error('[webhook] Failed to process checkout.session.completed:', err)
      return NextResponse.json({ error: 'Internal processing error' }, { status: 500 })
    }
  }

  return NextResponse.json({ received: true })
}
