import { useQuery, skipToken } from "@tanstack/react-query"
import { useRouter } from "next/router"
import { queryKey } from "src/constants/queryKey"
import { PostDetail } from "src/types"
import { ABOUT_PATH, ABOUT_SLUG } from "src/libs/utils/notion/publication"

const usePostQuery = () => {
  const router = useRouter()
  const { slug } = router.query
  const { data } = useQuery<PostDetail>({
    queryKey: queryKey.post(router.pathname === ABOUT_PATH ? ABOUT_SLUG : `${slug}`),
    queryFn: skipToken,
    enabled: false,
  })

  return data
}

export default usePostQuery
