import { dehydrate } from "@tanstack/react-query"
import type { ExtendedRecordMap } from "notion-types"
import { getRecordMap, getRecordMapDatabases } from "src/apis"
import { queryKey } from "src/constants/queryKey"
import { readContentRecordMap } from "src/libs/content/registry"
import { publicDetails } from "src/libs/seo"
import { optimizeRecordMap } from "src/libs/utils/notion"
import type { TPost, TPosts } from "src/types"
import { createServerQueryClient } from "."
import { prefetchFeedPosts } from "./prefetchFeedPosts"

export async function loadPostDetail(posts: TPosts, post: TPost, storedBody?: ExtendedRecordMap) {
  const client = createServerQueryClient()
  await prefetchFeedPosts(client, posts)
  const details = publicDetails(posts)
  client.setQueryData(queryKey.publicPageLinks(), details.map(({ id, slug }) => ({ id, slug })))

  const raw = storedBody ?? await readContentRecordMap(post.id)
    ?? await getRecordMap(post.id, details, { lastEditedTime: post.lastEditedTime })
  const recordMap = raw && optimizeRecordMap(raw)
  if (!recordMap) throw new Error(`Missing or invalid record map for ${post.slug}`)
  for (const [id, database] of await getRecordMapDatabases(recordMap)) {
    client.setQueryData(queryKey.database(id), database)
  }
  client.setQueryData(queryKey.post(post.slug), { ...post, recordMap })
  return { dehydratedState: dehydrate(client) }
}
