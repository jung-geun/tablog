import type { TPost } from "src/types"
import { matchPost, type SearchTerm } from "src/routes/Search/query"

export type BodyHit = { id: string; snippet: string }
const BEFORE = 40
const AFTER = 100

/** Posts that only match once their body is searched too, with the text around the first hit. */
export function searchBodies(posts: TPost[], texts: ReadonlyMap<string, string>, terms: SearchTerm[]): BodyHit[] {
  if (!terms.some(term => term.field === "all")) return []
  return posts.flatMap(post => {
    const text = texts.get(post.id) ?? ""
    const lower = text.toLowerCase()
    let first = -1
    for (const term of terms) {
      if (matchPost(post, [term])) continue
      const at = term.field === "all" ? lower.indexOf(term.value) : -1
      if (at < 0) return []
      if (first < 0) first = at
    }
    if (first < 0) return []
    const start = Math.max(0, first - BEFORE)
    const end = Math.min(text.length, first + AFTER)
    return [{ id: post.id, snippet: `${start ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}` }]
  })
}
