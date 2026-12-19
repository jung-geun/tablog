import useMermaidEffect from "./hooks/useMermaidEffect"
import PostDetail from "./PostDetail"
import styled from "@emotion/styled"
import usePostQuery from "src/hooks/usePostQuery"

import type { SearchProfile } from "src/apis/seo/searchProfile"

type Props = { searchProfile?: SearchProfile | null }

const Detail: React.FC<Props> = ({ searchProfile = null }) => {
  const data = usePostQuery()
  useMermaidEffect()

  if (!data) return null
  return (
    <StyledWrapper data-type={data.type}>
      <PostDetail searchProfile={searchProfile} />
    </StyledWrapper>
  )
}

export default Detail

const StyledWrapper = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;

  /** Reference: https://github.com/chriskempson/tomorrow-theme **/
  code[class*="language-mermaid"],
  pre[class*="language-mermaid"] {
    background-color: ${({ theme }) => theme.colors.gray5};
  }
`
