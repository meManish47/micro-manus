import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { prisma } from './prisma'
import { ANTHROPIC_TOOLS, OPENAI_TOOLS, executeTool } from './tools'

// ── Types ────────────────────────────────────────────────────────────────────
export type Provider = 'anthropic' | 'openai' | 'kimi'

export interface AgentLoopParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  messages: any[]
  provider: Provider
  model: string
  apiKey: string
  chatId: string
  userId: string
}

export interface AgentResult {
  answer: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  messages: any[]
  outOfCredits?: boolean
}

const MAX_ITERATIONS = 10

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
  return runOpenAILoop(params)
}

// ── Anthropic loop ───────────────────────────────────────────────────────────
async function runAnthropicLoop(params: AgentLoopParams): Promise<AgentResult> {
  const client = new Anthropic({ apiKey: params.apiKey })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let messages: any[] = [...params.messages]
  let turnNumber = 0

  while (turnNumber < MAX_ITERATIONS) {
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

    const response = await client.messages.create({
      model:      params.model,
      max_tokens: 4096,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools:      ANTHROPIC_TOOLS as unknown as any,
      messages,
    })

    console.log(`[agent] stop_reason: ${response.stop_reason}`)
    console.log(`[agent] tokens — in: ${response.usage.input_tokens}, out: ${response.usage.output_tokens}`)

    // Persist ChatTurn
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const usage = response.usage as any
    await prisma.chatTurn.create({
      data: {
        chatId:              params.chatId,
        turnNumber,
        model:               params.model,
        inputTokens:         usage.input_tokens         ?? 0,
        outputTokens:        usage.output_tokens        ?? 0,
        cacheCreationTokens: usage.cache_creation_input_tokens ?? 0,
        cacheReadTokens:     usage.cache_read_input_tokens     ?? 0,
        costUsd:             0, // TODO: cost calculation
      },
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
  const client = new OpenAI({
    apiKey:  params.apiKey,
    baseURL: params.provider === 'kimi'
      ? 'https://api.moonshot.cn/v1'
      : undefined,
  })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let messages: any[] = [...params.messages]
  let turnNumber = 0

  while (turnNumber < MAX_ITERATIONS) {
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

    const response = await client.chat.completions.create({
      model:    params.model,
      tools:    OPENAI_TOOLS,
      messages,
    })

    const choice       = response.choices[0]
    const finishReason = choice.finish_reason

    console.log(`[agent] finish_reason: ${finishReason}`)
    console.log(`[agent] tokens — prompt: ${response.usage?.prompt_tokens}, completion: ${response.usage?.completion_tokens}`)

    // Persist ChatTurn
    await prisma.chatTurn.create({
      data: {
        chatId:              params.chatId,
        turnNumber,
        model:               params.model,
        inputTokens:         response.usage?.prompt_tokens    ?? 0,
        outputTokens:        response.usage?.completion_tokens ?? 0,
        cacheCreationTokens: 0,
        cacheReadTokens:     0,
        costUsd:             0,
      },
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
