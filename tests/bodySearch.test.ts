import { searchBodies } from "src/libs/bodySearch"
import { optimizedImageUrl } from "src/libs/utils/image/optimizedImageUrl"
import { toFeedPost } from "src/libs/react-query/prefetchFeedPosts"
import { parseSearchQuery } from "src/routes/Search/query"
import type { TPost } from "src/types"

const post = (id: string, overrides: Partial<TPost> = {}): TPost => ({
  id, slug: id, title: `Title ${id}`, date: { start_date: "2026-01-01" }, createdTime: "2026-01-01",
  type: ["Post"], status: ["Public"], fullWidth: false, ...overrides,
})

describe("searchBodies", () => {
  const posts = [post("a", { tags: ["linux"] }), post("b")]
  const texts = new Map([["a", `${"가".repeat(60)} Fernet 키 순환 ${"나".repeat(200)}`], ["b", "fernet"]])
  const search = (query: string) => searchBodies(posts, texts, parseSearchQuery(query))

  it("finds body text case-insensitively with a short snippet", () => {
    const hits = search("FERNET")
    expect(hits.map(hit => hit.id)).toEqual(["a", "b"])
    expect(hits[0].snippet).toMatch(/^….*Fernet.*…$/)
    expect(hits[0].snippet.length).toBeLessThan(150)
  })
  it("requires every term, combining tags with body text", () => {
    expect(search("tag:linux fernet").map(hit => hit.id)).toEqual(["a"])
    expect(search("fernet missing")).toEqual([])
  })
  it("leaves metadata-only matches to the client", () => {
    expect(search("title")).toEqual([])
    expect(search("tag:linux")).toEqual([])
  })
})

it("optimizes only raster files served by the image proxy", () => {
  const proxied = "/api/image-proxy?id=x&kind=s3"
  expect(optimizedImageUrl("https://host/space/id/a.PNG?X-Amz=1", proxied))
    .toBe(`/_next/image?url=${encodeURIComponent(proxied)}&w=1920&q=75`)
  expect(optimizedImageUrl("https://host/a.svg", proxied)).toBe(proxied)
  expect(optimizedImageUrl("https://host/a.gif", proxied)).toBe(proxied)
  expect(optimizedImageUrl("https://images.unsplash.com/a.png", "https://images.unsplash.com/a.png")).toBe("https://images.unsplash.com/a.png")
})

it("keeps list payloads free of fields no list reads", () => {
  const slim = toFeedPost(post("a", { author: [{ id: "1", name: "n" }], contentHash: "h", contentModifiedTime: "t" }))
  expect(slim).toEqual(post("a"))
})
