import styled from "@emotion/styled"
import Link from "next/link"
import { useHasAbout } from "src/hooks/useHasAbout"
import { ABOUT_PATH } from "src/libs/utils/notion/publication"

const NavBar: React.FC = () => {
  const hasAbout = useHasAbout()
  if (!hasAbout) return null
  return (
    <StyledWrapper className="">
      <ul>
        <li><Link href={ABOUT_PATH}>About</Link></li>
      </ul>
    </StyledWrapper>
  )
}

export default NavBar

const StyledWrapper = styled.div`
  flex-shrink: 0;
  ul {
    display: flex;
    flex-direction: row;
    li {
      display: block;
      margin-left: 1rem;
      color: ${({ theme }) => theme.colors.gray11};
    }
  }
`
