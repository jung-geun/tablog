/**
 * Gemini (Google AI Studio) function-calling client. Plain REST so no new
 * dependency is needed. Mirrors anthropicClient.callWithTool: forces one tool
 * call and returns its arguments as the structured result.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models"

// Gemini accepts only an OpenAPI-style subset of JSON Schema.
const ALLOWED_SCHEMA_KEYS = new Set([
  "type", "description", "properties", "required", "items", "enum",
  "minItems", "maxItems", "minLength", "maxLength", "minimum", "maximum", "format", "nullable",
])

export function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema)
  if (!schema || typeof schema !== "object") return schema
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === "properties" && value && typeof value === "object") {
      // property names are data, not schema keywords: keep all, sanitize each value
      out.properties = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([name, sub]) => [name, toGeminiSchema(sub)])
      )
    } else if (ALLOWED_SCHEMA_KEYS.has(key)) {
      out[key] = toGeminiSchema(value)
    }
  }
  return out
}

export function getGeminiApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || undefined
}

export async function callWithTool<T>(params: {
  model?: string
  system?: string
  userMessage: string
  toolName: string
  toolDescription: string
  inputSchema: Record<string, unknown>
  maxTokens?: number
  timeoutMs?: number
  signal?: AbortSignal
}): Promise<T> {
  const apiKey = getGeminiApiKey()
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set")
  const model = params.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL

  const signals: AbortSignal[] = []
  if (params.signal) signals.push(params.signal)
  if (params.timeoutMs) signals.push(AbortSignal.timeout(params.timeoutMs))

  const body = {
    ...(params.system ? { systemInstruction: { parts: [{ text: params.system }] } } : {}),
    contents: [{ role: "user", parts: [{ text: params.userMessage }] }],
    tools: [{
      functionDeclarations: [{
        name: params.toolName,
        description: params.toolDescription,
        parameters: toGeminiSchema(params.inputSchema),
      }],
    }],
    toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [params.toolName] } },
    generationConfig: {
      maxOutputTokens: params.maxTokens ?? 1024,
      // 2.5 Flash "thinking" tokens would eat the output budget of a forced tool call.
      ...(/gemini-2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  }

  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
    ...(signals.length ? { signal: signals.length === 1 ? signals[0] : AbortSignal.any(signals) } : {}),
  })
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300)
    throw new Error(`Gemini request failed (model=${model}, status=${res.status}) ${detail}`)
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ functionCall?: { name?: string; args?: unknown } }> } }>
  }
  const call = data.candidates?.[0]?.content?.parts?.find((p) => p.functionCall)?.functionCall
  if (!call || call.args === undefined) {
    throw new Error(`LLM did not return a function call (model=${model})`)
  }
  return call.args as T
}
