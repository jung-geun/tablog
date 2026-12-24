import type { NextApiRequest, NextApiResponse } from "next"
import { getPosts } from "src/apis/notion-client/getPosts"
import { filterPosts } from "src/libs/utils/notion/filterPosts"
import { FEED_POSTS_FILTER, toFeedPost } from "src/libs/react-query/prefetchFeedPosts"
import { ABOUT_AVAILABLE_HEADER, isAboutPost } from "src/libs/utils/notion/publication"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store")
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD")
    return res.status(405).end()
  }
  try {
    const allPosts = await getPosts()
    const posts = filterPosts(allPosts, FEED_POSTS_FILTER)
    res.setHeader(ABOUT_AVAILABLE_HEADER, allPosts.some(isAboutPost) ? "1" : "0")
    if (req.method === "HEAD") return res.status(200).end()
    return res.status(200).json(posts.map(toFeedPost))
  } catch {
    return res.status(503).json({ error: "Publication metadata temporarily unavailable" })
  }
}
