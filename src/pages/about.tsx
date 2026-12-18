import type { GetServerSideProps } from "next"
import { getPublication } from "src/apis/notion-client/getPosts"
import { loadPostDetail } from "src/libs/react-query/loadPostDetail"
import { errorLog } from "src/libs/utils/logger"
import { isAboutPost } from "src/libs/utils/notion/publication"
import DetailPage from "src/routes/Detail/DetailPage"

type Props = Awaited<ReturnType<typeof loadPostDetail>> | { error: "configuration" | "unavailable" }

export const getServerSideProps: GetServerSideProps<Props> = async ({ res }) => {
  res.setHeader("Cache-Control", "private, no-store")
  try {
    const { posts, aboutIds, aboutRecordMap } = await getPublication({ acceptPendingAbout: true })
    if (aboutIds.length === 0) return { notFound: true }
    if (aboutIds.length > 1) {
      errorLog("About configuration error: multiple eligible pages", { candidateIds: aboutIds })
      res.statusCode = 500
      res.setHeader("X-Robots-Tag", "noindex")
      return { props: { error: "configuration" } }
    }
    const about = posts.find(isAboutPost)
    if (about) return { props: await loadPostDetail(posts, about, aboutRecordMap) }
    errorLog("About content is pending publication", { candidateId: aboutIds[0] })
  } catch (error) {
    errorLog("Unable to render About", error)
  }
  res.statusCode = 503
  res.setHeader("X-Robots-Tag", "noindex")
  return { props: { error: "unavailable" } }
}

export default function AboutPage(props: Props) {
  if ("error" in props) return <main><h1>{props.error === "configuration" ? "About configuration error" : "About is temporarily unavailable"}</h1></main>
  return <DetailPage />
}
