/** @jest-environment node */
import type { GetServerSidePropsContext } from "next"
import { renderToStaticMarkup } from "react-dom/server"
import AboutPage, { getServerSideProps } from "src/pages/about"
import { getPublication } from "src/apis/notion-client/getPosts"
import { loadPostDetail } from "src/libs/react-query/loadPostDetail"
import { errorLog } from "src/libs/utils/logger"
import type { TPost } from "src/types"

jest.mock("src/apis/notion-client/getPosts", () => ({ getPublication: jest.fn() }))
jest.mock("src/libs/react-query/loadPostDetail", () => ({ loadPostDetail: jest.fn() }))
jest.mock("src/routes/Detail/DetailPage", () => () => null)
jest.mock("src/libs/utils/logger", () => ({ errorLog: jest.fn() }))

const about: TPost = {
  id: "profile-a", slug: "about", title: "Profile", status: ["About"], type: [],
  date: { start_date: "2025-01-01" }, createdTime: "2025-01-01", fullWidth: false,
}

function request() {
  const res = { statusCode: 200, setHeader: jest.fn() }
  return { res, context: { res } as unknown as GetServerSidePropsContext }
}

beforeEach(() => jest.clearAllMocks())

it("returns 404 when no candidate is eligible", async () => {
  jest.mocked(getPublication).mockResolvedValue({ posts: [], aboutIds: [] })
  const { res, context } = request()
  expect(await getServerSideProps(context)).toEqual({ notFound: true })
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store")
  expect(loadPostDetail).not.toHaveBeenCalled()
})

it("renders the singleton with the normal detail loader and no redirect", async () => {
  jest.mocked(getPublication).mockResolvedValue({ posts: [about], aboutIds: ["profilea"] })
  const prepared = { dehydratedState: { mutations: [], queries: [] } }
  jest.mocked(loadPostDetail).mockResolvedValue(prepared)
  const { res, context } = request()
  expect(await getServerSideProps(context)).toEqual({ props: prepared })
  expect(res.statusCode).toBe(200)
  expect(loadPostDetail).toHaveBeenCalledWith([about], about, undefined)
})

it("returns a generic 500 with diagnostics only in the server log", async () => {
  jest.mocked(getPublication).mockResolvedValue({ posts: [], aboutIds: ["profilea", "profileb"] })
  const { res, context } = request()
  expect(await getServerSideProps(context)).toEqual({ props: { error: "configuration" } })
  expect(res.statusCode).toBe(500)
  expect(res.setHeader).toHaveBeenCalledWith("X-Robots-Tag", "noindex")
  expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("multiple eligible"), { candidateIds: ["profilea", "profileb"] })
  expect(renderToStaticMarkup(<AboutPage error="configuration" />)).toBe("<main><h1>About configuration error</h1></main>")
  expect(loadPostDetail).not.toHaveBeenCalled()
})
