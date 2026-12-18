import type { ExtendedRecordMap } from "notion-types"
import type { ContentState, ContentSnapshot } from "./types"
import { ABOUT_SLUG, aboutCandidateIds, isAboutPost, publishAbout } from "src/libs/utils/notion/publication"

export function snapshotOf(state: ContentState): ContentSnapshot {
  const entries = Object.values(state.entries)
  const published = entries.flatMap(entry => entry.post && (!isAboutPost(entry.post) || entry.recordMap) ? [entry.post] : [])
  const aboutIds = state.aboutIds ?? aboutCandidateIds(published)
  const posts = publishAbout(published, aboutIds)
  posts.sort((a, b) => Date.parse(b.date.start_date) - Date.parse(a.date.start_date) || a.id.localeCompare(b.id))
  const recordMaps: Record<string, ExtendedRecordMap> = {}
  const redirects: Record<string, string> = {}
  const owners: Record<string, string> = {}
  for (const post of posts) owners[post.slug] = post.id.replace(/-/g, "").toLowerCase()
  const visibleIds = new Set(posts.map(post => post.id))
  for (const entry of entries) {
    if (!entry.post || !entry.recordMap || !visibleIds.has(entry.post.id)) continue
    recordMaps[entry.post.id] = entry.recordMap
    for (const slug of entry.slugHistory) {
      if (slug === ABOUT_SLUG || slug === entry.post.slug || Object.hasOwn(owners, slug)) continue
      // Reclaimed slugs never become aliases again, even after the claimant is
      // deleted. No old URL may redirect into another page's content.
      if (entries.some(other => other.id !== entry.id && other.slugHistory.includes(slug))) continue
      redirects[slug] = `/${entry.post.slug}`
    }
  }
  return { posts, aboutIds, recordMaps, redirects, revision: state.revision }
}
