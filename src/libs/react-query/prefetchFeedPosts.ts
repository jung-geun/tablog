import type { QueryClient } from "@tanstack/react-query"
import { queryKey } from "src/constants/queryKey"
import { filterPosts } from "src/libs/utils/notion"
import type { FilterPostsOptions } from "src/libs/utils/notion/filterPosts"
import type { TPost, TPosts } from "src/types"
import { isAboutPost } from "src/libs/utils/notion/publication"

// The post list rendered by the editor sidebar (FileTree), the command palette and the feed.
export const FEED_POSTS_FILTER: FilterPostsOptions = {
  acceptStatus: ["Public"],
  acceptType: ["Post", "Paper"],
}

/** List views never read these; dropping them shrinks the HTML of every page. */
export const toFeedPost = (post: TPost): TPost => {
  const slim = { ...post }
  delete slim.author
  delete slim.contentHash
  delete slim.contentModifiedTime
  return slim
}

// Seeds queryKey.posts() so the page hydrates the sidebar/palette post list.
// Client refresh keeps unchanged ISR articles' sidebars current without rebuilding their bodies.
export const prefetchFeedPosts = async (
  queryClient: QueryClient,
  allPosts: TPosts
): Promise<TPosts> => {
  const posts = filterPosts(allPosts, FEED_POSTS_FILTER)
  queryClient.setQueryData(queryKey.hasAbout(), allPosts.some(isAboutPost))
  await queryClient.prefetchQuery({
    queryKey: queryKey.posts(),
    queryFn: () => posts.map(toFeedPost),
  })
  return posts
}

