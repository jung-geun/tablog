import type { GetStaticProps } from "next"
import { CONFIG } from "site.config"
import { getPosts } from "src/apis"
import { getSlugRedirect } from "src/libs/content/registry"
import { postUrl, publicDetails } from "src/libs/seo"
import { ABOUT_SLUG, isAboutPost } from "src/libs/utils/notion/publication"
import { loadPostDetail } from "src/libs/react-query/loadPostDetail"
import DetailPage from "src/routes/Detail/DetailPage"
import { extractSearchProfile } from "src/apis/seo/extractSearchProfile"

export const getStaticPaths = async () => {
  const posts = publicDetails(await getPosts())
  return {
    paths: posts.filter(post => post.slug !== ABOUT_SLUG).map(post => ({ params: { slug: post.slug } })),
    fallback: "blocking" as const,
  }
}

export const getStaticProps: GetStaticProps = async ({ params }) => {
  const slug = params?.slug
  if (typeof slug !== "string" || slug === ABOUT_SLUG) return { notFound: true, revalidate: 60 }

  const posts = await getPosts()
  const details = publicDetails(posts)
  const post = details.find(candidate => candidate.slug === slug)
  if (!post) {
    const targetSlug = await getSlugRedirect(slug)
    const target = details.find(candidate => candidate.slug === targetSlug)
    if (target && target.slug !== slug) {
      // An About alias can be revoked if the selected page changes.
      return { redirect: { destination: postUrl(target.slug), permanent: !isAboutPost(target) }, revalidate: 60 }
    }
    return { notFound: true, revalidate: 60 }
  }

  // The search profile is optional: any failure yields null and the page renders as before.
  const [detail, searchProfile] = await Promise.all([
    loadPostDetail(posts, post),
    extractSearchProfile(post).catch(() => null),
  ])
  return { props: { ...detail, searchProfile }, revalidate: CONFIG.revalidateTime }
}

export default DetailPage
