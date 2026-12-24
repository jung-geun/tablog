import type { NextApiRequest, NextApiResponse } from "next"
import { getPosts } from "src/apis/notion-client/getPosts"
import { searchBodies } from "src/libs/bodySearch"
import { readPublishedBodyTexts } from "src/libs/content/registry"
import { FEED_POSTS_FILTER } from "src/libs/react-query/prefetchFeedPosts"
import { filterPosts } from "src/libs/utils/notion/filterPosts"
import { checkBodySearchRateLimit, getIpHash } from "src/libs/utils/security"
import { parseSearchQuery } from "src/routes/Search/query"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Robots-Tag", "noindex")
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET")
    return res.status(405).end()
  }
  const query = typeof req.query.q === "string" ? req.query.q.trim() : ""
  if (query.length < 2 || query.length > 200) return res.status(400).json({ error: "Query must be 2 to 200 characters" })
  try {
    if (!checkBodySearchRateLimit(getIpHash(req)).ok) {
      res.setHeader("Retry-After", "60")
      return res.status(429).json({ error: "Too many requests" })
    }
    const [posts, texts] = await Promise.all([getPosts(), readPublishedBodyTexts()])
    return res.status(200).json(searchBodies(filterPosts(posts, FEED_POSTS_FILTER), texts, parseSearchQuery(query)))
  } catch {
    return res.status(503).json({ error: "Search temporarily unavailable" })
  }
}
