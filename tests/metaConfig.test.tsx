import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import MetaConfig from "src/components/MetaConfig"
import type { SearchProfile } from "src/apis/seo/searchProfile"

jest.mock("next/head", () => {
  return {
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
  }
})


describe("MetaConfig", () => {
  const defaultProps = {
    title: "Test Title",
    description: "Test Description",
    type: "Post",
    url: "https://blog.pieroot.xyz/test-post",
  }

  it("renders exact link rel='alternate' type='text/markdown' when alternateMarkdownUrl is supplied", () => {
    const props = {
      ...defaultProps,
      alternateMarkdownUrl: "https://blog.pieroot.xyz/test-post.md",
    }

    const markup = renderToStaticMarkup(<MetaConfig {...props} />)

    expect(markup).toContain(
      '<link rel="alternate" type="text/markdown" href="https://blog.pieroot.xyz/test-post.md"/>'
    )
  })


  const profile: SearchProfile = {
    answer: "답변 </script><script>alert(1)</script> & 끝",
    metaDescription: "설명",
    keyPoints: ["요점"],
    faq: [{ question: "질문 <b>?", answer: "답 </script>" }],
    keywords: ["Redis", "캐시"],
    about: [{ name: "Redis", sameAs: "https://redis.io/" }],
  }
  const jsonLd = (markup: string) => {
    const match = markup.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
    if (!match) throw new Error("JSON-LD missing")
    return { raw: match[1], data: JSON.parse(match[1]) as { "@graph": Record<string, unknown>[] } }
  }

  it("extends BlogPosting and adds an FAQPage with escaped profile text", () => {
    const markup = renderToStaticMarkup(<MetaConfig {...defaultProps} searchProfile={profile} />)
    const { raw, data } = jsonLd(markup)
    expect(raw).not.toContain("</script>")
    expect(raw).not.toContain("<b>")
    const posting = data["@graph"].find(node => node["@type"] === "BlogPosting")!
    expect(posting).toMatchObject({
      abstract: profile.answer, keywords: "Redis, 캐시",
      about: [{ "@type": "Thing", name: "Redis", sameAs: "https://redis.io/" }],
    })
    const faq = data["@graph"].find(node => node["@type"] === "FAQPage")!
    expect(faq.mainEntity).toEqual([{
      "@type": "Question", name: "질문 <b>?",
      acceptedAnswer: { "@type": "Answer", text: "답 </script>" },
    }])
    expect(data["@graph"].some(node => node["@type"] === "HowTo")).toBe(false)
  })

  it("emits no FAQPage without FAQ items and a HowTo only with steps", () => {
    const markup = renderToStaticMarkup(<MetaConfig {...defaultProps} searchProfile={{ ...profile, faq: [], howToSteps: ["a", "b"] }} />)
    const types = jsonLd(markup).data["@graph"].map(node => node["@type"])
    expect(types).not.toContain("FAQPage")
    expect(types).toContain("HowTo")
  })

  it("ignores the profile for non-article pages and keeps the graph unchanged without one", () => {
    const page = jsonLd(renderToStaticMarkup(<MetaConfig {...defaultProps} type="Page" searchProfile={profile} />)).data
    expect(page["@graph"].map(node => node["@type"])).toEqual(["Person", "WebSite", "WebPage", "BreadcrumbList"])
    expect(page["@graph"][2]).not.toHaveProperty("abstract")
    const plain = jsonLd(renderToStaticMarkup(<MetaConfig {...defaultProps} />)).data
    expect(plain["@graph"].map(node => node["@type"])).toEqual(["Person", "WebSite", "BlogPosting", "BreadcrumbList"])
    expect(plain["@graph"][2]).not.toHaveProperty("abstract")
  })
})
