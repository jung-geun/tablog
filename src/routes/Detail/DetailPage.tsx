import Detail from "src/routes/Detail"
import { CONFIG } from "site.config"
import type { NextPageWithLayout } from "src/types"
import CustomError from "src/routes/Error"
import MetaConfig from "src/components/MetaConfig"
import { markdownUrl, modifiedDate, postUrl, publishedDate, summaryText } from "src/libs/seo"
import { customMapImageUrl } from "src/libs/utils/notion/customMapImageUrl"
import usePostQuery from "src/hooks/usePostQuery"
import useTrackVisit from "src/hooks/useTrackVisit"
import useArticleAnalytics from "src/hooks/useArticleAnalytics"
import { isAboutPost } from "src/libs/utils/notion/publication"
import { getArticleExcerpt } from "src/libs/utils/notion/articleSummary"
import { isSearchProfileEligible } from "src/apis/seo/searchProfile"
import type { SearchProfile } from "src/apis/seo/searchProfile"

export type DetailPageProps = { searchProfile?: SearchProfile | null }

const DetailPage: NextPageWithLayout<DetailPageProps> = ({ searchProfile: rawProfile }) => {
  const post = usePostQuery()
  useTrackVisit(post)
  useArticleAnalytics(post)
  if (!post) return <CustomError statusCode={null} />
  const searchProfile = rawProfile && isSearchProfileEligible(post) ? rawProfile : null
  const authorSummary = summaryText(post.summary).trim()

  let image: string | undefined
  if (post.thumbnail) {
    try {
      const thumbnail = new URL(post.thumbnail, CONFIG.link)
      if (thumbnail.protocol === "https:" || thumbnail.protocol === "http:") {
        const notionImage = /(^|\.)(notion\.so|notion\.com|notion-static\.com|amazonaws\.com)$/i.test(thumbnail.hostname)
        image = notionImage || post.thumbnail.startsWith("/images/")
          ? customMapImageUrl(post.thumbnail, undefined, { pageId: post.id, property: "thumbnail" })
          : thumbnail.toString()
      }
    } catch {
      // Invalid thumbnails use MetaConfig's generated PNG fallback.
    }
  }

  const meta = {
    title: post.title,
    date: publishedDate(post),
    modifiedDate: modifiedDate(post),
    authors: post.author?.map((author) => author.name.trim()).filter(Boolean),
    image,
    // Notion Summary wins; the generated description only replaces the body excerpt.
    description: authorSummary || searchProfile?.metaDescription || getArticleExcerpt(post.recordMap, post.id),
    type: isAboutPost(post) ? "Page" : post.type[0],
    url: postUrl(post.slug),
    alternateMarkdownUrl: markdownUrl(post.slug),
    searchProfile,
  }

  return (
    <>
      <MetaConfig {...meta} />
      <Detail searchProfile={searchProfile} />
    </>
  )
}

DetailPage.getLayout = (page) => {
  return <>{page}</>
}

export default DetailPage
