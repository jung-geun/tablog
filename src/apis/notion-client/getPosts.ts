import { CONFIG } from "site.config"
import type { TPosts } from "src/types"
import type { ExtendedRecordMap } from "notion-types"
import { isFullPage } from "@notionhq/client"
import { getOfficialNotionClient } from "./notionClient"
import { cacheStore, keys } from "src/libs/cache"
import { readPublicationSnapshot } from "src/libs/content/registry"
import { normalizeNotionPost, selectPublicPosts } from "./postModel"
import { aboutCandidateIds, isAboutPost, isPublicPost, publishAbout } from "src/libs/utils/notion/publication"

const POSTS_TTL_MS = Math.floor((CONFIG.revalidateTime / 2) * 1000)

// Public page ID → slug index. The durable publication snapshot is authoritative;
// the TTL cache is used only before the first successful synchronization.
export type TPageIndex = Record<string, string>

const buildPageIndex = (posts: TPosts): TPageIndex => {
  const idx: TPageIndex = {}
  for (const p of posts) {
    if (p.id && p.slug) idx[p.id.replace(/-/g, "").toLowerCase()] = p.slug
  }
  return idx
}

const writePageIndex = async (dataSourceId: string, posts: TPosts) => {
  await cacheStore.set(keys.pageIndex(dataSourceId), buildPageIndex(posts), POSTS_TTL_MS)
}

export const getPageIndex = async (): Promise<TPageIndex> => buildPageIndex(await getPosts())

type Publication = { posts: TPosts; aboutIds: string[]; aboutRecordMap?: ExtendedRecordMap }

export const getPublication = async (options?: { bypassCache?: boolean; acceptPendingAbout?: boolean }): Promise<Publication> => {
  const dataSourceId = process.env.NOTION_DATASOURCE_ID
  if (!dataSourceId) {
    if (process.env.NEXT_PHASE === "phase-production-build") return { posts: [], aboutIds: [] }
    throw new Error("NOTION_DATASOURCE_ID is required")
  }

  const snapshot = options?.bypassCache ? null : await readPublicationSnapshot(true)
  const publishedAbout = snapshot?.posts.find(isAboutPost)
  const aboutRecordMap = publishedAbout && snapshot?.recordMaps[publishedAbout.id]
  if (snapshot && (snapshot.initialized || options?.acceptPendingAbout)) {
    return { posts: selectPublicPosts(snapshot.posts), aboutIds: snapshot.aboutIds, aboutRecordMap }
  }

  const fetchCandidates = async () => (await fetchNotionPosts()).filter(post => isPublicPost(post))
  const candidates = options?.bypassCache
    ? await fetchCandidates()
    : await cacheStore.getOrSet(keys.posts(dataSourceId), POSTS_TTL_MS, fetchCandidates)

  if (options?.bypassCache) await cacheStore.set(keys.posts(dataSourceId), candidates, POSTS_TTL_MS)
  const aboutIds = snapshot?.aboutIds ?? aboutCandidateIds(candidates)
  const live = selectPublicPosts(candidates)
  const posts = snapshot ? publishAbout([
    ...live.filter(post => !isAboutPost(post)),
    ...(publishedAbout ? [publishedAbout] : []),
  ], aboutIds) : live
  await writePageIndex(dataSourceId, posts)
  return { posts, aboutIds, aboutRecordMap }
}

export const getPosts = async (options?: { bypassCache?: boolean }): Promise<TPosts> =>
  (await getPublication(options)).posts

export async function fetchNotionPosts(options?: { editedSince?: string }): Promise<TPosts> {
  const dataSourceId = process.env.NOTION_DATASOURCE_ID
  if (!dataSourceId) throw new Error("NOTION_DATASOURCE_ID is required")
  const notion = getOfficialNotionClient()
  const posts: TPosts = []
  let cursor: string | undefined

  do {
    // SDK retries rate limits and transient failures. Never turn an incomplete
    // query or unavailable upstream into a successful empty publication list.
    const response = await notion.dataSources.query({
      data_source_id: dataSourceId,
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
      ...(options?.editedSince ? {
        filter: { timestamp: "last_edited_time" as const, last_edited_time: { on_or_after: options.editedSince } },
      } : {}),
    })

    for (const page of response.results) {
      if (!isFullPage(page)) throw new Error("Notion returned incomplete page metadata")
      posts.push(normalizeNotionPost(page))
    }
    if (response.has_more && !response.next_cursor) throw new Error("Notion returned an incomplete pagination cursor")
    cursor = response.has_more ? response.next_cursor ?? undefined : undefined
  } while (cursor)

  return posts
}
