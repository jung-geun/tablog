/** @jest-environment node */
import type { TPost } from "src/types"

jest.mock("src/apis/llm/client", () => ({ ...jest.requireActual("src/apis/llm/client"), callWithTool: jest.fn() }))
jest.mock("src/apis/notion-client/buildNotionGraph", () => ({ getPostGraphExtraction: jest.fn() }))
jest.mock("src/libs/utils/logger", () => ({ debugLog: jest.fn(), warnLog: jest.fn(), errorLog: jest.fn() }))

import { callWithTool } from "src/apis/llm/client"
import { getPostGraphExtraction } from "src/apis/notion-client/buildNotionGraph"
import {
  __resetSearchProfileState,
  extractSearchProfile,
  LLM_TIMEOUT_MS,
  readCachedSearchProfile,
} from "src/apis/seo/extractSearchProfile"
import { cacheStore, keys } from "src/libs/cache"

const mockCall = jest.mocked(callWithTool)
const mockExtraction = jest.mocked(getPostGraphExtraction)

let counter = 0
const makePost = (overrides: Partial<TPost> = {}): TPost => ({
  id: `post-${++counter}`, slug: `post-${counter}`, title: "캐시 전략", type: ["Post"], status: ["Public"],
  date: { start_date: "2026-01-01" }, createdTime: "2026-01-01T00:00:00.000Z", contentHash: `hash-${counter}`,
  fullWidth: false, ...overrides,
})
const longText = "Redis 캐시 무효화는 콘텐츠 버전을 키에 포함하는 방식으로 처리한다. ".repeat(20)
const llmOutput = {
  answer: "콘텐츠 버전을 캐시 키에 넣으면 수정 시 자동으로 무효화된다.",
  metaDescription: "콘텐츠 버전 키로 Redis 캐시를 무효화하는 방법",
  keyPoints: ["버전 키", "긴 TTL", ""],
  faq: [{ question: "캐시는 언제 무효화되나요?", answer: "본문이 바뀌면 키가 바뀝니다." }],
  howToSteps: [],
  keywords: ["Redis"],
  about: [{ name: "Redis" }],
}
const extraction = (text: string) => ({ text, references: [], readTime: { text: "", imageCount: 0, codeLines: 0, otherSec: 0 } })

const ENV = { ...process.env }
beforeEach(() => {
  jest.resetAllMocks()
  __resetSearchProfileState()
  process.env = { ...ENV, ANTHROPIC_API_KEY: "unit-test-fake" }
  process.env.SEO_AUTO_PROFILE = "on"
  mockExtraction.mockResolvedValue(extraction(longText))
  mockCall.mockResolvedValue(llmOutput)
})
afterAll(() => { process.env = ENV })

describe("extractSearchProfile", () => {
  it("generates, validates and caches the profile by post id and content version", async () => {
    const post = makePost()
    const profile = await extractSearchProfile(post)
    expect(profile).toEqual({
      answer: llmOutput.answer,
      metaDescription: llmOutput.metaDescription,
      keyPoints: ["버전 키", "긴 TTL"],
      faq: llmOutput.faq,
      keywords: ["Redis"],
      about: [{ name: "Redis" }],
    })
    expect(mockCall).toHaveBeenCalledTimes(1)
    expect(mockCall.mock.calls[0][0]).toMatchObject({ toolName: "write_search_profile", timeoutMs: LLM_TIMEOUT_MS })
    expect(mockCall.mock.calls[0][0].system).toContain("만들어내지 마세요")
    expect(await cacheStore.get(keys.postSearchProfile(post.id, `hash-${counter}`))).toEqual(profile)

    // Second call is served from cache; read-only access sees it too.
    expect(await extractSearchProfile(post)).toEqual(profile)
    expect(await readCachedSearchProfile(post)).toEqual(profile)
    expect(mockCall).toHaveBeenCalledTimes(1)

    // A new content version is a cache miss.
    await extractSearchProfile({ ...post, contentHash: "changed" })
    expect(mockCall).toHaveBeenCalledTimes(2)
  })

  it("deduplicates concurrent generation for the same post", async () => {
    const post = makePost()
    const [a, b] = await Promise.all([extractSearchProfile(post), extractSearchProfile(post)])
    expect(a).toEqual(b)
    expect(mockCall).toHaveBeenCalledTimes(1)
  })

  it("returns null without an API key", async () => {
    delete process.env.ANTHROPIC_API_KEY
    expect(await extractSearchProfile(makePost())).toBeNull()
    expect(mockExtraction).not.toHaveBeenCalled()
    expect(mockCall).not.toHaveBeenCalled()
  })

  it.each(["off", "false", "0", "OFF", ""])("returns null when SEO_AUTO_PROFILE=%j, even with a cached profile", async flag => {
    const post = makePost()
    await extractSearchProfile(post)
    process.env.SEO_AUTO_PROFILE = flag
    expect(await extractSearchProfile(post)).toBeNull()
    expect(await readCachedSearchProfile(post)).toBeNull()
  })

  it("is off by default (unset) and never calls the LLM even with an API key", async () => {
    delete process.env.SEO_AUTO_PROFILE
    expect(await extractSearchProfile(makePost())).toBeNull()
    expect(mockCall).not.toHaveBeenCalled()
  })

  it("returns null for Page type and the About page without calling anything", async () => {
    expect(await extractSearchProfile(makePost({ type: ["Page"] }))).toBeNull()
    expect(await extractSearchProfile(makePost({ status: ["About"] }))).toBeNull()
    expect(mockExtraction).not.toHaveBeenCalled()
  })

  it("returns null when the text is too short", async () => {
    mockExtraction.mockResolvedValue(extraction("짧은 글"))
    expect(await extractSearchProfile(makePost())).toBeNull()
    expect(mockCall).not.toHaveBeenCalled()
  })

  it("returns null and backs off when the LLM fails", async () => {
    const post = makePost()
    mockCall.mockRejectedValue(new Error("overloaded"))
    expect(await extractSearchProfile(post)).toBeNull()
    expect(await extractSearchProfile(post)).toBeNull()
    expect(mockCall).toHaveBeenCalledTimes(1)
    // An explicit refresh bypasses the backoff.
    mockCall.mockResolvedValue(llmOutput)
    expect(await extractSearchProfile(post, { bypassCache: true })).not.toBeNull()
  })

  it("returns null when text extraction fails", async () => {
    mockExtraction.mockRejectedValue(new Error("NOTION_TOKEN missing"))
    expect(await extractSearchProfile(makePost())).toBeNull()
  })

  it("returns null when the LLM output has no usable answer", async () => {
    mockCall.mockResolvedValue({ ...llmOutput, answer: "  " })
    const post = makePost()
    expect(await extractSearchProfile(post)).toBeNull()
    expect(await readCachedSearchProfile(post)).toBeNull()
  })

  it("returns null when the LLM call times out", async () => {
    jest.useFakeTimers()
    try {
      mockCall.mockImplementation(() => new Promise(() => {}))
      const pending = extractSearchProfile(makePost())
      await jest.advanceTimersByTimeAsync(LLM_TIMEOUT_MS + 2_000)
      await expect(pending).resolves.toBeNull()
    } finally {
      jest.useRealTimers()
    }
  })
})

describe("readCachedSearchProfile", () => {
  it("never generates", async () => {
    expect(await readCachedSearchProfile(makePost())).toBeNull()
    expect(mockExtraction).not.toHaveBeenCalled()
    expect(mockCall).not.toHaveBeenCalled()
  })
})
