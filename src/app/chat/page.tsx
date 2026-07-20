'use client'

import { useState } from 'react'

type Provider = 'anthropic' | 'openai' | 'kimi' | 'gemini'

const PROVIDER_MODELS: Record<Provider, string[]> = {
  anthropic: ['claude-sonnet-4-5', 'claude-opus-4-5'],
  openai: ['gpt-4o', 'gpt-4o-mini'],
  kimi: ['moonshot-v1-32k', 'moonshot-v1-8k', 'moonshot-v1-128k'],
  gemini: ['gemini-3.5-flash'],
}

export default function ChatPage() {
  // Chat state
  const [messages, setMessages] = useState<{ role: string; content: string }[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [chatId, setChatId] = useState<string | undefined>(undefined)

  // Settings state
  const [provider, setProvider] = useState<Provider>('anthropic')
  const [model, setModel] = useState<string>(PROVIDER_MODELS.anthropic[0])
  const [apiKey, setApiKey] = useState('')
  const [baseURL, setBaseURL] = useState('')

  const handleProviderChange = (newProvider: Provider) => {
    setProvider(newProvider)
    setModel(PROVIDER_MODELS[newProvider][0])
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim() || isLoading) return
    if (!apiKey.trim()) {
      setError('Please enter your API key before sending a message.')
      return
    }

    const userMessage = input.trim()
    setInput('')
    setError(null)
    setMessages(prev => [...prev, { role: 'user', content: userMessage }])
    setIsLoading(true)

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId,
          userMessage,
          provider,
          model,
          apiKey: apiKey.trim(),
          ...(baseURL.trim() ? { baseURL: baseURL.trim() } : {}),
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        // Show clean error message mapped from the backend
        throw new Error(data.error || 'Failed to send message')
      }

      if (data.chatId && !chatId) {
        setChatId(data.chatId)
      }

      setMessages(prev => [...prev, { role: 'assistant', content: data.answer }])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="min-h-screen flex flex-col md:flex-row bg-gray-950 text-gray-100">
      {/* Settings Sidebar */}
      <aside className="w-full md:w-80 bg-gray-900 border-r border-gray-800 p-6 flex flex-col gap-6">
        <div>
          <h2 className="text-xl font-bold text-white mb-6">Settings</h2>
          
          <div className="flex flex-col gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Provider</label>
              <select
                value={provider}
                onChange={e => handleProviderChange(e.target.value as Provider)}
                className="w-full bg-gray-800 border border-gray-700 rounded-md px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="anthropic">Anthropic</option>
                <option value="openai">OpenAI</option>
                <option value="kimi">Kimi (Moonshot)</option>
                <option value="gemini">Gemini (testing)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Model</label>
              <select
                value={model}
                onChange={e => setModel(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-md px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {PROVIDER_MODELS[provider].map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">API Key</label>
              <input
                type="password"
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder="sk-..."
                className="w-full bg-gray-800 border border-gray-700 rounded-md px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {provider === 'kimi' && (
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Base URL (Optional)</label>
                <input
                  type="url"
                  value={baseURL}
                  onChange={e => setBaseURL(e.target.value)}
                  placeholder="https://api.moonshot.cn/v1"
                  className="w-full bg-gray-800 border border-gray-700 rounded-md px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Chat Area */}
      <section className="flex-1 flex flex-col h-screen max-h-screen">
        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-500">
              <p className="text-lg">Start a conversation with {provider}</p>
              <p className="text-sm mt-2">Enter your API key in the sidebar to begin.</p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[80%] rounded-2xl px-5 py-3 ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-800 text-gray-200 border border-gray-700'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                </div>
              </div>
            ))
          )}
          {isLoading && (
            <div className="flex justify-start">
              <div className="bg-gray-800 text-gray-400 border border-gray-700 rounded-2xl px-5 py-3 flex items-center gap-2">
                <div className="w-2 h-2 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-2 h-2 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-2 h-2 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          )}
        </div>

        {/* Input Area */}
        <div className="p-6 bg-gray-900 border-t border-gray-800">
          {error && (
            <div className="mb-4 p-3 bg-red-900/30 border border-red-800 rounded-lg text-red-400 text-sm">
              {error}
            </div>
          )}
          <form onSubmit={handleSubmit} className="flex gap-4">
            <input
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              disabled={isLoading}
              placeholder="Ask anything..."
              className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Send
            </button>
          </form>
        </div>
      </section>
    </main>
  )
}
