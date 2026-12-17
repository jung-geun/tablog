import type { ExtendedRecordMap } from "notion-types"
import { buildIdToSlug, rewriteRecordMapInternalLinks } from "src/libs/utils/notion/rewriteInternalLinks"

const postId = "0123456789abcdef0123456789abcdef"
const origin = "https://pieroot.xyz"
const posts = buildIdToSlug([{ id: postId, slug: "published-post" }])

function mapWithLink(href: string): ExtendedRecordMap {
  return {
    block: { sample: { role: "reader", value: { properties: { title: [["Read more", [["a", href]]]] } } } },
  } as unknown as ExtendedRecordMap
}

describe("Notion article links", () => {
  it.each([
    [`${origin}/published-post`, "/published-post"],
    [`${origin}/published-post?source=related#example`, "/published-post?source=related#example"],
    [`https://www.notion.so/Published-post-${postId}`, "/published-post"],
  ])("routes %s to the published article", (href, expected) => {
    const original = mapWithLink(href)
    expect(rewriteRecordMapInternalLinks(original, posts, origin)).toEqual(mapWithLink(expected))
    expect(original).toEqual(mapWithLink(href))
  })

  it.each([
    `${origin}/unpublished-post`, `${origin}/published-post.md`, `${origin}/api/posts`,
    `${origin}//example.org/published-post`, "https://pieroot.xyz.example.org/published-post",
    "https://blog.pieroot.xyz/published-post", "https://example.org/published-post",
    "/published-post", "#published-post",
  ])("preserves %s", (href) => {
    const original = mapWithLink(href)
    expect(rewriteRecordMapInternalLinks(original, posts, origin)).toBe(original)
  })
})
