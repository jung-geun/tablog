/** @jest-environment node */
import { toGeminiSchema, callWithTool as geminiCall } from "src/apis/llm/geminiClient"
import { getLlmProvider } from "src/apis/llm/client"

const ENV = process.env

afterEach(() => {
  process.env = ENV
  jest.restoreAllMocks()
})

describe("getLlmProvider", () => {
  const set = (vars: Record<string, string>) => {
    process.env = { ...ENV }
    delete process.env.GEMINI_API_KEY
    delete process.env.ANTHROPIC_API_KEY
    delete process.env.LLM_PROVIDER
    Object.assign(process.env, vars)
  }
  it("is null without keys", () => {
    set({})
    expect(getLlmProvider()).toBeNull()
  })
  it("prefers Gemini when both keys exist", () => {
    set({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a" })
    expect(getLlmProvider()).toBe("gemini")
  })
  it("falls back to Anthropic", () => {
    set({ ANTHROPIC_API_KEY: "a" })
    expect(getLlmProvider()).toBe("anthropic")
  })
  it("honors LLM_PROVIDER and requires its key", () => {
    set({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a", LLM_PROVIDER: "anthropic" })
    expect(getLlmProvider()).toBe("anthropic")
    set({ ANTHROPIC_API_KEY: "a", LLM_PROVIDER: "gemini" })
    expect(getLlmProvider()).toBeNull()
  })
})

describe("toGeminiSchema", () => {
  it("drops unsupported keywords but keeps property names", () => {
    const out = toGeminiSchema({
      type: "object",
      additionalProperties: false,
      properties: { additionalProperties: { type: "string", maxLength: 5, pattern: "x" }, list: { type: "array", items: { type: "string" }, maxItems: 3 } },
      required: ["list"],
    })
    expect(out).toEqual({
      type: "object",
      properties: { additionalProperties: { type: "string", maxLength: 5 }, list: { type: "array", items: { type: "string" }, maxItems: 3 } },
      required: ["list"],
    })
  })
})

describe("gemini callWithTool", () => {
  const params = { userMessage: "hi", toolName: "t", toolDescription: "d", inputSchema: { type: "object", properties: {} } }

  it("sends a forced function call and returns its args", async () => {
    process.env = { ...ENV, GEMINI_API_KEY: "g-key" }
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ functionCall: { name: "t", args: { a: 1 } } }] } }] }), { status: 200 })
    )
    await expect(geminiCall<{ a: number }>({ ...params, system: "sys", timeoutMs: 1000 })).resolves.toEqual({ a: 1 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain("gemini-2.5-flash:generateContent")
    expect((init as RequestInit).headers).toMatchObject({ "x-goog-api-key": "g-key" })
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.toolConfig.functionCallingConfig).toEqual({ mode: "ANY", allowedFunctionNames: ["t"] })
    expect(body.systemInstruction.parts[0].text).toBe("sys")
  })

  it("throws on HTTP errors and on missing function calls", async () => {
    process.env = { ...ENV, GEMINI_API_KEY: "g-key" }
    jest.spyOn(global, "fetch").mockResolvedValueOnce(new Response("quota", { status: 429 }))
    await expect(geminiCall(params)).rejects.toThrow("status=429")
    jest.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "x" }] } }] }), { status: 200 }))
    await expect(geminiCall(params)).rejects.toThrow("did not return a function call")
  })

  it("fails fast without a key", async () => {
    process.env = { ...ENV }
    delete process.env.GEMINI_API_KEY
    await expect(geminiCall(params)).rejects.toThrow("GEMINI_API_KEY")
  })
})
