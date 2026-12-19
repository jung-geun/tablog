import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { ThemeProvider } from "@emotion/react"
import { createTheme } from "src/styles/theme"
import { resolveColorTheme } from "src/styles/colors"
import { SearchProfileFaq, SearchProfileSummary } from "src/routes/Detail/PostDetail/SearchProfileSections"
import { buildSearchProfileJsonLd } from "src/apis/seo/searchProfile"
import type { SearchProfile } from "src/apis/seo/searchProfile"

const theme = createTheme({ colorTheme: resolveColorTheme("one-dark-pro-mix") })
const render = (node: React.ReactNode) => {
  const host = document.createElement("div")
  host.innerHTML = renderToStaticMarkup(<ThemeProvider theme={theme}>{node}</ThemeProvider>)
  return host
}

const profile: SearchProfile = {
  answer: "콘텐츠 버전을 키에 넣으면 <자동> 무효화된다.",
  metaDescription: "설명",
  keyPoints: ["버전 키", "긴 TTL"],
  faq: [
    { question: "캐시는 언제 무효화되나요?", answer: "본문이 바뀌면 키가 바뀝니다." },
    { question: "TTL은 얼마인가요?", answer: "90일입니다." },
  ],
  keywords: [],
  about: [],
}

it("renders the summary box with answer, key points and an auto-generated label", () => {
  const host = render(<SearchProfileSummary profile={profile} />)
  expect(host.querySelector("h2")?.textContent).toBe("핵심 요약")
  expect(host.querySelector(".search-profile-label")?.textContent).toBe("자동 생성")
  expect(host.querySelector(".search-profile-answer")?.textContent).toBe(profile.answer)
  expect(Array.from(host.querySelectorAll(".search-profile-points li"), li => li.textContent)).toEqual(profile.keyPoints)
  expect(host.querySelector(".search-profile-steps")).toBeNull()
})

it("renders procedural steps with anchors matching the HowTo JSON-LD", () => {
  const steps = { ...profile, howToSteps: ["설치", "실행"] }
  const host = render(<SearchProfileSummary profile={steps} />)
  const { nodes } = buildSearchProfileJsonLd(steps, "https://x.test/p", "T")
  const howTo = nodes.find(node => node["@type"] === "HowTo") as { step: { text: string; url: string }[] }
  howTo.step.forEach((step, index) => {
    const item = host.querySelector(`#${step.url.split("#")[1]}`)
    expect(item?.textContent).toBe(steps.howToSteps[index])
  })
})

it("renders exactly the FAQ text emitted as FAQPage JSON-LD", () => {
  const host = render(<SearchProfileFaq profile={profile} />)
  expect(host.querySelector("h2")?.textContent).toBe("자주 묻는 질문")
  const visible = Array.from(host.querySelectorAll(".search-profile-qa"), qa => ({
    question: qa.querySelector("dt")?.textContent, answer: qa.querySelector("dd")?.textContent,
  }))
  const { nodes } = buildSearchProfileJsonLd(profile, "https://x.test/p", "T")
  const faq = nodes.find(node => node["@type"] === "FAQPage") as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] }
  expect(visible).toEqual(faq.mainEntity.map(item => ({ question: item.name, answer: item.acceptedAnswer.text })))
})

it("renders no FAQ section without FAQ items", () => {
  expect(render(<SearchProfileFaq profile={{ ...profile, faq: [] }} />).innerHTML).toBe("")
})
