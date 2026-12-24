import type { ExtendedRecordMap } from "notion-types"
import type { TPosts } from "src/types"
import { readCachedContent } from "./storage"
import { snapshotOf } from "./snapshot"
import { articlePlainText } from "src/libs/utils/notion/articlePlainText"
import { ABOUT_SLUG, isAboutPost } from "src/libs/utils/notion/publication"

export async function readPublicationSnapshot(includePendingAbout = false) {
  const state = await readCachedContent()
  if (!state || (!state.initialized && !(includePendingAbout && state.aboutIds !== undefined))) return null
  const { recordMaps, posts, ...snapshot } = snapshotOf(state)
  const about = posts.find(isAboutPost)
  // The state is shared between requests, so hand out copies of what callers use.
  return {
    ...snapshot,
    posts: structuredClone(posts),
    recordMaps: about && recordMaps[about.id] ? { [about.id]: structuredClone(recordMaps[about.id]) } : {},
    initialized: state.initialized,
  }
}

// null is a cold registry, not an empty public site. Once initialized, [] is
// authoritative and must never trigger a live fallback that resurrects drafts.
export async function readContentSnapshot(): Promise<TPosts | null> {
  return (await readPublicationSnapshot())?.posts ?? null
}
export async function readContentRecordMap(pageId: string): Promise<ExtendedRecordMap | null> {
  const recordMap = await findRecordMap(pageId)
  return recordMap && structuredClone(recordMap)
}
async function findRecordMap(pageId: string): Promise<ExtendedRecordMap | null> {
  const state = await readCachedContent()
  if (!state) return null
  const id = pageId.replace(/-/g, "").toLowerCase()
  const entry = state.entries[id]
  if (!entry?.post || !entry.recordMap) return null
  if (isAboutPost(entry.post)) {
    return state.aboutIds?.length === 1 && state.aboutIds[0] === id ? entry.recordMap : null
  }
  return !state.initialized || entry.post.slug === ABOUT_SLUG || state.aboutIds?.includes(id) ? null : entry.recordMap
}
const bodyTexts = new WeakMap<object, Map<string, string>>()

/** Plain article text by post id, extracted once per loaded state. */
export async function readPublishedBodyTexts(): Promise<Map<string, string>> {
  const state = await readCachedContent()
  if (!state?.initialized) return new Map()
  const known = bodyTexts.get(state)
  if (known) return known
  const { posts, recordMaps } = snapshotOf(state)
  const texts = new Map<string, string>()
  for (const post of posts) {
    const recordMap = recordMaps[post.id]
    if (recordMap) texts.set(post.id, articlePlainText(recordMap, post.id).replace(/\s+/g, " "))
  }
  bodyTexts.set(state, texts)
  return texts
}
export async function getSlugRedirect(slug: string): Promise<string | null> {
  const state = await readCachedContent()
  if (!state?.initialized) return null
  const redirects = snapshotOf(state).redirects
  return Object.hasOwn(redirects, slug) ? redirects[slug].slice(1) : null
}
