'use client'

import { useEffect, useState, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { CreditCard, Ticket, LogOut, CheckCircle, Clock, XCircle, Zap, RefreshCw } from 'lucide-react'

type State =
  | { phase: 'loading' }
  | { phase: 'has_credits'; balance: number }
  | { phase: 'no_credits' }
  | { phase: 'processing' }
  | { phase: 'timeout' }
  | { phase: 'canceled' }
  | { phase: 'coupon_error'; message: string }
  | { phase: 'coupon_success'; balance: number }

function PaywallContent() {
  const router       = useRouter()
  const searchParams = useSearchParams()
  const sessionId    = searchParams.get('session_id')
  const canceled     = searchParams.get('canceled')

  const [state, setState]   = useState<State>({ phase: 'loading' })
  const [coupon, setCoupon] = useState('')
  const [applying, setApplying] = useState(false)
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (canceled) { setState({ phase: 'canceled' }); return }
    fetch('/api/credits/status')
      .then(r => r.json())
      .then(({ creditBalance }) => {
        if (sessionId) {
          creditBalance > 0 ? router.replace('/chat') : setState({ phase: 'processing' })
        } else {
          setState(creditBalance > 0 ? { phase: 'has_credits', balance: creditBalance } : { phase: 'no_credits' })
        }
      })
  }, [sessionId, canceled, router])

  useEffect(() => {
    if (state.phase !== 'processing') return
    let elapsed = 0
    pollingRef.current = setInterval(async () => {
      elapsed += 2
      if (elapsed >= 20) { clearInterval(pollingRef.current!); setState({ phase: 'timeout' }); return }
      const { creditBalance } = await fetch('/api/credits/status').then(r => r.json())
      if (creditBalance > 0) { clearInterval(pollingRef.current!); router.replace('/chat') }
    }, 2000)
    return () => clearInterval(pollingRef.current!)
  }, [state.phase, router])

  async function handleBuyCredits() {
    const { url, error } = await fetch('/api/stripe/checkout', { method: 'POST' }).then(r => r.json())
    if (error) { alert(error); return }
    window.location.href = url
  }

  async function handleApplyCoupon() {
    setApplying(true)
    const res = await fetch('/api/credits/coupon', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: coupon }),
    })
    const data = await res.json()
    setApplying(false)
    
    if (res.ok) {
      setState({ phase: 'coupon_success', balance: data.creditBalance })
      setTimeout(() => router.replace('/chat'), 1000)
    } else {
      setState({ phase: 'coupon_error', message: data.error ?? 'Invalid coupon' })
    }
  }

  async function handleSignOut() {
    await createClient().auth.signOut()
    router.replace('/login')
  }

  // ── Loading ──
  if (state.phase === 'loading') {
    return (
      <Screen>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <Spinner />
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>Loading your account…</p>
        </div>
      </Screen>
    )
  }

  // ── Processing Stripe ──
  if (state.phase === 'processing') {
    return (
      <Screen>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <div style={{
            width: '56px', height: '56px', borderRadius: '50%',
            background: 'var(--accent-subtle)', display: 'flex',
            alignItems: 'center', justifyContent: 'center',
          }}>
            <Spinner />
          </div>
          <div style={{ textAlign: 'center' }}>
            <p style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '6px' }}>
              Processing payment
            </p>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              Confirming your credits — this takes a few seconds.
            </p>
          </div>
        </div>
      </Screen>
    )
  }

  // ── Timeout ──
  if (state.phase === 'timeout') {
    return (
      <Screen>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <Clock size={40} color="var(--amber)" />
          <div>
            <p style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '6px' }}>
              Still processing…
            </p>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              Your payment is being confirmed. Try refreshing in a moment.
            </p>
          </div>
          <PrimaryButton onClick={() => window.location.reload()} icon={<RefreshCw size={14} />}>
            Refresh page
          </PrimaryButton>
        </div>
      </Screen>
    )
  }

  // ── Coupon success ──
  if (state.phase === 'coupon_success') {
    return (
      <Screen>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <div style={{
            width: '56px', height: '56px', borderRadius: '50%',
            background: 'var(--emerald-subtle)', display: 'flex',
            alignItems: 'center', justifyContent: 'center',
          }}>
            <CheckCircle size={26} color="var(--emerald)" />
          </div>
          <div>
            <p style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
              Coupon applied!
            </p>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              background: 'var(--emerald-subtle)', border: '1px solid rgba(16,185,129,0.25)',
              borderRadius: '99px', padding: '4px 12px', marginTop: '8px',
            }}>
              <Zap size={12} color="var(--emerald)" />
              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--emerald)' }}>
                {state.balance} credits available
              </span>
            </div>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
            Redirecting to chat…
          </p>
        </div>
      </Screen>
    )
  }

  // ── Has credits ──
  if (state.phase === 'has_credits') {
    return (
      <Screen>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px' }}>
          <div style={{
            width: '56px', height: '56px', borderRadius: '50%',
            background: 'var(--emerald-subtle)', display: 'flex',
            alignItems: 'center', justifyContent: 'center',
          }}>
            <CheckCircle size={26} color="var(--emerald)" />
          </div>
          <div>
            <p style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
              You&apos;re all set
            </p>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              background: 'var(--emerald-subtle)', border: '1px solid rgba(16,185,129,0.25)',
              borderRadius: '99px', padding: '4px 12px', marginTop: '8px',
            }}>
              <Zap size={12} color="var(--emerald)" />
              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--emerald)' }}>
                {state.balance} credits available
              </span>
            </div>
          </div>
          <PrimaryButton onClick={() => router.push('/chat')}>
            Open Research Agent →
          </PrimaryButton>
        </div>
      </Screen>
    )
  }

  // ── No credits / canceled / coupon error ──
  return (
    <Screen>
      {state.phase === 'canceled' && (
        <Banner icon={<XCircle size={14} />} color="var(--amber)" bg="var(--amber-subtle)" border="rgba(210,153,34,0.25)">
          Payment was canceled — no charge was made.
        </Banner>
      )}
      {state.phase === 'coupon_error' && (
        <Banner icon={<XCircle size={14} />} color="var(--red)" bg="var(--red-subtle)" border="rgba(248,81,73,0.25)">
          {(state as { message: string }).message}
        </Banner>
      )}

      <div style={{ textAlign: 'center', marginBottom: '8px' }}>
        <div style={{
          width: '48px', height: '48px', borderRadius: '50%',
          background: 'var(--accent-subtle)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px',
        }}>
          <Zap size={22} color="var(--accent-bright)" />
        </div>
        <p style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.3px', marginBottom: '6px' }}>
          Unlock MicroManus
        </p>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
          Credits power your AI research sessions
        </p>
      </div>

      {/* Coupon */}
      <div style={{ width: '100%', marginBottom: '12px' }}>
        <label style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)', letterSpacing: '0.08em', textTransform: 'uppercase', display: 'block', marginBottom: '6px' }}>
          Redeem coupon
        </label>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="text"
            placeholder="EARLY-ACCESS-2025"
            value={coupon}
            onChange={e => setCoupon(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && coupon.trim() && handleApplyCoupon()}
            style={{
              flex: 1, padding: '10px 12px', borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)', background: 'var(--bg-elevated)',
              color: 'var(--text-primary)', fontSize: '13px',
              outline: 'none', fontFamily: 'var(--font-mono)',
              transition: 'border-color 0.15s',
            }}
            onFocus={e => (e.currentTarget.style.borderColor = 'rgba(110,86,207,0.5)')}
            onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
          />
          <button
            onClick={handleApplyCoupon}
            disabled={applying || !coupon.trim()}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              padding: '10px 14px', borderRadius: 'var(--radius-md)',
              border: 'none', background: 'var(--accent)',
              color: '#fff', fontSize: '13px', fontWeight: 500,
              cursor: applying || !coupon.trim() ? 'not-allowed' : 'pointer',
              opacity: applying || !coupon.trim() ? 0.5 : 1,
              transition: 'all 0.15s', fontFamily: 'var(--font-sans)',
            }}
          >
            <Ticket size={13} />
            {applying ? 'Applying…' : 'Apply'}
          </button>
        </div>
      </div>

      {/* Divider */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', marginBottom: '12px' }}>
        <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>or purchase</span>
        <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
      </div>

      {/* Buy */}
      <PrimaryButton onClick={handleBuyCredits} icon={<CreditCard size={14} />}>
        Pay $5 · Get 5 Credits
      </PrimaryButton>

      <p style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', marginTop: '12px' }}>
        Powered by Stripe · Secure payment
      </p>

      <button
        onClick={handleSignOut}
        style={{
          display: 'flex', alignItems: 'center', gap: '6px',
          marginTop: '16px', background: 'none', border: 'none',
          color: 'var(--text-muted)', fontSize: '12px',
          cursor: 'pointer', transition: 'color 0.15s', fontFamily: 'var(--font-sans)',
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
      >
        <LogOut size={12} /> Sign out
      </button>
    </Screen>
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', padding: '24px',
      background: 'var(--bg-base)', position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ position: 'absolute', top: '-20%', left: '50%', transform: 'translateX(-50%)', width: '500px', height: '300px', background: 'radial-gradient(ellipse, rgba(110,86,207,0.12) 0%, transparent 70%)', pointerEvents: 'none' }} />
      <div className="animate-fade-in-up" style={{
        width: '100%', maxWidth: '400px',
        background: 'var(--bg-surface)', border: '1px solid var(--border)',
        borderRadius: 'var(--radius-xl)', padding: '32px',
        boxShadow: 'var(--shadow-lg)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0',
        position: 'relative', zIndex: 1,
      }}>
        {children}
      </div>
    </main>
  )
}

function Spinner() {
  return (
    <div style={{
      width: '22px', height: '22px', borderRadius: '50%',
      border: '2px solid var(--bg-overlay)', borderTopColor: 'var(--accent)',
      animation: 'spin 0.7s linear infinite',
    }} />
  )
}

function PrimaryButton({ children, onClick, icon, disabled }: { children: React.ReactNode; onClick?: () => void; icon?: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        gap: '8px', padding: '12px 20px',
        borderRadius: 'var(--radius-md)', border: 'none',
        background: 'linear-gradient(135deg, var(--accent) 0%, #8b74f8 100%)',
        color: '#fff', fontSize: '14px', fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
        transition: 'opacity 0.15s, transform 0.1s',
        boxShadow: '0 2px 16px rgba(110,86,207,0.35)',
        fontFamily: 'var(--font-sans)',
      }}
      onMouseEnter={e => !disabled && ((e.currentTarget.style.opacity = '0.92'))}
      onMouseLeave={e => !disabled && ((e.currentTarget.style.opacity = '1'))}
      onMouseDown={e => !disabled && ((e.currentTarget.style.transform = 'scale(0.98)'))}
      onMouseUp={e => !disabled && ((e.currentTarget.style.transform = 'scale(1)'))}
    >
      {icon}{children}
    </button>
  )
}

function Banner({ children, icon, color, bg, border }: { children: React.ReactNode; icon?: React.ReactNode; color: string; bg: string; border: string }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '8px',
      padding: '10px 14px', borderRadius: 'var(--radius-md)',
      background: bg, border: `1px solid ${border}`,
      color, fontSize: '13px', width: '100%', marginBottom: '16px',
    }}>
      {icon} {children}
    </div>
  )
}

export default function PaywallPage() {
  return (
    <Suspense fallback={
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-base)' }}>
        <div style={{ width: '22px', height: '22px', borderRadius: '50%', border: '2px solid var(--bg-overlay)', borderTopColor: 'var(--accent)', animation: 'spin 0.7s linear infinite' }} />
      </main>
    }>
      <PaywallContent />
    </Suspense>
  )
}
