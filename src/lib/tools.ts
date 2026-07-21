export interface SearchResult {
  title: string
  url: string
  snippet: string
}

// ── Web search via Tavily ─────────────────────────────────────────────────────
export async function searchWeb(query: string): Promise<SearchResult[]> {
  const apiKey = process.env.TAVILY_API_KEY
  if (!apiKey) throw new Error('TAVILY_API_KEY is not set in environment')

  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: 'basic',
      max_results: 5,
      include_answer: false,
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Tavily API error ${res.status}: ${text}`)
  }

  const data = await res.json()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data.results ?? []).slice(0, 5).map((r: any) => ({
    title:   r.title   ?? '',
    url:     r.url     ?? '',
    snippet: r.content ?? '',
  }))
}

// ── Tool schema for Anthropic ────────────────────────────────────────────────
export const ANTHROPIC_TOOLS = [
  {
    name: 'search',
    description:
      'Search the web for current and real-time information. ' +
      'Use this for ANY question about: recent events, breaking news, current prices, ' +
      'sports scores, weather, stock values, latest software releases, political updates, ' +
      'or any fact that could have changed after your training cutoff. ' +
      'When in doubt about whether information is current, search first. ' +
      'Prefer fewer, broader searches over many narrow ones. Combine related sub-questions into a single query when possible.',
    input_schema: {
      type: 'object' as const,
      properties: {
        query: {
          type: 'string',
          description: 'The precise search query. Be specific for better results.',
        },
      },
      required: ['query'],
    },
  },
] as const

// ── Tool schema for Gemini ───────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toGeminiTool(tool: any) {
  const params = JSON.parse(JSON.stringify(tool.input_schema))
  
  // Convert standard lowercase JSON schema types to Gemini's uppercase Types
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function mapTypes(obj: any) {
    if (!obj || typeof obj !== 'object') return
    if (obj.type && typeof obj.type === 'string') {
      obj.type = obj.type.toUpperCase()
    }
    for (const key in obj) {
      if (typeof obj[key] === 'object') {
        mapTypes(obj[key])
      }
    }
  }
  mapTypes(params)

  return {
    name: tool.name,
    description: tool.description,
    parameters: params,
  }
}

export const GEMINI_TOOLS = ANTHROPIC_TOOLS.map(toGeminiTool)


// ── Tool schema for OpenAI / OpenAI-compatible (Kimi) ───────────────────────
export const OPENAI_TOOLS = [
  {
    type: 'function' as const,
    function: {
      name: 'search',
      description:
        'Search the web for current and real-time information. ' +
        'Use this for ANY question about: recent events, breaking news, current prices, ' +
        'sports scores, weather, stock values, latest software releases, political updates, ' +
        'or any fact that could have changed after your training cutoff. ' +
        'When in doubt about whether information is current, search first. ' +
        'Prefer fewer, broader searches over many narrow ones. Combine related sub-questions into a single query when possible.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The precise search query. Be specific for better results.',
          },
        },
        required: ['query'],
      },
    },
  },
]

// ── Tool dispatcher ──────────────────────────────────────────────────────────
export async function executeTool(name: string, input: Record<string, string>): Promise<string> {
  if (name === 'search') {
    const results = await searchWeb(input.query)
    if (results.length === 0) return 'No results found.'
    return results
      .map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet}`)
      .join('\n\n')
  }
  return JSON.stringify({ error: `Unknown tool: ${name}` })
}
