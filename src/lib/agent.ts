import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { GoogleGenAI } from '@google/genai'
import { prisma } from './prisma'
import { ANTHROPIC_TOOLS, OPENAI_TOOLS, GEMINI_TOOLS, executeTool } from './tools'
import { calculateCost } from './pricing'

// ── Types ────────────────────────────────────────────────────────────────────
export type Provider = 'anthropic' | 'openai' | 'kimi' | 'gemini'

export interface AgentLoopParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  messages: any[]
  provider: Provider
  model: string
  apiKey: string
  chatId: string
  userId: string
  baseURL?: string
}

export interface AgentResult {
  answer: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  messages: any[]
  outOfCredits?: boolean
}

const MAX_ITERATIONS = 6

// ── Timeout Helper ─────────────────────────────────────────────────────────────
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error(`${operation} timed out after ${timeoutMs}ms`)), timeoutMs)
  })
  return Promise.race([promise, timeoutPromise])
}

// ── Retry Helper ─────────────────────────────────────────────────────────────
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  const maxAttempts = 3
  for (let attempt = 0; attempt <= maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (err: any) {
      const status = err?.status || err?.response?.status || err?.code
      const isTransient = status === 429 || status === 503 || status === 500 || status === 502 || status === 504 || err?.name === 'TimeoutError' || err?.message?.toLowerCase().includes('timeout')
      
      if (isTransient) {
        if (attempt === maxAttempts) {
          throw new Error('Model provider temporarily unavailable, please try again in a moment')
        }
        const waitMs = Math.min(Math.pow(2, attempt) * 1000, 10000)
        console.log(`[agent] Transient error (status: ${status || 'timeout'}). Retrying in ${waitMs}ms (attempt ${attempt + 1}/${maxAttempts})...`)
        await new Promise(r => setTimeout(r, waitMs))
      } else {
        // Unhandled non-transient error
        throw err
      }
    }
  }
  throw new Error('Model provider temporarily unavailable, please try again in a moment')
}

// ── Credit guard ─────────────────────────────────────────────────────────────
async function hasCredits(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { creditBalance: true },
  })
  return (user?.creditBalance ?? 0) > 0
}

// ── Main entry point ─────────────────────────────────────────────────────────
export async function runAgentLoop(params: AgentLoopParams): Promise<AgentResult> {
  if (params.provider === 'anthropic') {
    return runAnthropicLoop(params)
  }
  if (params.provider === 'gemini') {
    return runGeminiLoop(params)
  }
  return runOpenAILoop(params)
}

// ── Anthropic loop ───────────────────────────────────────────────────────────
async function runAnthropicLoop(params: AgentLoopParams): Promise<AgentResult> {
  const client = new Anthropic({ apiKey: params.apiKey })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let messages: any[] = [...params.messages]
  let turnNumber = 0
  const startTime = Date.now()

  while (turnNumber < MAX_ITERATIONS) {
    // Check total elapsed time before starting new iteration
    if (Date.now() - startTime > 100000) {
      console.log('[agent] Total time limit (100s) reached, returning partial results.')
      return {
        answer: 'Response is taking too long. Showing partial results - please try a more specific query.',
        messages,
      }
    }
    // Credit check before every iteration except the first
    if (turnNumber > 0) {
      const ok = await hasCredits(params.userId)
      if (!ok) {
        console.log(`[agent] Out of credits at iteration ${turnNumber + 1}, stopping.`)
        return {
          answer: 'You have run out of credits. Please top up to continue.',
          messages,
          outOfCredits: true,
        }
      }
    }

    turnNumber++
    console.log(`\n[agent] ── Anthropic iteration ${turnNumber} ──────────────────`)
    console.log(`[agent] model: ${params.model}, messages: ${messages.length}`)

    const response = await withRetry(() => withTimeout(
      client.messages.create({
        model:      params.model,
        max_tokens: 4096,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        tools:      ANTHROPIC_TOOLS as unknown as any,
        messages,
      }),
      25000,
      'Anthropic API call'
    ))

    console.log(`[agent] stop_reason: ${response.stop_reason}`)
    console.log(`[agent] tokens — in: ${response.usage.input_tokens}, out: ${response.usage.output_tokens}`)

    // Persist ChatTurn
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const usage = response.usage as any
    const inputTokens = usage.input_tokens ?? 0
    const outputTokens = usage.output_tokens ?? 0
    const cacheCreationTokens = usage.cache_creation_input_tokens ?? 0
    const cacheReadTokens = usage.cache_read_input_tokens ?? 0
    const costUsd = calculateCost(params.model, inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens)

    await prisma.chatTurn.create({
      data: {
        chatId:              params.chatId,
        turnNumber,
        model:               params.model,
        inputTokens,
        outputTokens,
        cacheCreationTokens,
        cacheReadTokens,
        costUsd,
      },
    })

    // Deduct cost
    await prisma.user.update({
      where: { id: params.userId },
      data: { creditBalance: { decrement: costUsd } },
    })

    if (response.stop_reason !== 'tool_use') {
      // Final answer — extract text from content blocks
      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map(b => b.text)
        .join('')

      messages = [...messages, { role: 'assistant', content: response.content }]
      console.log(`[agent] Final answer (${text.length} chars)`)
      return { answer: text, messages }
    }

    // Append assistant message EXACTLY as returned
    messages = [...messages, { role: 'assistant', content: response.content }]

    // Execute all tool calls (may be parallel)
    const toolResults: Anthropic.ToolResultBlockParam[] = []

    for (const block of response.content) {
      if (block.type !== 'tool_use') continue

      const input = block.input as Record<string, string>
      console.log(`[agent] Tool call → ${block.name}(${JSON.stringify(input)})`)

      const result = await executeTool(block.name, input)
      console.log(`[agent] Tool result preview: ${result.slice(0, 120)}…`)

      toolResults.push({
        type:        'tool_result',
        tool_use_id: block.id,
        content:     result,
      })
    }

    // Append all tool results as a single user turn (Anthropic requires this)
    messages = [...messages, { role: 'user', content: toolResults }]
  }

  console.log('[agent] Max iterations reached.')
  return { answer: 'Maximum iterations reached without a final answer.', messages }
}

// ── OpenAI / Kimi (OpenAI-compatible) loop ───────────────────────────────────
async function runOpenAILoop(params: AgentLoopParams): Promise<AgentResult> {
  let baseURL: string | undefined = params.baseURL
  if (params.provider === 'kimi' && !baseURL) {
    baseURL = 'https://api.moonshot.cn/v1'
  }

  const client = new OpenAI({
    apiKey:  params.apiKey,
    baseURL,
  })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let messages: any[] = [...params.messages]
  let turnNumber = 0
  const startTime = Date.now()

  while (turnNumber < MAX_ITERATIONS) {
    // Check total elapsed time before starting new iteration
    if (Date.now() - startTime > 100000) {
      console.log('[agent] Total time limit (100s) reached, returning partial results.')
      return {
        answer: 'Response is taking too long. Showing partial results - please try a more specific query.',
        messages,
      }
    }
    if (turnNumber > 0) {
      const ok = await hasCredits(params.userId)
      if (!ok) {
        console.log(`[agent] Out of credits at iteration ${turnNumber + 1}, stopping.`)
        return {
          answer: 'You have run out of credits. Please top up to continue.',
          messages,
          outOfCredits: true,
        }
      }
    }

    turnNumber++
    console.log(`\n[agent] ── ${params.provider} iteration ${turnNumber} ──────────────────`)
    console.log(`[agent] model: ${params.model}, messages: ${messages.length}`)

    const response = await withRetry(() => withTimeout(
      client.chat.completions.create({
        model:    params.model,
        tools:    OPENAI_TOOLS,
        messages,
      }),
      25000,
      'OpenAI API call'
    ))

    const choice       = response.choices[0]
    const finishReason = choice.finish_reason

    console.log(`[agent] finish_reason: ${finishReason}`)
    console.log(`[agent] tokens — prompt: ${response.usage?.prompt_tokens}, completion: ${response.usage?.completion_tokens}`)

    // Persist ChatTurn
    const inputTokens = response.usage?.prompt_tokens ?? 0
    const outputTokens = response.usage?.completion_tokens ?? 0
    const costUsd = calculateCost(params.model, inputTokens, outputTokens)

    await prisma.chatTurn.create({
      data: {
        chatId:              params.chatId,
        turnNumber,
        model:               params.model,
        inputTokens,
        outputTokens,
        cacheCreationTokens: 0,
        cacheReadTokens:     0,
        costUsd,
      },
    })

    // Deduct cost
    await prisma.user.update({
      where: { id: params.userId },
      data: { creditBalance: { decrement: costUsd } },
    })

    if (finishReason !== 'tool_calls') {
      const text = choice.message.content ?? ''
      messages = [...messages, choice.message]
      console.log(`[agent] Final answer (${text.length} chars)`)
      return { answer: text, messages }
    }

    // Append assistant message with tool_calls EXACTLY as returned
    messages = [...messages, choice.message]

    // Execute all tool calls (may be parallel)
    for (const rawToolCall of choice.message.tool_calls ?? []) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const toolCall = rawToolCall as any
      const args = JSON.parse(toolCall.function.arguments) as Record<string, string>
      console.log(`[agent] Tool call → ${toolCall.function.name}(${toolCall.function.arguments})`)

      const result = await executeTool(toolCall.function.name, args)
      console.log(`[agent] Tool result preview: ${result.slice(0, 120)}…`)

      // Each tool result is its own message in OpenAI format
      messages = [...messages, {
        role:         'tool' as const,
        tool_call_id: toolCall.id,
        content:      result,
      }]
    }
  }

  console.log('[agent] Max iterations reached.')
  return { answer: 'Maximum iterations reached without a final answer.', messages }
}

// ── Gemini loop ──────────────────────────────────────────────────────────────
async function runGeminiLoop(params: AgentLoopParams): Promise<AgentResult> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey })
  
  // Convert existing messages to Gemini format
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let messages: any[] = params.messages.map((m: any) => {
    if (m.parts) return m // Already Gemini format
    const role = m.role === 'assistant' ? 'model' : m.role
    let text = ''
    if (typeof m.content === 'string') {
      text = m.content
    } else if (Array.isArray(m.content)) {
      text = m.content.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n')
    }
    return { role, parts: [{ text }] }
  })
  
  let turnNumber = 0
  const startTime = Date.now()

  while (turnNumber < MAX_ITERATIONS) {
    // Check total elapsed time before starting new iteration
    if (Date.now() - startTime > 100000) {
      console.log('[agent] Total time limit (100s) reached, returning partial results.')
      return {
        answer: 'Response is taking too long. Showing partial results - please try a more specific query.',
        messages,
      }
    }
    if (turnNumber > 0) {
      const ok = await hasCredits(params.userId)
      if (!ok) {
        console.log(`[agent] Out of credits at iteration ${turnNumber + 1}, stopping.`)
        return {
          answer: 'You have run out of credits. Please top up to continue.',
          messages,
          outOfCredits: true,
        }
      }
    }

    turnNumber++
    console.log(`\n[agent] ── Gemini iteration ${turnNumber} ──────────────────`)
    console.log(`[agent] model: ${params.model}, messages: ${messages.length}`)
    
    // Log the most recent message so we can visually confirm thought_signatures
    if (messages.length > 0) {
      console.log(`[agent] Last message going to Gemini:`, JSON.stringify(messages[messages.length - 1]))
    }

    const response = await withRetry(() => withTimeout(
      ai.models.generateContent({
        model: params.model,
        contents: messages,
        config: {
          tools: [{ functionDeclarations: GEMINI_TOOLS }],
        }
      }),
      25000,
      'Gemini API call'
    ))

    const functionCalls = response.functionCalls
    
    console.log(`[agent] tokens — prompt: ${response.usageMetadata?.promptTokenCount}, candidates: ${response.usageMetadata?.candidatesTokenCount}`)

    // Persist ChatTurn
    const inputTokens = response.usageMetadata?.promptTokenCount ?? 0
    const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0
    const costUsd = calculateCost(params.model, inputTokens, outputTokens)

    await prisma.chatTurn.create({
      data: {
        chatId:              params.chatId,
        turnNumber,
        model:               params.model,
        inputTokens,
        outputTokens,
        cacheCreationTokens: 0,
        cacheReadTokens:     0,
        costUsd,
      },
    })

    // Deduct cost
    await prisma.user.update({
      where: { id: params.userId },
      data: { creditBalance: { decrement: costUsd } },
    })

    if (!functionCalls || functionCalls.length === 0) {
      // Final answer
      const text = response.text || ''
      messages = [...messages, { role: 'model', parts: [{ text }] }]
      console.log(`[agent] Final answer (${text.length} chars)`)
      return { answer: text, messages }
    }

    // Append assistant message EXACTLY as returned by Gemini (maintains thought_signature and any hidden fields)
    const candidateContent = response.candidates?.[0]?.content
    if (candidateContent) {
      messages = [...messages, candidateContent]
    } else {
      messages = [...messages, { role: 'model', parts: [] }]
    }

    // Execute all tool calls
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const functionResponses: any[] = []
    
    for (const call of functionCalls) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const args = call.args as Record<string, any>
      const callName = call.name as string
      console.log(`[agent] Tool call → ${callName}(${JSON.stringify(args)})`)
      
      const resultString = await executeTool(callName, args)
      console.log(`[agent] Tool result preview: ${resultString.slice(0, 120)}…`)
      
      functionResponses.push({
        functionResponse: {
          name: call.name,
          response: { result: resultString }
        }
      })
    }

    // Append all tool results as a single user turn per Gemini docs
    messages = [...messages, { role: 'user', parts: functionResponses }]
  }

  console.log('[agent] Max iterations reached.')
  return { answer: 'Maximum iterations reached without a final answer.', messages }
}
