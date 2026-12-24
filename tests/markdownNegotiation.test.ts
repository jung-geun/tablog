/**
 * @jest-environment node
 */
import nextConfig from "../next.config.js"

type Rule = { destination: string; has?: { key: string; value: string }[] }

describe("Markdown content negotiation", () => {
  let accepts: (value: string) => boolean

  beforeAll(async () => {
    const { beforeFiles } = await nextConfig.rewrites() as { beforeFiles: Rule[] }
    const condition = beforeFiles.flatMap(rule => rule.has ?? []).find(has => has.key === "accept")
    if (!condition) throw new Error("Missing Accept rewrite")
    // Next.js anchors "has" values the same way.
    const pattern = new RegExp(`^${condition.value}$`)
    accepts = value => pattern.test(value)
  })

  it.each([
    "text/markdown",
    "text/markdown, */*",
    "text/markdown;q=1.0, text/html;q=0.9, */*;q=0.8",
    "text/plain, text/markdown;q=0.5",
  ])("serves Markdown for %s", value => expect(accepts(value)).toBe(true))

  it.each([
    "*/*",
    "text/html",
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "text/html, text/markdown;q=0.5",
    "text/markdown;q=0, */*",
    "text/markdown;q=0.0",
  ])("keeps HTML for %s", value => expect(accepts(value)).toBe(false))
})
