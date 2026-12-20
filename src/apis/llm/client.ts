import * as anthropic from "./anthropicClient"
import * as gemini from "./geminiClient"

export type LlmProvider = "gemini" | "anthropic"

/**
 * LLM_PROVIDER=gemini|anthropic forces a provider; otherwise Gemini is used
 * when GEMINI_API_KEY is set, else Anthropic when ANTHROPIC_API_KEY is set.
 * Returns null when the chosen provider has no key (feature stays off).
 */
export function getLlmProvider(): LlmProvider | null {
  const forced = process.env.LLM_PROVIDER?.trim().toLowerCase()
  if (forced === "gemini") return process.env.GEMINI_API_KEY ? "gemini" : null
  if (forced === "anthropic") return process.env.ANTHROPIC_API_KEY ? "anthropic" : null
  if (process.env.GEMINI_API_KEY) return "gemini"
  if (process.env.ANTHROPIC_API_KEY) return "anthropic"
  return null
}

export function isLlmConfigured(): boolean {
  return getLlmProvider() !== null
}

type CallParams = Parameters<typeof anthropic.callWithTool>[0]

export async function callWithTool<T>(params: CallParams): Promise<T> {
  const provider = getLlmProvider()
  if (!provider) throw new Error("No LLM key is set (GEMINI_API_KEY or ANTHROPIC_API_KEY)")
  return provider === "gemini" ? gemini.callWithTool<T>(params) : anthropic.callWithTool<T>(params)
}
