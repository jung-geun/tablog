import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import MetaConfig from "src/components/MetaConfig"
import { CONFIG } from "site.config"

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

  it("describes the profile as a ProfilePage about the site author", () => {
    const title = `${CONFIG.profile.name} · ${CONFIG.profile.role} | ${CONFIG.blog.title}`
    const markup = renderToStaticMarkup(
      <MetaConfig {...defaultProps} type="ProfilePage" title={title} url={`/${CONFIG.aboutSlug}`} />
    )
    const schema = JSON.parse(markup.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1])
    const person = schema["@graph"].find((node: { "@type": string }) => node["@type"] === "Person")
    const profile = schema["@graph"].find((node: { "@type": string }) => node["@type"] === "ProfilePage")
    expect(profile).toMatchObject({ name: title, mainEntity: { "@id": person["@id"] } })
    expect(markup).toContain(`<title>${title}</title>`)
    expect(markup).not.toContain('"BlogPosting"')
  })

})
