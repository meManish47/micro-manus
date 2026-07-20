export const PRICING: Record<string, { input: number; output: number; cacheWrite?: number; cacheRead?: number }> = {
  "claude-sonnet-4-5": { input: 3.00, output: 15.00, cacheWrite: 3.75, cacheRead: 0.30 },
  "claude-opus-4-5": { input: 15.00, output: 75.00, cacheWrite: 18.75, cacheRead: 1.50 },
  "gpt-4o": { input: 2.50, output: 10.00 },
  "gpt-4o-mini": { input: 0.15, output: 0.60 },
  "moonshot-v1-8k": { input: 1.00, output: 2.00 },
  "moonshot-v1-32k": { input: 2.00, output: 5.00 },
  "moonshot-v1-128k": { input: 4.00, output: 10.00 },
  "gemini-3.5-flash": { input: 1.5, output: 9.00 },
}

export function calculateCost(model: string, inputTokens: number, outputTokens: number, cacheCreationTokens = 0, cacheReadTokens = 0): number {
  let pricing = PRICING[model]
  if (!pricing) {
    console.warn(`[pricing] Model ${model} not found in PRICING table, falling back to safe default.`)
    pricing = { input: 2.00, output: 10.00 }
  }
  
  const cacheWriteRate = pricing.cacheWrite ?? pricing.input
  const cacheReadRate = pricing.cacheRead ?? pricing.input
  
  const cost = (inputTokens / 1e6 * pricing.input) +
               (outputTokens / 1e6 * pricing.output) +
               (cacheCreationTokens / 1e6 * cacheWriteRate) +
               (cacheReadTokens / 1e6 * cacheReadRate)
               
  return Number(cost.toFixed(6))
}
