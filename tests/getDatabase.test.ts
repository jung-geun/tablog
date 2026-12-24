/**
 * @jest-environment node
 */

// Mock cacheStore so tests don't write files
jest.mock("src/libs/cache", () => ({
  cacheStore: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    getOrSet: jest.fn().mockImplementation((_key: string, _ttl: number, fetcher: () => Promise<any>) => fetcher()),
    invalidate: jest.fn(),
    clear: jest.fn(),
  },
  keys: {
    posts: (id: string) => `posts:${id}`,
    recordMap: (id: string, le: string) => `recordMap:${id}:${le}`,
    database: (id: string, le: string) => `database:${id}:${le}`,
  },
}))

jest.mock("src/apis/notion-client/notionClient", () => ({
  getOfficialNotionClient: jest.fn(),
}))

import * as cache from "src/libs/cache"
import { getDatabase } from "src/apis/notion-client/getDatabase"
import { getOfficialNotionClient } from "src/apis/notion-client/notionClient"
const defaultDbMeta = {
  last_edited_time: "2026-01-01T00:00:00.000Z",
  title: [{ plain_text: "Test DB" }],
  data_sources: [{ id: "ds-1", name: "default" }],
}

const mockNotion = {
  databases: {
    retrieve: jest.fn().mockResolvedValue(defaultDbMeta),
  },
  dataSources: {
    query: jest.fn(),
    retrieve: jest.fn().mockResolvedValue(null),
  },
  views: { list: jest.fn(), retrieve: jest.fn() },
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(getOfficialNotionClient as jest.Mock).mockReturnValue(mockNotion)
  mockNotion.databases.retrieve.mockResolvedValue(defaultDbMeta)
  mockNotion.dataSources.retrieve.mockResolvedValue(null)
  mockNotion.views.list.mockReset().mockResolvedValue({ results: [] })
  mockNotion.views.retrieve.mockReset()
})

describe("getDatabase publication boundaries", () => {
  const row = (id: string, properties: Record<string, unknown>) => ({ id, last_edited_time: "", properties })
  const title = (text: string) => ({ type: "title", title: [{ plain_text: text }] })

  afterEach(() => { delete process.env.NOTION_DATASOURCE_ID })

  it("queries with the view's filter and sorts, and drops hidden property values", async () => {
    const filter = { property: "Show", checkbox: { equals: true } }
    const sorts = [{ property: "Name", direction: "ascending" }]
    mockNotion.views.list.mockResolvedValue({ results: [{ id: "v1" }, { id: "v2" }] })
    mockNotion.views.retrieve.mockImplementation(async ({ view_id }: { view_id: string }) => view_id === "v1"
      ? { type: "table", filter, sorts, configuration: { properties: [
          { property_id: "Name", property_name: "Name", visible: true },
          { property_id: "Memo", property_name: "Memo", visible: false },
        ] } }
      : { type: "list", filter: null })
    mockNotion.dataSources.query.mockResolvedValue({ results: [
      row("r1", { Name: title("A"), Memo: { type: "rich_text", rich_text: [{ plain_text: "secret" }] } }),
    ] })
    const db = await getDatabase("id")
    expect(mockNotion.dataSources.query).toHaveBeenCalledWith(expect.objectContaining({ filter, sorts }))
    expect(db!.rows[0].values).toEqual({ Name: "A" })
    expect(db!.views!.map(view => view.id)).toEqual(["v1"])
  })

  it("shows no rows when the view, and therefore its filter, cannot be read", async () => {
    jest.spyOn(console, "error").mockImplementationOnce(() => undefined)
    mockNotion.views.list.mockRejectedValue(new Error("rate limited"))
    expect(await getDatabase("id")).toBeNull()
    expect(mockNotion.dataSources.query).not.toHaveBeenCalled()
  })

  it("never lists drafts from the blog's own data source", async () => {
    process.env.NOTION_DATASOURCE_ID = "ds1"
    mockNotion.dataSources.query.mockResolvedValue({ results: [row("draft", { Name: title("Draft") })] })
    expect((await getDatabase("id"))!.rows).toHaveLength(0)
  })
})

describe("getDatabase", () => {
  it("returns null when databases.retrieve throws", async () => {
    mockNotion.databases.retrieve.mockRejectedValue(new Error("not found"))
    const result = await getDatabase("bad-id")
    expect(result).toBeNull()
  })

  it("renders empty shell when data_sources is empty and no fallback given", async () => {
    // v1.11+: linked DB block path. When databases.retrieve returns empty
    // data_sources and the caller didn't supply fallbackDataSourceId,
    // render a visible empty shell instead of returning null so the block
    // remains in the DOM with its title.
    mockNotion.databases.retrieve.mockResolvedValue({
      ...defaultDbMeta,
      data_sources: [],
    })
    const result = await getDatabase("no-ds-id")
    expect(result).not.toBeNull()
    expect(result!.id).toBe("no-ds-id")
    expect(result!.title).toBe("Test DB")
    expect(result!.rows).toHaveLength(0)
    expect(result!.properties).toHaveLength(0)
    expect(result!.view).toBe("table")
  })

  it("uses fallbackDataSourceId when data_sources is empty (linked block path)", async () => {
    mockNotion.databases.retrieve.mockResolvedValue({
      ...defaultDbMeta,
      data_sources: [],
    })
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "row-1",
          last_edited_time: "",
          properties: { Name: { type: "title", title: [{ plain_text: "Linked Row" }] } },
        },
      ],
    })
    const result = await getDatabase("linked-id", undefined, {
      fallbackDataSourceId: "ds-source",
    })
    expect(result).not.toBeNull()
    expect(result!.rows).toHaveLength(1)
    expect(result!.rows[0].values["Name"]).toBe("Linked Row")
    expect(mockNotion.dataSources.query).toHaveBeenCalledWith(
      expect.objectContaining({ data_source_id: "ds-source" })
    )
  })

  it("returns TNotionDatabase with correct shape", async () => {
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "row-1",
          last_edited_time: "2026-01-01T00:00:00.000Z",
          properties: {
            Name: {
              type: "title",
              title: [{ plain_text: "Test Post" }],
            },
            Tags: {
              type: "multi_select",
              multi_select: [{ name: "TypeScript" }, { name: "React" }],
            },
          },
        },
      ],
    })

    const db = await getDatabase("db-id")
    expect(db).not.toBeNull()
    expect(db!.rows).toHaveLength(1)
    expect(db!.rows[0].values["Name"]).toBe("Test Post")
    expect(db!.rows[0].values["Tags"]).toEqual(["TypeScript", "React"])
    expect(db!.title).toBe("Test DB")
  })

  it("paginates dataSources.query using start_cursor", async () => {
    const firstPage = Array.from({ length: 100 }, (_, i) => ({
      id: `row-${i}`,
      last_edited_time: "2026-01-01T00:00:00.000Z",
      properties: { Name: { type: "title", title: [{ plain_text: `Page1-${i + 1}` }] } },
    }))
    const secondPageRow = {
      id: "page2-row",
      last_edited_time: "2026-01-01T00:00:00.000Z",
      properties: { Name: { type: "title", title: [{ plain_text: "Page2-1" }] } },
    }

    mockNotion.dataSources.query
      .mockResolvedValueOnce({
        results: firstPage,
        has_more: true,
        next_cursor: "cursor-2",
      })
      .mockResolvedValueOnce({
        results: [secondPageRow],
        has_more: false,
        next_cursor: null,
      })

    const db = await getDatabase("db-id")

    expect(mockNotion.dataSources.query).toHaveBeenCalledTimes(2)
    expect(mockNotion.dataSources.query).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ data_source_id: "ds-1", page_size: 100, start_cursor: undefined })
    )
    expect(mockNotion.dataSources.query).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ data_source_id: "ds-1", page_size: 100, start_cursor: "cursor-2" })
    )

    expect(db).not.toBeNull()
    expect(db!.rows).toHaveLength(101)
    expect(db!.rows[100].values["Name"]).toBe("Page2-1")
  })

  it("uses cache key including both databaseId and dataSourceId", async () => {
    mockNotion.dataSources.query.mockResolvedValue({ results: [], has_more: false, next_cursor: null })
    await getDatabase("db-id")

    expect(cache.cacheStore.getOrSet).toHaveBeenCalledWith(
      `database:db-id:ds-1:${defaultDbMeta.last_edited_time}`,
      30 * 60 * 1000,
      expect.any(Function)
    )
  })


  it("defaults view to table when no groupable property exists", async () => {
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "r1",
          last_edited_time: "",
          properties: { Name: { type: "title", title: [{ plain_text: "A" }] } },
        },
      ],
    })
    const db = await getDatabase("id")
    expect(db!.view).toBe("table")
    expect(db!.groupBy).toBeNull()
  })

  it("does not auto-promote to board view when a select property exists (v1.9.2 default = table)", async () => {
    // v1.9.2 removed the 'auto board if any groupable property' shortcut —
    // official Notion API does not expose view_type for child_database, so
    // the default has to be 'table' (the most common authored layout).
    // groupBy is still detected so consumers like Board view can use it
    // when an explicit view_type='board' is provided upstream.
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "r1",
          last_edited_time: "",
          properties: {
            Name: { type: "title", title: [{ plain_text: "Python" }] },
            Tag: { type: "select", select: { name: "주로 사용해요" } },
          },
        },
      ],
    })
    const db = await getDatabase("id")
    expect(db!.view).toBe("table")
    expect(db!.groupBy).toBe("Tag")
  })

  it("prefers status over select for groupBy", async () => {
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "r1",
          last_edited_time: "",
          properties: {
            Name: { type: "title", title: [{ plain_text: "A" }] },
            Category: { type: "select", select: { name: "x" } },
            State: { type: "status", status: { name: "Done" } },
          },
        },
      ],
    })
    const db = await getDatabase("id")
    expect(db!.groupBy).toBe("State")
  })

  it("extracts page icon (emoji and external)", async () => {
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "r1",
          last_edited_time: "",
          icon: { type: "emoji", emoji: "🐍" },
          properties: { Name: { type: "title", title: [{ plain_text: "Python" }] } },
        },
        {
          id: "r2",
          last_edited_time: "",
          icon: { type: "external", external: { url: "https://example.com/i.png" } },
          properties: { Name: { type: "title", title: [{ plain_text: "X" }] } },
        },
      ],
    })
    const db = await getDatabase("id")
    expect(db!.rows[0].icon).toEqual({ type: "emoji", emoji: "🐍" })
    expect(db!.rows[1].icon).toEqual({ type: "external", url: "https://example.com/i.png" })
  })

  it("blockFormat view_type overrides auto-detection", async () => {
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "r1",
          last_edited_time: "",
          properties: {
            Name: { type: "title", title: [{ plain_text: "A" }] },
            Tag: { type: "select", select: { name: "x" } },
          },
        },
      ],
    })
    const db = await getDatabase("id", { view_type: "gallery" })
    expect(db!.view).toBe("gallery")
  })

  it("normalizes empty rows correctly", async () => {
    mockNotion.dataSources.query.mockResolvedValue({ results: [] })
    const db = await getDatabase("empty-db")
    expect(db!.rows).toHaveLength(0)
    expect(db!.properties).toHaveLength(0)
  })

  it("extracts groupOptions order/colors from data source schema", async () => {
    mockNotion.dataSources.retrieve.mockResolvedValue({
      properties: {
        Name: { id: "title", type: "title" },
        Tag: {
          id: "abc",
          type: "select",
          select: {
            options: [
              { id: "1", name: "주로 사용해요", color: "green" },
              { id: "2", name: "사용할 줄 알아요", color: "yellow" },
              { id: "3", name: "보고 이해할 수 있어요", color: "orange" },
            ],
          },
        },
      },
    })
    mockNotion.dataSources.query.mockResolvedValue({
      results: [
        {
          id: "r1",
          last_edited_time: "",
          properties: {
            Name: { type: "title", title: [{ plain_text: "python" }] },
            Tag: { type: "select", select: { name: "주로 사용해요" } },
          },
        },
      ],
    })
    const db = await getDatabase("id")
    expect(db!.groupBy).toBe("Tag")
    expect(db!.groupOptions).toEqual([
      { name: "주로 사용해요", color: "green" },
      { name: "사용할 줄 알아요", color: "yellow" },
      { name: "보고 이해할 수 있어요", color: "orange" },
    ])
  })
})
