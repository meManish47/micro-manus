'use client'

import { useEffect, useState, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

type State =
  | { phase: 'loading' }
  | { phase: 'has_credits'; balance: number }
  | { phase: 'no_credits' }
  | { phase: 'processing' }
  | { phase: 'timeout' }
  | { phase: 'canceled' }
  | { phase: 'coupon_error'; message: string }

export default function PaywallPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const sessionId = searchParams.get('session_id')
  const canceled = searchParams.get('canceled')

  const [state, setState] = useState<State>({ phase: 'loading' })
  const [coupon, setCoupon] = useState('')
  const [applying, setApplying] = useState(false)
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Fetch current balance on mount
  useEffect(() => {
    if (canceled) {
      setState({ phase: 'canceled' })
      return
    }

    fetch('/api/credits/status')
      .then(r => r.json())
      .then(({ creditBalance }) => {
        if (sessionId) {
          // Came back from Stripe — start polling
          if (creditBalance > 0) {
            router.replace('/chat')
          } else {
            setState({ phase: 'processing' })
          }
        } else {
          setState(creditBalance > 0
            ? { phase: 'has_credits', balance: creditBalance }
            : { phase: 'no_credits' })
        }
      })
  }, [sessionId, canceled, router])

  // Poll /api/credits/status every 2s after Stripe redirect
  useEffect(() => {
    if (state.phase !== 'processing') return

    let elapsed = 0
    pollingRef.current = setInterval(async () => {
      elapsed += 2
      if (elapsed >= 20) {
        clearInterval(pollingRef.current!)
        setState({ phase: 'timeout' })
        return
      }

      const res = await fetch('/api/credits/status')
      const { creditBalance } = await res.json()
      if (creditBalance > 0) {
        clearInterval(pollingRef.current!)
        router.replace('/chat')
      }
    }, 2000)

    return () => clearInterval(pollingRef.current!)
  }, [state.phase, router])

  async function handleBuyCredits() {
    const res = await fetch('/api/stripe/checkout', { method: 'POST' })
    const { url, error } = await res.json()
    if (error) { alert(error); return }
    window.location.href = url
  }

  async function handleApplyCoupon() {
    setApplying(true)
    const res = await fetch('/api/credits/coupon', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: coupon }),
    })
    const data = await res.json()
    setApplying(false)
    if (res.ok) {
      router.replace('/chat')
    } else {
      setState({ phase: 'coupon_error', message: data.error ?? 'Invalid coupon' })
    }
  }

  async function handleSignOut() {
    const supabase = createClient()
    await supabase.auth.signOut()
    router.replace('/login')
  }

  // ── Render ───────────────────────────────────────────────────────
  if (state.phase === 'loading') {
    return <Screen><p className="text-gray-400">Loading…</p></Screen>
  }

  if (state.phase === 'processing') {
    return (
      <Screen>
        <div className="flex flex-col items-center gap-4">
          <Spinner />
          <p className="text-lg font-medium text-white">Processing payment…</p>
          <p className="text-sm text-gray-400">Confirming your credits, please wait.</p>
        </div>
      </Screen>
    )
  }

  if (state.phase === 'timeout') {
    return (
      <Screen>
        <p className="text-yellow-400 text-lg font-medium">Still processing…</p>
        <p className="text-gray-400 text-sm mt-2">
          Your payment is being confirmed. Refresh in a moment or check back shortly.
        </p>
        <button onClick={() => window.location.reload()} className={btn}>
          Refresh
        </button>
      </Screen>
    )
  }

  if (state.phase === 'has_credits') {
    return (
      <Screen>
        <p className="text-2xl font-bold text-white">
          You have <span className="text-emerald-400">{state.balance}</span> credits
        </p>
        <button onClick={() => router.push('/chat')} className={btn}>
          Go to Chat →
        </button>
      </Screen>
    )
  }

  // no_credits | canceled | coupon_error
  return (
    <Screen>
      {state.phase === 'canceled' && (
        <p className="text-yellow-400 text-sm mb-4">Payment was canceled.</p>
      )}
      {state.phase === 'coupon_error' && (
        <p className="text-red-400 text-sm mb-4">{state.message}</p>
      )}

      <p className="text-2xl font-bold text-white mb-1">You need credits to continue</p>
      <p className="text-gray-400 text-sm mb-8">Choose how you'd like to get started.</p>

      {/* Coupon */}
      <div className="w-full flex gap-2 mb-4">
        <input
          type="text"
          placeholder="Enter coupon code"
          value={coupon}
          onChange={e => setCoupon(e.target.value)}
          className="flex-1 rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          onClick={handleApplyCoupon}
          disabled={applying || !coupon.trim()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
        >
          {applying ? 'Applying…' : 'Apply'}
        </button>
      </div>

      <div className="w-full flex items-center gap-3 mb-4">
        <div className="flex-1 h-px bg-gray-700" />
        <span className="text-xs text-gray-500">or</span>
        <div className="flex-1 h-px bg-gray-700" />
      </div>

      {/* Pay */}
      <button onClick={handleBuyCredits} className={btn}>
        Pay $5 for 5 Credits
      </button>

      <button
        onClick={handleSignOut}
        className="mt-6 text-xs text-gray-600 hover:text-gray-400 transition-colors"
      >
        Sign out
      </button>
    </Screen>
  )
}

// ── Helpers ─────────────────────────────────────────────────────────
const btn =
  'w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors'

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-950">
      <div className="w-full max-w-sm rounded-2xl border border-gray-800 bg-gray-900 p-8 shadow-xl flex flex-col items-center text-center gap-4">
        {children}
      </div>
    </main>
  )
}

function Spinner() {
  return (
    <div className="h-10 w-10 animate-spin rounded-full border-4 border-gray-700 border-t-indigo-500" />
  )
}
