import type { TPost } from "src/types"
import { isAboutPost } from "src/libs/utils/notion/publication"

/**
 * Per-post "search profile": an LLM-generated, cached companion to the Notion
 * source used for SEO (meta description), AEO (direct answer, FAQ) and GEO
 * (llms.txt, .md appendix). The Notion text itself is never modified.
 *
 * This module is client-safe (no server imports): the detail page renders the
 * visible sections and MetaConfig builds JSON-LD from the same normalized data,
 * so structured data always matches what the page shows.
 */

export type SearchProfileFaq = { question: string; answer: string }
export type SearchProfileEntity = { name: string; sameAs?: string }

export type SearchProfile = {
  answer: string
  metaDescription: string
  keyPoints: string[]
  faq: SearchProfileFaq[]
  /** Present only when the post is genuinely procedural (≥ 2 steps). */
  howToSteps?: string[]
  keywords: string[]
  about: SearchProfileEntity[]
}

export const SEARCH_PROFILE_LIMITS = {
  answer: 300,
  metaDescription: 155,
  keyPoint: 140,
  keyPointsMax: 5,
  question: 150,
  faqAnswer: 400,
  faqMax: 5,
  step: 200,
  stepsMin: 2,
  stepsMax: 12,
  keyword: 40,
  keywordsMax: 8,
  entityName: 80,
  entitiesMax: 8,
  url: 300,
} as const

// Control characters (except whitespace that is collapsed anyway) never belong in metadata.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/** Trim, strip control characters and collapse all whitespace to single spaces. */
export function cleanText(value: unknown): string {
  if (typeof value !== "string") return ""
  return value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim()
}

/**
 * Clip to `max` characters (code points), preferring a sentence end, then a
 * word boundary; an ellipsis marks a cut that is not at a sentence end.
 */
export function clipText(value: string, max: number): string {
  const chars = Array.from(value)
  if (chars.length <= max) return value
  const head = chars.slice(0, max).join("")
  const sentenceEnds = [". ", "? ", "! ", "。", "다. ", "요. "]
  const sentenceEnd = Math.max(...sentenceEnds.map(mark => {
    const index = head.lastIndexOf(mark)
    return index < 0 ? -1 : index + mark.trimEnd().length
  }))
  if (sentenceEnd >= max / 2) return head.slice(0, sentenceEnd).trim()
  const bodyMax = max - 1 // room for the ellipsis
  const body = Array.from(head).slice(0, bodyMax).join("")
  const space = body.lastIndexOf(" ")
  const cut = space >= bodyMax / 2 ? body.slice(0, space) : body
  return `${cut.replace(/[\s,.;:·-]+$/, "")}…`
}

const field = (value: unknown, max: number): string => {
  const text = cleanText(value)
  return text ? clipText(text, max) : ""
}

const uniqueStrings = (values: unknown, max: number, limit: number): string[] => {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const text = field(value, max)
    const key = text.toLowerCase()
    if (!text || seen.has(key)) continue
    seen.add(key)
    result.push(text)
    if (result.length >= limit) break
  }
  return result
}

/** Only absolute http(s) URLs without credentials are accepted as `sameAs`. */
export function safeSameAs(value: unknown): string | undefined {
  const text = cleanText(value)
  if (!text || text.length > SEARCH_PROFILE_LIMITS.url) return undefined
  try {
    const url = new URL(text)
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return undefined
    return url.toString()
  } catch {
    return undefined
  }
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null

/**
 * Validate and clip untrusted LLM output. Returns null when no usable direct
 * answer exists; otherwise every list is de-duplicated, clipped and stripped of
 * empty items. Optional keys are omitted (never `undefined`) so the result is
 * safe for Next.js props serialization.
 */
export function normalizeSearchProfile(raw: unknown): SearchProfile | null {
  const input = asRecord(raw)
  if (!input) return null
  const L = SEARCH_PROFILE_LIMITS

  const answer = field(input.answer, L.answer)
  if (!answer) return null
  const metaDescription = field(input.metaDescription, L.metaDescription) || clipText(answer, L.metaDescription)

  const faq: SearchProfileFaq[] = []
  const questions = new Set<string>()
  for (const item of Array.isArray(input.faq) ? input.faq : []) {
    const entry = asRecord(item)
    if (!entry) continue
    const question = field(entry.question, L.question)
    const reply = field(entry.answer, L.faqAnswer)
    if (!question || !reply || questions.has(question.toLowerCase())) continue
    questions.add(question.toLowerCase())
    faq.push({ question, answer: reply })
    if (faq.length >= L.faqMax) break
  }

  const about: SearchProfileEntity[] = []
  const names = new Set<string>()
  for (const item of Array.isArray(input.about) ? input.about : []) {
    const entry = asRecord(item)
    const name = field(entry ? entry.name : item, L.entityName)
    if (!name || names.has(name.toLowerCase())) continue
    names.add(name.toLowerCase())
    const sameAs = entry ? safeSameAs(entry.sameAs) : undefined
    about.push(sameAs ? { name, sameAs } : { name })
    if (about.length >= L.entitiesMax) break
  }

  const steps = uniqueStrings(input.howToSteps, L.step, L.stepsMax)

  return {
    answer,
    metaDescription,
    keyPoints: uniqueStrings(input.keyPoints, L.keyPoint, L.keyPointsMax),
    faq,
    ...(steps.length >= L.stepsMin ? { howToSteps: steps } : {}),
    keywords: uniqueStrings(input.keywords, L.keyword, L.keywordsMax),
    about,
  }
}

/** Search profiles apply to articles only: never to Page type or the About page. */
export function isSearchProfileEligible(post: Pick<TPost, "type" | "status"> | undefined | null): boolean {
  if (!post) return false
  const type = post.type?.[0]
  return (type === "Post" || type === "Paper") && !isAboutPost(post as TPost)
}

/**
 * Schema.org additions for the BlogPosting node plus standalone FAQPage/HowTo
 * nodes. FAQPage and HowTo are emitted only when the corresponding content is
 * rendered visibly by the detail page (same data, same conditions).
 */
export function buildSearchProfileJsonLd(profile: SearchProfile | null | undefined, canonical: string, headline: string) {
  if (!profile) return { article: {}, nodes: [] as Record<string, unknown>[] }
  const entities = profile.about.map(entity => ({
    "@type": "Thing", name: entity.name, ...(entity.sameAs ? { sameAs: entity.sameAs } : {}),
  }))
  const article: Record<string, unknown> = {
    abstract: profile.answer,
    ...(profile.keywords.length ? { keywords: profile.keywords.join(", ") } : {}),
    ...(entities.length ? { about: entities.slice(0, 3) } : {}),
    ...(entities.length > 3 ? { mentions: entities.slice(3) } : {}),
  }
  const nodes: Record<string, unknown>[] = []
  if (profile.faq.length) {
    nodes.push({
      "@type": "FAQPage", "@id": `${canonical}#faq`, url: canonical,
      isPartOf: { "@id": `${canonical}#content` },
      mainEntity: profile.faq.map(item => ({
        "@type": "Question", name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    })
  }
  if (profile.howToSteps?.length) {
    nodes.push({
      "@type": "HowTo", "@id": `${canonical}#howto`, name: headline, url: canonical,
      description: profile.answer,
      step: profile.howToSteps.map((text, index) => ({
        "@type": "HowToStep", position: index + 1, text, url: `${canonical}#howto-step-${index + 1}`,
      })),
    })
  }
  return { article, nodes }
}

const escapeMarkdown = (value: string): string => value.replace(/[\\`*_[\]<>#|]/g, "\\$&")

export const SEARCH_PROFILE_MARKDOWN_MARKER =
  "<!-- tablog:search-profile — auto-generated from the article above; not part of the original Notion content -->"

/** Appendix for the public `.md` export; the canonical export stays an unchanged prefix. */
export function renderSearchProfileMarkdown(profile: SearchProfile | null | undefined): string {
  if (!profile) return ""
  const lines = ["---", "", SEARCH_PROFILE_MARKDOWN_MARKER, "", "## 핵심 요약 (자동 생성)", "", escapeMarkdown(profile.answer)]
  if (profile.keyPoints.length) lines.push("", ...profile.keyPoints.map(point => `- ${escapeMarkdown(point)}`))
  if (profile.howToSteps?.length) {
    lines.push("", "### 절차", "", ...profile.howToSteps.map((step, index) => `${index + 1}. ${escapeMarkdown(step)}`))
  }
  if (profile.faq.length) {
    lines.push("", "## 자주 묻는 질문 (자동 생성)")
    for (const item of profile.faq) lines.push("", `### ${escapeMarkdown(item.question)}`, "", escapeMarkdown(item.answer))
  }
  return `${lines.join("\n")}\n`
}

/** Append the profile after the canonical export, separated by a blank line (never a setext underline). */
export function appendSearchProfileMarkdown(markdown: string, profile: SearchProfile | null | undefined): string {
  const appendix = renderSearchProfileMarkdown(profile)
  if (!appendix) return markdown
  const separator = markdown.endsWith("\n\n") ? "" : markdown.endsWith("\n") ? "\n" : "\n\n"
  return `${markdown}${separator}${appendix}`
}
