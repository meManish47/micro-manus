'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  TrendingDown, MessageSquare, BarChart2, ChevronDown, ChevronUp,
  Loader2, AlertCircle, ArrowLeft, Zap, DollarSign, Hash, Clock,
} from 'lucide-react'

// ── Types ────────────────────────────────────────────────────────────────────
interface ChatSummary { chatId: string; title: string; createdAt: string; totalCost: number; turnCount: number }
interface TurnDetail  { turnNumber: number; model: string; inputTokens: number; outputTokens: number; cacheCreationTokens: number; cacheReadTokens: number; costUsd: number; createdAt: string }
interface StatsData   { creditBalance: number; chats: ChatSummary[] }
interface CostData    { totalCostUsd: number; turns: TurnDetail[] }

// ── Helpers ──────────────────────────────────────────────────────────────────
function fmtUsd(n: number) {
  if (n === 0) return '$0.00'
  if (n < 0.0001) return `$${n.toFixed(8)}`
  if (n < 0.01)   return `$${n.toFixed(6)}`
  if (n < 1)      return `$${n.toFixed(4)}`
  return `$${n.toFixed(2)}`
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function fmtTokens(n: number) {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

// ── Skeleton ──────────────────────────────────────────────────────────────────
function Skeleton({ w = '100%', h = '16px', radius = '6px' }: { w?: string; h?: string; radius?: string }) {
  return <div className="skeleton" style={{ width: w, height: h, borderRadius: radius }} />
}

function StatCardSkeleton() {
  return (
    <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <Skeleton w="60%" h="12px" />
      <Skeleton w="40%" h="28px" />
    </div>
  )
}

function RowSkeleton() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '16px 20px', borderBottom: '1px solid var(--border-subtle)' }}>
      <Skeleton w="40%" h="14px" />
      <Skeleton w="15%" h="12px" />
      <Skeleton w="10%" h="12px" />
      <Skeleton w="12%" h="12px" />
    </div>
  )
}

// ── Stat Card ─────────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, icon, color }: { label: string; value: string; sub?: string; icon: React.ReactNode; color: string }) {
  return (
    <div style={{
      background: 'var(--bg-surface)', border: '1px solid var(--border)',
      borderRadius: 'var(--radius-lg)', padding: '20px',
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '12px' }}>
        <p style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</p>
        <div style={{ color, opacity: 0.7 }}>{icon}</div>
      </div>
      <p style={{ fontSize: '26px', fontWeight: 700, color, letterSpacing: '-0.5px', fontFamily: 'var(--font-mono)', lineHeight: 1 }}>{value}</p>
      {sub && <p style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>{sub}</p>}
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function StatsPage() {
  const router = useRouter()
  const [stats, setStats]               = useState<StatsData | null>(null)
  const [loading, setLoading]           = useState(true)
  const [error, setError]               = useState<string | null>(null)
  const [expandedChat, setExpandedChat] = useState<string | null>(null)
  const [costData, setCostData]         = useState<Record<string, CostData>>({})
  const [loadingCost, setLoadingCost]   = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/stats')
      .then(r => r.ok ? r.json() : r.json().then((d: { error?: string }) => Promise.reject(d.error ?? 'Failed')))
      .then((d: StatsData) => setStats(d))
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setLoading(false))
  }, [])

  async function toggleChat(chatId: string) {
    if (expandedChat === chatId) { setExpandedChat(null); return }
    setExpandedChat(chatId)
    if (costData[chatId]) return
    setLoadingCost(chatId)
    try {
      const res = await fetch(`/api/chat/${chatId}/cost`)
      const data = await res.json() as CostData
      setCostData(prev => ({ ...prev, [chatId]: data }))
    } catch { /* ignore */ } finally { setLoadingCost(null) }
  }

  const totalSpent = stats?.chats.reduce((s, c) => s + c.totalCost, 0) ?? 0
  const totalTurns = stats?.chats.reduce((s, c) => s + c.turnCount, 0) ?? 0

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', fontFamily: 'var(--font-sans)' }}>
      {/* ── Top Nav ──────────────────────────────────────────────────────────── */}
      <header style={{
        background: 'var(--bg-surface)', borderBottom: '1px solid var(--border)',
        padding: '14px 32px', display: 'flex', alignItems: 'center', gap: '16px',
      }}>
        <button
          onClick={() => router.push('/chat')}
          style={{
            display: 'flex', alignItems: 'center', gap: '8px',
            background: 'none', border: 'none', color: 'var(--text-secondary)',
            fontSize: '13px', cursor: 'pointer', transition: 'color 0.15s',
            fontFamily: 'var(--font-sans)',
          }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
        >
          <ArrowLeft size={14} /> Back to Chat
        </button>
        <div style={{ width: '1px', height: '16px', background: 'var(--border)' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <BarChart2 size={15} color="var(--accent-bright)" />
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>Usage & Stats</span>
        </div>
      </header>

      <div style={{ maxWidth: '900px', margin: '0 auto', padding: '32px 24px' }}>

        {/* ── Summary Cards ──────────────────────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px', marginBottom: '32px' }}>
          {loading ? (
            [0,1,2].map(i => <StatCardSkeleton key={i} />)
          ) : (
            <>
              <StatCard label="Credit Balance" value={fmtUsd(stats?.creditBalance ?? 0)} sub="Available to spend" icon={<Zap size={16} />} color="var(--emerald)" />
              <StatCard label="Total Spent" value={fmtUsd(totalSpent)} sub={`Across ${stats?.chats.length ?? 0} chats`} icon={<DollarSign size={16} />} color="var(--accent-bright)" />
              <StatCard label="Total Turns" value={String(totalTurns)} sub="Model API calls made" icon={<Hash size={16} />} color="var(--amber)" />
            </>
          )}
        </div>

        {/* ── Chat History ───────────────────────────────────────────────────── */}
        <div>
          <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <MessageSquare size={15} color="var(--text-muted)" />
            <h2 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>Chat History</h2>
            {!loading && stats && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: '99px', padding: '1px 8px' }}>
                {stats.chats.length}
              </span>
            )}
          </div>

          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
            {loading ? (
              [0,1,2,3].map(i => <RowSkeleton key={i} />)
            ) : error ? (
              <div style={{ padding: '32px', display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--red)', justifyContent: 'center' }}>
                <AlertCircle size={16} /> {error}
              </div>
            ) : stats!.chats.length === 0 ? (
              <div style={{ padding: '60px 32px', textAlign: 'center' }}>
                <MessageSquare size={32} color="var(--text-muted)" style={{ margin: '0 auto 12px' }} />
                <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '4px' }}>No chats yet</p>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Start a conversation to see your usage here.</p>
              </div>
            ) : (
              <>
                {/* Table header */}
                <div style={{
                  display: 'grid', gridTemplateColumns: '1fr 110px 70px 110px 32px',
                  gap: '12px', padding: '12px 20px',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                }}>
                  {['Chat', 'Date', 'Turns', 'Cost', ''].map(h => (
                    <span key={h} style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{h}</span>
                  ))}
                </div>

                {stats!.chats.map(chat => (
                  <div key={chat.chatId}>
                    {/* Row */}
                    <div
                      onClick={() => toggleChat(chat.chatId)}
                      style={{
                        display: 'grid', gridTemplateColumns: '1fr 110px 70px 110px 32px',
                        gap: '12px', padding: '14px 20px', cursor: 'pointer',
                        borderBottom: expandedChat === chat.chatId ? 'none' : '1px solid var(--border-subtle)',
                        background: expandedChat === chat.chatId ? 'var(--bg-elevated)' : 'transparent',
                        transition: 'background 0.15s', alignItems: 'center',
                      }}
                      onMouseEnter={e => { if (expandedChat !== chat.chatId) (e.currentTarget as HTMLDivElement).style.background = 'var(--bg-elevated)' }}
                      onMouseLeave={e => { if (expandedChat !== chat.chatId) (e.currentTarget as HTMLDivElement).style.background = 'transparent' }}
                    >
                      <p style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {chat.title}
                      </p>
                      <p style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Clock size={10} /> {fmtDate(chat.createdAt)}
                      </p>
                      <p style={{ fontSize: '12px', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                        {chat.turnCount}
                      </p>
                      <p style={{ fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--emerald)', fontWeight: 600 }}>
                        {fmtUsd(chat.totalCost)}
                      </p>
                      <div style={{ color: 'var(--text-muted)', display: 'flex', justifyContent: 'center' }}>
                        {expandedChat === chat.chatId ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </div>
                    </div>

                    {/* Expanded Turn Breakdown */}
                    {expandedChat === chat.chatId && (
                      <div className="animate-fade-in" style={{
                        borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)',
                        background: 'var(--bg-elevated)', padding: '16px 20px',
                      }}>
                        {loadingCost === chat.chatId ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)', padding: '8px 0' }}>
                            <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Loading turn details…
                          </div>
                        ) : costData[chat.chatId] ? (
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                              <TrendingDown size={13} color="var(--text-muted)" />
                              <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 500 }}>
                                {costData[chat.chatId].turns.length} turns · total{' '}
                              </span>
                              <span style={{ fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--emerald)', fontWeight: 600 }}>
                                {fmtUsd(costData[chat.chatId].totalCostUsd)}
                              </span>
                            </div>
                            <div style={{ overflowX: 'auto' }}>
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                                <thead>
                                  <tr>
                                    {['#', 'Model', 'Input', 'Output', 'Cache W', 'Cache R', 'Cost'].map(h => (
                                      <th key={h} style={{ textAlign: 'left', padding: '4px 10px 8px', color: 'var(--text-muted)', fontWeight: 500, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.07em', borderBottom: '1px solid var(--border)' }}>
                                        {h}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {costData[chat.chatId].turns.map(turn => (
                                    <tr key={turn.turnNumber} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                                      <td style={{ padding: '8px 10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{turn.turnNumber}</td>
                                      <td style={{ padding: '8px 10px', color: 'var(--accent-bright)', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>{turn.model}</td>
                                      <td style={{ padding: '8px 10px', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>{fmtTokens(turn.inputTokens)}</td>
                                      <td style={{ padding: '8px 10px', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>{fmtTokens(turn.outputTokens)}</td>
                                      <td style={{ padding: '8px 10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{fmtTokens(turn.cacheCreationTokens)}</td>
                                      <td style={{ padding: '8px 10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{fmtTokens(turn.cacheReadTokens)}</td>
                                      <td style={{ padding: '8px 10px', color: 'var(--emerald)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{fmtUsd(turn.costUsd)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ) : (
                          <p style={{ color: 'var(--text-muted)', fontSize: '12px' }}>No turn data available.</p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
