/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next"
import type { Block, ExtendedRecordMap } from "notion-types"
import type { TPost } from "src/types"

jest.mock("src/apis", () => ({ getPosts: jest.fn(), getRecordMap: jest.fn(), getRecordMapDatabases: jest.fn() }))
jest.mock("src/apis/notion-client/getPosts", () => ({ getPosts: jest.fn() }))
jest.mock("src/libs/content/registry", () => ({ getSlugRedirect: jest.fn(), readContentRecordMap: jest.fn() }))
jest.mock("src/routes/Detail", () => ({ __esModule: true, default: () => null }))
jest.mock("src/components/MetaConfig", () => ({ __esModule: true, default: () => null }))
jest.mock("src/apis/seo/extractSearchProfile", () => ({
  extractSearchProfile: jest.fn(),
  readCachedSearchProfile: jest.fn(),
}))
jest.mock("src/libs/utils/logger", () => ({ errorLog: jest.fn(), debugLog: jest.fn(), warnLog: jest.fn() }))

import { getPosts, getRecordMapDatabases } from "src/apis"
import { getPosts as getPublishedPosts } from "src/apis/notion-client/getPosts"
import { readContentRecordMap } from "src/libs/content/registry"
import { extractSearchProfile, readCachedSearchProfile } from "src/apis/seo/extractSearchProfile"
import type { SearchProfile } from "src/apis/seo/searchProfile"
import { getStaticProps } from "src/pages/[slug]"
import llmsHandler from "src/pages/api/llms"

const post: TPost = {
  id: "11111111-1111-1111-1111-111111111111", slug: "article", title: "Article", summary: "",
  type: ["Post"], status: ["Public"], date: { start_date: "2026-01-01" }, createdTime: "2026-01-01", fullWidth: false,
}
const profile: SearchProfile = {
  answer: "직접 답입니다.", metaDescription: "설명", keyPoints: [], faq: [], keywords: [], about: [],
}
const recordMap = {
  block: { [post.id]: { role: "reader", value: { id: post.id, type: "page", content: [] } as unknown as Block } },
  collection: {}, collection_view: {}, notion_user: {}, collection_query: {}, signed_urls: {},
} as ExtendedRecordMap

// Like detailPublicLinks: module-level timers in the detail loader must not keep jest alive.
beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(getPosts).mockResolvedValue([post])
  jest.mocked(getPublishedPosts).mockResolvedValue([post])
  jest.mocked(readContentRecordMap).mockResolvedValue(recordMap)
  jest.mocked(getRecordMapDatabases).mockResolvedValue(new Map())
})

describe("[slug] getStaticProps", () => {
  it("passes the generated profile as serializable props", async () => {
    jest.mocked(extractSearchProfile).mockResolvedValue(profile)
    const result = await getStaticProps({ params: { slug: post.slug } })
    if (!("props" in result)) throw new Error("Expected props")
    const props = await result.props as { searchProfile: SearchProfile | null }
    expect(props.searchProfile).toEqual(profile)
    expect(JSON.parse(JSON.stringify(props))).toEqual(props)
  })

  it("still renders when profile generation rejects", async () => {
    jest.mocked(extractSearchProfile).mockRejectedValue(new Error("boom"))
    const result = await getStaticProps({ params: { slug: post.slug } })
    if (!("props" in result)) throw new Error("Expected props")
    const props = await result.props as { searchProfile: SearchProfile | null; dehydratedState: unknown }
    expect(props.searchProfile).toBeNull()
    expect(props.dehydratedState).toBeDefined()
  })
})

describe("llms.txt", () => {
  const invoke = async () => {
    let body = ""
    const res = {
      statusCode: 200, setHeader: jest.fn(),
      status(code: number) { res.statusCode = code; return res },
      end(chunk?: string) { body = chunk ?? "" },
    }
    await llmsHandler({ method: "GET" } as NextApiRequest, res as unknown as NextApiResponse)
    return { status: res.statusCode, body }
  }

  it("includes cached answers without triggering generation", async () => {
    jest.mocked(readCachedSearchProfile).mockResolvedValue(profile)
    const { status, body } = await invoke()
    expect(status).toBe(200)
    expect(body).toContain("- [Article](")
    expect(body).toContain(": 직접 답입니다.")
    expect(extractSearchProfile).not.toHaveBeenCalled()
  })

  it("keeps the entry unchanged when no profile is cached or the cache fails", async () => {
    jest.mocked(readCachedSearchProfile).mockRejectedValue(new Error("redis down"))
    const { status, body } = await invoke()
    expect(status).toBe(200)
    expect(body).toMatch(/- \[Article\]\([^)]+\.md\)\n/)
  })
})
