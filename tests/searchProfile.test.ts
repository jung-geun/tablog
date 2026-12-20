import {
  appendSearchProfileMarkdown,
  buildSearchProfileJsonLd,
  clipText,
  isSearchProfileEligible,
  normalizeSearchProfile,
  renderSearchProfileMarkdown,
  safeSameAs,
  SEARCH_PROFILE_LIMITS,
  SEARCH_PROFILE_MARKDOWN_MARKER,
} from "src/apis/seo/searchProfile"
import type { SearchProfile } from "src/apis/seo/searchProfile"
import type { TPost } from "src/types"

const length = (value: string) => Array.from(value).length

const profile: SearchProfile = {
  answer: "Redis 캐시는 콘텐츠 버전 키로 무효화된다.",
  metaDescription: "Redis 캐시 무효화 방법",
  keyPoints: ["키에 버전을 넣는다", "TTL을 길게 둔다"],
  faq: [{ question: "Redis 캐시는 어떻게 무효화하나요?", answer: "콘텐츠 버전을 키에 포함합니다." }],
  keywords: ["Redis", "캐시"],
  about: [{ name: "Redis", sameAs: "https://redis.io/" }, { name: "ISR" }],
}

describe("clipText", () => {
  it("keeps short text untouched", () => {
    expect(clipText("짧은 문장.", 10)).toBe("짧은 문장.")
  })

  it("prefers a sentence boundary and never exceeds the limit", () => {
    const text = "캐시 무효화는 버전 키로 처리합니다. 두 번째 문장은 꽤 길어서 제한을 넘어갑니다 계속 계속."
    const clipped = clipText(text, 30)
    expect(clipped).toBe("캐시 무효화는 버전 키로 처리합니다.")
    expect(length(clipped)).toBeLessThanOrEqual(30)
  })

  it("falls back to a word boundary with an ellipsis", () => {
    const clipped = clipText("alpha beta gamma delta epsilon zeta eta theta", 20)
    expect(clipped.endsWith("…")).toBe(true)
    expect(length(clipped)).toBeLessThanOrEqual(20)
    expect(clipped).toBe("alpha beta gamma…")
  })

  it("counts code points, not UTF-16 units", () => {
    const clipped = clipText("😀".repeat(40), 10)
    expect(length(clipped)).toBeLessThanOrEqual(10)
  })
})

describe("normalizeSearchProfile", () => {
  it("returns null for non-objects or a missing answer", () => {
    expect(normalizeSearchProfile(null)).toBeNull()
    expect(normalizeSearchProfile("text")).toBeNull()
    expect(normalizeSearchProfile([])).toBeNull()
    expect(normalizeSearchProfile({ answer: "   ", keyPoints: ["a"] })).toBeNull()
  })

  it("clips every field to its limit and drops empty or duplicate items", () => {
    const long = "가".repeat(1000)
    const result = normalizeSearchProfile({
      answer: `  ${long}\n\n`,
      metaDescription: long,
      keyPoints: ["  첫 요점 ", "", "첫 요점", 42, "둘", "셋", "넷", "다섯", "여섯"],
      faq: [
        { question: "질문?", answer: long },
        { question: "질문?", answer: "중복" },
        { question: "", answer: "빈 질문" },
        { question: "답 없음?", answer: "  " },
        "not an object",
        { question: "둘째?", answer: "답." },
      ],
      keywords: Array.from({ length: 20 }, (_, i) => `kw${i}`).concat(["KW0"]),
      about: [{ name: "Next.js", sameAs: "javascript:alert(1)" }, { name: "next.js" }, { name: "Redis", sameAs: "https://redis.io" }, "Docker", { name: "" }],
      howToSteps: ["only one"],
    })!
    const L = SEARCH_PROFILE_LIMITS
    expect(length(result.answer)).toBeLessThanOrEqual(L.answer)
    expect(length(result.metaDescription)).toBeLessThanOrEqual(L.metaDescription)
    expect(result.keyPoints).toEqual(["첫 요점", "둘", "셋", "넷", "다섯"])
    expect(result.faq).toHaveLength(2)
    expect(length(result.faq[0].answer)).toBeLessThanOrEqual(L.faqAnswer)
    expect(result.faq[1]).toEqual({ question: "둘째?", answer: "답." })
    expect(result.keywords).toHaveLength(L.keywordsMax)
    expect(result.about).toEqual([{ name: "Next.js" }, { name: "Redis", sameAs: "https://redis.io/" }, { name: "Docker" }])
    // A single step is not a procedure; the key is omitted rather than undefined.
    expect("howToSteps" in result).toBe(false)
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
  })

  it("falls back to the clipped answer when metaDescription is missing", () => {
    const result = normalizeSearchProfile({ answer: "a ".repeat(200) })!
    expect(result.metaDescription.length).toBeGreaterThan(0)
    expect(length(result.metaDescription)).toBeLessThanOrEqual(SEARCH_PROFILE_LIMITS.metaDescription)
    expect(result.keyPoints).toEqual([])
    expect(result.faq).toEqual([])
  })

  it("keeps procedural steps when there are at least two", () => {
    expect(normalizeSearchProfile({ answer: "설치한다.", howToSteps: ["설치", "실행", ""] })!.howToSteps).toEqual(["설치", "실행"])
  })

  it("strips control characters", () => {
    expect(normalizeSearchProfile({ answer: "a\u0000b\u0007c" })!.answer).toBe("abc")
  })
})

describe("safeSameAs", () => {
  it.each([
    ["https://en.wikipedia.org/wiki/Redis", "https://en.wikipedia.org/wiki/Redis"],
    ["ftp://example.com", undefined],
    ["https://alice:x@example.com", undefined],
    ["not a url", undefined],
    [42, undefined],
  ])("%s → %s", (input, expected) => {
    expect(safeSameAs(input)).toBe(expected)
  })
})

describe("isSearchProfileEligible", () => {
  const base = { type: ["Post"], status: ["Public"] } as Pick<TPost, "type" | "status">
  it("accepts posts and papers only", () => {
    expect(isSearchProfileEligible(base)).toBe(true)
    expect(isSearchProfileEligible({ ...base, type: ["Paper"] })).toBe(true)
    expect(isSearchProfileEligible({ ...base, type: ["Page"] })).toBe(false)
    expect(isSearchProfileEligible({ ...base, status: ["About"] })).toBe(false)
    expect(isSearchProfileEligible(null)).toBe(false)
  })
})

describe("buildSearchProfileJsonLd", () => {
  const canonical = "https://blog.example.com/post"

  it("returns nothing without a profile", () => {
    expect(buildSearchProfileJsonLd(null, canonical, "Title")).toEqual({ article: {}, nodes: [] })
  })

  it("adds abstract, keywords and entities, and an FAQPage matching the FAQ", () => {
    const { article, nodes } = buildSearchProfileJsonLd(profile, canonical, "Title")
    expect(article).toEqual({
      abstract: profile.answer,
      keywords: "Redis, 캐시",
      about: [{ "@type": "Thing", name: "Redis", sameAs: "https://redis.io/" }, { "@type": "Thing", name: "ISR" }],
    })
    expect(nodes).toEqual([{
      "@type": "FAQPage", "@id": `${canonical}#faq`, url: canonical,
      isPartOf: { "@id": `${canonical}#content` },
      mainEntity: [{
        "@type": "Question", name: profile.faq[0].question,
        acceptedAnswer: { "@type": "Answer", text: profile.faq[0].answer },
      }],
    }])
  })

  it("omits FAQPage without FAQ and emits HowTo only with steps", () => {
    const { nodes } = buildSearchProfileJsonLd({ ...profile, faq: [], howToSteps: ["설치", "실행"] }, canonical, "Title")
    expect(nodes.map(node => node["@type"])).toEqual(["HowTo"])
    expect(nodes[0]).toMatchObject({ name: "Title", step: [{ position: 1, text: "설치" }, { position: 2, text: "실행" }] })
  })

  it("splits more than three entities into about and mentions", () => {
    const about = ["A", "B", "C", "D"].map(name => ({ name }))
    const { article } = buildSearchProfileJsonLd({ ...profile, about }, canonical, "Title")
    expect((article.about as unknown[]).length).toBe(3)
    expect(article.mentions).toEqual([{ "@type": "Thing", name: "D" }])
  })
})

describe("search profile Markdown appendix", () => {
  it("renders nothing without a profile", () => {
    expect(renderSearchProfileMarkdown(null)).toBe("")
    expect(appendSearchProfileMarkdown("# Doc\n", null)).toBe("# Doc\n")
  })

  it("keeps the canonical export as an exact prefix separated by a blank line", () => {
    for (const original of ["# Doc\n\nBody", "# Doc\n\nBody\n", "# Doc\n\nBody\n\n"]) {
      const output = appendSearchProfileMarkdown(original, profile)
      expect(output.startsWith(original)).toBe(true)
      // Never a setext underline directly below body text.
      expect(output).toMatch(/Body\n+\n---\n/)
    }
  })

  it("marks the section as generated and escapes Markdown/HTML syntax", () => {
    const md = renderSearchProfileMarkdown({
      ...profile,
      answer: "<script>alert(1)</script> *bold* [link](x)",
    })
    expect(md).toContain(SEARCH_PROFILE_MARKDOWN_MARKER)
    expect(md).toContain("## 핵심 요약 (자동 생성)")
    expect(md).toContain("## 자주 묻는 질문 (자동 생성)")
    expect(md).toContain("### Redis 캐시는 어떻게 무효화하나요?")
    expect(md).toContain("\\<script\\>alert(1)\\</script\\> \\*bold\\* \\[link\\](x)")
    expect(md).not.toContain("<script>")
  })
})
