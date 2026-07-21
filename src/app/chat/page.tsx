'use client'

import { useState, useRef, useEffect } from 'react'
import {
  Send, Download, BarChart2, ChevronDown, Settings,
  Zap, Bot, User, AlertCircle, Loader2, LogOut,
  FileText, Cpu, Sparkles,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'

type Provider = 'anthropic' | 'openai' | 'kimi' | 'gemini'

const PROVIDERS: { id: Provider; label: string; icon: string; models: string[] }[] = [
  { id: 'anthropic', label: 'Anthropic', icon: '⬡', models: ['claude-sonnet-4-5', 'claude-opus-4-5'] },
  { id: 'openai',    label: 'OpenAI',    icon: '○', models: ['gpt-4o', 'gpt-4o-mini'] },
  { id: 'kimi',      label: 'Kimi',      icon: '◐', models: ['moonshot-v1-32k', 'moonshot-v1-8k', 'moonshot-v1-128k'] },
  { id: 'gemini',    label: 'Gemini',    icon: '✦', models: ['gemini-3.5-flash'] },
]

interface Message { role: string; content: string }

// ── Tiny Components ──────────────────────────────────────────────────────────
function Badge({ children, color = 'default' }: { children: React.ReactNode; color?: 'default' | 'emerald' | 'accent' }) {
  const colors = {
    default: { bg: 'var(--bg-overlay)', border: 'var(--border)', text: 'var(--text-secondary)' },
    emerald: { bg: 'var(--emerald-subtle)', border: 'rgba(16,185,129,0.25)', text: 'var(--emerald)' },
    accent:  { bg: 'var(--accent-subtle)', border: 'rgba(110,86,207,0.25)', text: 'var(--accent-bright)' },
  }
  const c = colors[color]
  return (
    <span style={{ background: c.bg, border: `1px solid ${c.border}`, color: c.text, borderRadius: '99px', padding: '2px 8px', fontSize: '11px', fontWeight: 500 }}>
      {children}
    </span>
  )
}

function Spinner({ size = 16 }: { size?: number }) {
  return <div style={{ width: size, height: size, borderRadius: '50%', border: '2px solid var(--bg-overlay)', borderTopColor: 'var(--accent)', animation: 'spin 0.7s linear infinite', flexShrink: 0 }} />
}

function TypingDots() {
  return (
    <div style={{ display: 'flex', gap: '4px', alignItems: 'center', padding: '4px 0' }}>
      {[0, 1, 2].map(i => (
        <div key={i} style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--text-muted)', animation: `bounce-dot 1.2s ease-in-out ${i * 0.2}s infinite` }} />
      ))}
    </div>
  )
}

function SelectDropdown({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div style={{ position: 'relative' }}>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        style={{
          appearance: 'none', WebkitAppearance: 'none',
          background: 'var(--bg-elevated)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)', padding: '8px 32px 8px 12px',
          color: 'var(--text-primary)', fontSize: '13px', cursor: 'pointer',
          outline: 'none', width: '100%', fontFamily: 'var(--font-sans)',
          transition: 'border-color 0.15s',
        }}
        onFocus={e => (e.currentTarget.style.borderColor = 'rgba(110,86,207,0.5)')}
        onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <ChevronDown size={12} style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
    </div>
  )
}

function InputField({ label, type = 'text', value, onChange, placeholder }: { label: string; type?: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <label style={{ display: 'block', fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)', letterSpacing: '0.07em', textTransform: 'uppercase', marginBottom: '6px' }}>
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%', padding: '8px 12px', borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border)', background: 'var(--bg-elevated)',
          color: 'var(--text-primary)', fontSize: '13px', outline: 'none',
          fontFamily: type === 'password' ? 'var(--font-mono)' : 'var(--font-sans)',
          transition: 'border-color 0.15s',
        }}
        onFocus={e => (e.currentTarget.style.borderColor = 'rgba(110,86,207,0.5)')}
        onBlur={e => (e.currentTarget.style.borderColor = 'var(--border)')}
      />
    </div>
  )
}

// ── Main Chat Page ────────────────────────────────────────────────────────────
export default function ChatPage() {
  const router = useRouter()
  const [messages, setMessages]         = useState<Message[]>([])
  const [input, setInput]               = useState('')
  const [isLoading, setIsLoading]       = useState(false)
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false)
  const [error, setError]               = useState<string | null>(null)
  const [chatId, setChatId]             = useState<string | undefined>()
  const [creditBalance, setCreditBalance] = useState<number | null>(null)

  const [provider, setProvider]         = useState<Provider>('anthropic')
  const [model, setModel]               = useState(PROVIDERS[0].models[0])
  const [apiKey, setApiKey]             = useState('')
  const [baseURL, setBaseURL]           = useState('')
  const [settingsOpen, setSettingsOpen] = useState(true)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef    = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, isLoading])

  useEffect(() => {
    fetch('/api/credits/status')
      .then(r => r.json())
      .then(({ creditBalance }) => setCreditBalance(creditBalance))
      .catch(() => setCreditBalance(null))
  }, [])

  const providerConfig = PROVIDERS.find(p => p.id === provider)!

  function handleProviderChange(newProvider: Provider) {
    setProvider(newProvider)
    setModel(PROVIDERS.find(p => p.id === newProvider)!.models[0])
  }

  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault()
    if (!input.trim() || isLoading) return
    if (!apiKey.trim()) { setError('Please enter your API key in settings.'); return }

    const userMessage = input.trim()
    setInput('')
    setError(null)
    setMessages(prev => [...prev, { role: 'user', content: userMessage }])
    setIsLoading(true)

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId, userMessage, provider, model, apiKey: apiKey.trim(), ...(baseURL.trim() ? { baseURL: baseURL.trim() } : {}) }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to send message')
      if (data.chatId && !chatId) setChatId(data.chatId)
      setMessages(prev => [...prev, { role: 'assistant', content: data.answer }])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsLoading(false)
    }
  }

  async function handleGeneratePDF() {
    if (!chatId || !apiKey.trim()) { setError('A chat session is required to generate a PDF.'); return }
    setIsGeneratingPDF(true)
    setError(null)
    try {
      const res = await fetch(`/api/chat/${chatId}/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey: apiKey.trim(), ...(baseURL.trim() ? { baseURL: baseURL.trim() } : {}) }),
      })
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'PDF generation failed') }
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = 'micromanus-report.pdf'; a.click()
      window.URL.revokeObjectURL(url)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsGeneratingPDF(false)
    }
  }

  async function handleSignOut() {
    await createClient().auth.signOut()
    router.replace('/login')
  }

  const canExportPDF = Boolean(chatId && messages.some(m => m.role === 'assistant'))

  const pdfButtonStyle = (fullWidth = false): React.CSSProperties => ({
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
    width: fullWidth ? '100%' : 'auto',
    padding: fullWidth ? '10px 14px' : '7px 14px',
    borderRadius: 'var(--radius-md)',
    border: '1px solid rgba(110,86,207,0.35)',
    background: 'var(--accent-subtle)',
    color: 'var(--accent-bright)',
    fontSize: '13px', fontWeight: 500,
    cursor: isGeneratingPDF ? 'not-allowed' : 'pointer',
    opacity: isGeneratingPDF ? 0.6 : 1,
    transition: 'all 0.15s', fontFamily: 'var(--font-sans)',
  })

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: 'var(--bg-base)', fontFamily: 'var(--font-sans)' }}>

      {/* ── Sidebar ──────────────────────────────────────────────────────────── */}
      <aside style={{
        width: '280px', flexShrink: 0,
        background: 'var(--bg-surface)', borderRight: '1px solid var(--border)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        {/* Logo */}
        <div style={{ padding: '20px 20px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '32px', height: '32px', borderRadius: '8px',
            background: 'linear-gradient(135deg, var(--accent) 0%, #a78bfa 100%)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#fff', flexShrink: 0,
          }}>
            <Sparkles size={16} />
          </div>
          <div>
            <p style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1 }}>MicroManus</p>
            <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Research Agent</p>
          </div>
        </div>

        {/* Nav Links */}
        <div style={{ padding: '12px 12px 0' }}>
          <NavItem icon={<Bot size={14} />} label="Chat" active />
          <NavItem icon={<BarChart2 size={14} />} label="Usage & Stats" onClick={() => router.push('/stats')} />
        </div>

        {/* Settings Panel */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
          <button
            onClick={() => setSettingsOpen(v => !v)}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-md)',
              background: 'none', border: 'none', color: 'var(--text-secondary)',
              fontSize: '11px', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.07em',
              cursor: 'pointer', transition: 'color 0.15s', fontFamily: 'var(--font-sans)',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Settings size={12} /> Configuration
            </span>
            <ChevronDown size={12} style={{ transform: settingsOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
          </button>

          {settingsOpen && (
            <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '8px 4px' }}>
              {/* Provider pills */}
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)', letterSpacing: '0.07em', textTransform: 'uppercase', marginBottom: '8px' }}>
                  Provider
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  {PROVIDERS.map(p => (
                    <button
                      key={p.id}
                      onClick={() => handleProviderChange(p.id)}
                      style={{
                        padding: '7px 10px', borderRadius: 'var(--radius-md)',
                        border: `1px solid ${provider === p.id ? 'rgba(110,86,207,0.5)' : 'var(--border)'}`,
                        background: provider === p.id ? 'var(--accent-subtle)' : 'var(--bg-elevated)',
                        color: provider === p.id ? 'var(--accent-bright)' : 'var(--text-secondary)',
                        fontSize: '12px', fontWeight: 500, cursor: 'pointer',
                        transition: 'all 0.15s', fontFamily: 'var(--font-sans)',
                        display: 'flex', alignItems: 'center', gap: '5px',
                      }}
                    >
                      <span style={{ fontSize: '14px', lineHeight: 1 }}>{p.icon}</span> {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <SelectDropdown
                value={model}
                onChange={setModel}
                options={providerConfig.models.map(m => ({ value: m, label: m }))}
              />

              <InputField label="API Key" type="password" value={apiKey} onChange={setApiKey} placeholder="sk-…" />

              {provider === 'kimi' && (
                <InputField label="Base URL" value={baseURL} onChange={setBaseURL} placeholder="https://api.moonshot.cn/v1" />
              )}

              {chatId && (
                <div style={{ paddingTop: '4px', borderTop: '1px solid var(--border)' }}>
                  <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '6px', fontFamily: 'var(--font-mono)' }}>
                    Session: {chatId.slice(0, 12)}…
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '12px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {/* Credits Display */}
          <div style={{
            padding: '10px 12px', borderRadius: 'var(--radius-md)',
            background: 'var(--bg-elevated)', border: '1px solid var(--border)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Zap size={14} color="var(--accent-bright)" />
              <div>
                <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>Credits</p>
                <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {creditBalance !== null ? creditBalance.toFixed(1) : 'Loading…'}
                </p>
              </div>
            </div>
            <button
              onClick={() => router.push('/paywall')}
              style={{
                padding: '6px 10px', borderRadius: 'var(--radius-sm)',
                border: '1px solid rgba(110,86,207,0.3)',
                background: 'var(--accent-subtle)',
                color: 'var(--accent-bright)', fontSize: '11px', fontWeight: 500,
                cursor: 'pointer', transition: 'all 0.15s', fontFamily: 'var(--font-sans)',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = 'rgba(110,86,207,0.18)'; e.currentTarget.style.borderColor = 'rgba(110,86,207,0.5)' }}
              onMouseLeave={e => { e.currentTarget.style.background = 'var(--accent-subtle)'; e.currentTarget.style.borderColor = 'rgba(110,86,207,0.3)' }}
            >
              Top up
            </button>
          </div>

          {canExportPDF && (
            <button
              onClick={handleGeneratePDF}
              disabled={isGeneratingPDF}
              style={pdfButtonStyle(true)}
              onMouseEnter={e => { if (!isGeneratingPDF) { e.currentTarget.style.background = 'rgba(110,86,207,0.18)'; e.currentTarget.style.borderColor = 'rgba(110,86,207,0.55)' } }}
              onMouseLeave={e => { e.currentTarget.style.background = 'var(--accent-subtle)'; e.currentTarget.style.borderColor = 'rgba(110,86,207,0.35)' }}
            >
              {isGeneratingPDF ? <Spinner size={14} /> : <FileText size={14} />}
              {isGeneratingPDF ? 'Generating PDF…' : 'Generate PDF Report'}
            </button>
          )}
          <button
            onClick={handleSignOut}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-md)',
              background: 'none', border: 'none', color: 'var(--text-muted)',
              fontSize: '13px', cursor: 'pointer', transition: 'all 0.15s',
              fontFamily: 'var(--font-sans)',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-elevated)'; e.currentTarget.style.color = 'var(--text-secondary)' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = 'var(--text-muted)' }}
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>

      {/* ── Main Chat Area ────────────────────────────────────────────────────── */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Header */}
        <header style={{
          padding: '16px 28px', borderBottom: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: 'var(--bg-surface)', flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Cpu size={15} color="var(--text-muted)" />
            <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)' }}>
              {providerConfig.label} / <span style={{ color: 'var(--accent-bright)', fontFamily: 'var(--font-mono)', fontSize: '12px' }}>{model}</span>
            </span>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {chatId && <Badge color="accent">Session active</Badge>}
            {canExportPDF && (
              <button
                onClick={handleGeneratePDF}
                disabled={isGeneratingPDF}
                style={pdfButtonStyle()}
                onMouseEnter={e => { if (!isGeneratingPDF) { e.currentTarget.style.background = 'rgba(110,86,207,0.18)'; e.currentTarget.style.borderColor = 'rgba(110,86,207,0.55)' } }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--accent-subtle)'; e.currentTarget.style.borderColor = 'rgba(110,86,207,0.35)' }}
              >
                {isGeneratingPDF ? <Spinner size={12} /> : <Download size={13} />}
                {isGeneratingPDF ? 'Generating…' : 'Generate PDF'}
              </button>
            )}
          </div>
        </header>

        {/* Messages */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: '0' }}>
          {messages.length === 0 && !isLoading ? (
            <EmptyState provider={providerConfig.label} />
          ) : (
            messages.map((msg, i) => (
              <MessageBubble
                key={i}
                message={msg}
                index={i}
                isLastAssistant={
                  msg.role === 'assistant' &&
                  messages.slice(i + 1).every(m => m.role !== 'assistant')
                }
                onGeneratePDF={canExportPDF ? handleGeneratePDF : undefined}
                isGeneratingPDF={isGeneratingPDF}
              />
            ))
          )}

          {isLoading && (
            <div className="animate-fade-in" style={{ display: 'flex', gap: '12px', paddingBottom: '16px' }}>
              <AgentAvatar />
              <div style={{
                background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                borderRadius: '0 var(--radius-lg) var(--radius-lg) var(--radius-lg)',
                padding: '14px 18px',
              }}>
                <TypingDots />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Error Banner */}
        {error && (
          <div style={{
            margin: '0 28px 12px',
            display: 'flex', alignItems: 'flex-start', gap: '10px',
            padding: '12px 14px', borderRadius: 'var(--radius-md)',
            background: 'var(--red-subtle)', border: '1px solid rgba(248,81,73,0.25)',
            color: 'var(--red)', fontSize: '13px',
          }}>
            <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
            <span>{error}</span>
            <button onClick={() => setError(null)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '16px', lineHeight: 1 }}>×</button>
          </div>
        )}

        {/* Input Bar */}
        <div style={{ padding: '16px 28px 20px', background: 'var(--bg-surface)', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
          <form onSubmit={handleSubmit}>
            <div style={{
              display: 'flex', gap: '12px', alignItems: 'flex-end',
              background: 'var(--bg-elevated)', border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)', padding: '12px 14px',
              transition: 'border-color 0.15s',
            }}
              onFocusCapture={e => (e.currentTarget.style.borderColor = 'rgba(110,86,207,0.4)')}
              onBlurCapture={e => (e.currentTarget.style.borderColor = 'var(--border)')}
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={e => {
                  setInput(e.target.value)
                  e.target.style.height = 'auto'
                  e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px'
                }}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit() } }}
                disabled={isLoading}
                placeholder="Ask me to research anything… (Enter to send, Shift+Enter for newline)"
                rows={1}
                style={{
                  flex: 1, background: 'none', border: 'none', outline: 'none',
                  color: 'var(--text-primary)', fontSize: '14px', lineHeight: 1.6,
                  resize: 'none', fontFamily: 'var(--font-sans)',
                  minHeight: '24px', maxHeight: '160px', overflow: 'auto',
                  opacity: isLoading ? 0.5 : 1,
                }}
              />
              <button
                type="submit"
                disabled={isLoading || !input.trim()}
                style={{
                  flexShrink: 0,
                  width: '36px', height: '36px', borderRadius: '10px',
                  border: 'none', cursor: isLoading || !input.trim() ? 'not-allowed' : 'pointer',
                  background: isLoading || !input.trim() ? 'var(--bg-overlay)' : 'linear-gradient(135deg, var(--accent) 0%, #8b74f8 100%)',
                  color: isLoading || !input.trim() ? 'var(--text-muted)' : '#fff',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 0.15s',
                  boxShadow: isLoading || !input.trim() ? 'none' : '0 2px 8px rgba(110,86,207,0.4)',
                }}
              >
                {isLoading ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Send size={16} />}
              </button>
            </div>
            <p style={{ marginTop: '8px', fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center' }}>
              MicroManus may make tool calls to complete research. Average response: 15–60s.
            </p>
          </form>
        </div>
      </main>
    </div>
  )
}

// ── Sub-Components ────────────────────────────────────────────────────────────
function NavItem({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: '10px',
        width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-md)',
        background: active ? 'var(--accent-subtle)' : 'none',
        border: `1px solid ${active ? 'rgba(110,86,207,0.25)' : 'transparent'}`,
        color: active ? 'var(--accent-bright)' : 'var(--text-secondary)',
        fontSize: '13px', fontWeight: active ? 500 : 400,
        cursor: 'pointer', transition: 'all 0.15s', marginBottom: '2px',
        textAlign: 'left', fontFamily: 'var(--font-sans)',
      }}
      onMouseEnter={e => { if (!active) { e.currentTarget.style.background = 'var(--bg-elevated)'; e.currentTarget.style.color = 'var(--text-primary)' } }}
      onMouseLeave={e => { if (!active) { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = 'var(--text-secondary)' } }}
    >
      {icon} {label}
    </button>
  )
}

function AgentAvatar() {
  return (
    <div style={{
      width: '32px', height: '32px', borderRadius: '50%', flexShrink: 0,
      background: 'linear-gradient(135deg, var(--accent) 0%, #a78bfa 100%)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff',
    }}>
      <Zap size={14} />
    </div>
  )
}

function MessageBubble({
  message,
  index,
  isLastAssistant,
  onGeneratePDF,
  isGeneratingPDF,
}: {
  message: Message
  index: number
  isLastAssistant?: boolean
  onGeneratePDF?: () => void
  isGeneratingPDF?: boolean
}) {
  const isUser = message.role === 'user'
  return (
    <div className="animate-fade-in-up" style={{
      display: 'flex', gap: '12px', paddingBottom: '20px',
      justifyContent: isUser ? 'flex-end' : 'flex-start',
      animationDelay: `${Math.min(index * 0.04, 0.2)}s`,
    }}>
      {!isUser && <AgentAvatar />}
      <div style={{ maxWidth: '75%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{
          background: isUser
            ? 'linear-gradient(135deg, var(--accent) 0%, #7c6ac8 100%)'
            : 'var(--bg-elevated)',
          border: isUser ? 'none' : '1px solid var(--border)',
          borderRadius: isUser
            ? 'var(--radius-lg) var(--radius-lg) var(--radius-sm) var(--radius-lg)'
            : '0 var(--radius-lg) var(--radius-lg) var(--radius-lg)',
          padding: '12px 16px',
          boxShadow: isUser ? '0 2px 12px rgba(110,86,207,0.3)' : 'none',
        }}>
          <p style={{
            fontSize: '14px', lineHeight: 1.7,
            color: isUser ? '#fff' : 'var(--text-primary)',
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          }}>
            {message.content}
          </p>
        </div>
        {isLastAssistant && onGeneratePDF && (
          <button
            onClick={onGeneratePDF}
            disabled={isGeneratingPDF}
            style={{
              alignSelf: 'flex-start',
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '6px 12px', borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(110,86,207,0.3)',
              background: 'var(--accent-subtle)',
              color: 'var(--accent-bright)', fontSize: '12px', fontWeight: 500,
              cursor: isGeneratingPDF ? 'not-allowed' : 'pointer',
              opacity: isGeneratingPDF ? 0.6 : 1,
              transition: 'all 0.15s', fontFamily: 'var(--font-sans)',
            }}
          >
            {isGeneratingPDF ? <Spinner size={11} /> : <FileText size={12} />}
            {isGeneratingPDF ? 'Generating PDF…' : 'Generate PDF'}
          </button>
        )}
      </div>
      {isUser && (
        <div style={{
          width: '32px', height: '32px', borderRadius: '50%', flexShrink: 0,
          background: 'var(--bg-overlay)', border: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)',
        }}>
          <User size={14} />
        </div>
      )}
    </div>
  )
}

function EmptyState({ provider }: { provider: string }) {
  const suggestions = [
    'Research the latest AI developments in 2025',
    'Compare cloud providers for a startup',
    'Analyze market trends for electric vehicles',
    'Summarize recent breakthroughs in genomics',
  ]
  return (
    <div className="animate-fade-in" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', textAlign: 'center' }}>
      <div style={{
        width: '64px', height: '64px', borderRadius: '18px',
        background: 'linear-gradient(135deg, var(--accent) 0%, #a78bfa 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#fff', marginBottom: '20px',
        boxShadow: '0 0 32px rgba(110,86,207,0.3)',
      }}>
        <FileText size={26} />
      </div>
      <p style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px', letterSpacing: '-0.4px' }}>
        Start a research session
      </p>
      <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '32px', maxWidth: '380px', lineHeight: 1.6 }}>
        Ask {provider} anything. It will search the web, analyze data, and compile a structured answer.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', width: '100%', maxWidth: '500px' }}>
        {suggestions.map(s => (
          <div key={s} style={{
            padding: '12px 14px', borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)', background: 'var(--bg-surface)',
            fontSize: '12px', color: 'var(--text-secondary)', cursor: 'default',
            textAlign: 'left', lineHeight: 1.5,
          }}>
            &ldquo;{s}&rdquo;
          </div>
        ))}
      </div>
    </div>
  )
}
