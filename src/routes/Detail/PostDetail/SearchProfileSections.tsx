import styled from "@emotion/styled"
import type { SearchProfile } from "src/apis/seo/searchProfile"

const AUTO_LABEL = "자동 생성"
const AUTO_TITLE = "본문을 바탕으로 자동 생성된 내용입니다. 원문과 다를 경우 본문이 우선합니다."

/** "핵심 요약": direct answer, key points and (when procedural) steps, above the body. */
export const SearchProfileSummary: React.FC<{ profile: SearchProfile }> = ({ profile }) => (
  <StyledSummary className="search-profile-summary" aria-labelledby="search-profile-summary-title">
    <div className="search-profile-heading">
      <h2 id="search-profile-summary-title">핵심 요약</h2>
      <span className="search-profile-label" title={AUTO_TITLE}>{AUTO_LABEL}</span>
    </div>
    <p className="search-profile-answer">{profile.answer}</p>
    {profile.keyPoints.length > 0 && <ul className="search-profile-points">
      {profile.keyPoints.map(point => <li key={point}>{point}</li>)}
    </ul>}
    {profile.howToSteps && profile.howToSteps.length > 0 && <ol className="search-profile-steps" aria-label="절차">
      {profile.howToSteps.map((step, index) => <li key={step} id={`howto-step-${index + 1}`}>{step}</li>)}
    </ol>}
  </StyledSummary>
)

/** "자주 묻는 질문": the exact Q/A pairs emitted as FAQPage JSON-LD, after the body. */
export const SearchProfileFaq: React.FC<{ profile: SearchProfile }> = ({ profile }) => {
  if (!profile.faq.length) return null
  return <StyledFaq className="search-profile-faq" aria-labelledby="search-profile-faq-title">
    <div className="search-profile-heading">
      <h2 id="search-profile-faq-title">자주 묻는 질문</h2>
      <span className="search-profile-label" title={AUTO_TITLE}>{AUTO_LABEL}</span>
    </div>
    <dl>
      {profile.faq.map(item => <div key={item.question} className="search-profile-qa">
        <dt>{item.question}</dt>
        <dd>{item.answer}</dd>
      </div>)}
    </dl>
  </StyledFaq>
}

const heading = `
  .search-profile-heading { display: flex; align-items: baseline; gap: 8px; margin: 0 0 8px; }
  .search-profile-heading h2 { margin: 0; padding: 0; border: 0; font-family: var(--font-ui, inherit); font-size: 12px; font-weight: 600; letter-spacing: 0.02em; text-transform: none; }
`

const StyledSummary = styled.section`
  ${heading}
  margin: 0 0 24px;
  padding: 12px 14px;
  border: 1px solid ${({ theme }) => theme.colors.editor.line};
  border-left: 2px solid ${({ theme }) => theme.colors.editor.accent};
  background: ${({ theme }) => theme.colors.editor.bg2};
  font-size: 14px;
  line-height: 1.7;
  color: ${({ theme }) => theme.colors.editor.fg};
  .search-profile-heading h2 { color: ${({ theme }) => theme.colors.editor.fg2}; }
  .search-profile-label { font-family: var(--font-ui, inherit); font-size: 11px; color: ${({ theme }) => theme.colors.editor.fg3}; }
  .search-profile-answer { margin: 0; }
  .search-profile-points, .search-profile-steps { margin: 8px 0 0; padding-left: 20px; color: ${({ theme }) => theme.colors.editor.fg2}; }
  .search-profile-points li + li, .search-profile-steps li + li { margin-top: 2px; }
`

const StyledFaq = styled.section`
  ${heading}
  margin: 32px 0 0;
  padding-top: 16px;
  border-top: 1px solid ${({ theme }) => theme.colors.editor.line};
  font-size: 14px;
  line-height: 1.7;
  .search-profile-heading h2 { color: ${({ theme }) => theme.colors.editor.fg}; font-size: 13px; }
  .search-profile-label { font-family: var(--font-ui, inherit); font-size: 11px; color: ${({ theme }) => theme.colors.editor.fg3}; }
  dl { margin: 0; }
  .search-profile-qa { padding: 8px 0; }
  .search-profile-qa + .search-profile-qa { border-top: 1px dashed ${({ theme }) => theme.colors.editor.line}; }
  dt { font-weight: 600; color: ${({ theme }) => theme.colors.editor.fg}; }
  dd { margin: 4px 0 0; color: ${({ theme }) => theme.colors.editor.fg2}; }
`
