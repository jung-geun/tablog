import { useEffect, useState } from "react"
import type { BodyHit } from "src/libs/bodySearch"

const DEBOUNCE_MS = 250
const NONE: ReadonlyMap<string, string> = new Map()

const isBodyHit = (value: unknown): value is BodyHit =>
  typeof value === "object" && value !== null
  && "id" in value && typeof value.id === "string"
  && "snippet" in value && typeof value.snippet === "string"

/** Snippets by post id for posts whose body matches. Metadata search keeps working if this fails. */
export default function useBodySearch(query: string, enabled: boolean): ReadonlyMap<string, string> {
  const [result, setResult] = useState<{ query: string; hits: ReadonlyMap<string, string> }>({ query: "", hits: NONE })
  const wanted = enabled && query.trim().length >= 2 ? query.trim() : ""

  useEffect(() => {
    if (!wanted) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(wanted)}`, { signal: controller.signal })
        if (!response.ok) return
        const body: unknown = await response.json()
        if (!Array.isArray(body)) return
        setResult({ query: wanted, hits: new Map(body.filter(isBodyHit).map(hit => [hit.id, hit.snippet])) })
      } catch {
        // Aborted or offline: title, summary and tag matches are still shown.
      }
    }, DEBOUNCE_MS)
    return () => { clearTimeout(timer); controller.abort() }
  }, [wanted])

  return wanted && result.query === wanted ? result.hits : NONE
}
