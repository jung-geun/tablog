import { NextPage } from "next"
import { AppProps } from "next/app"
import { ExtendedRecordMap } from "notion-types"
import { ReactElement, ReactNode } from "react"

// TODO: refactor types
export type NextPageWithLayout<PageProps = {}> = NextPage<PageProps> & {
  getLayout?: (page: ReactElement) => ReactNode
}

export type AppPropsWithLayout = AppProps & {
  Component: NextPageWithLayout
}

export type TPostStatus = "Private" | "Public" | "PublicOnDetail" | "About"
export type TPostType = "Post" | "Paper" | "Page"

export type TPost = {
  id: string
  date: { start_date: string }
  type: TPostType[]
  slug: string
  tags?: string[]
  category?: string[]
  series?: string[]
  summary?: string
  author?: {
    id: string
    name: string
    profile_photo?: string
  }[]
  title: string
  status: TPostStatus[]
  createdTime: string
  lastEditedTime?: string
  contentHash?: string
  contentModifiedTime?: string
  fullWidth: boolean
  thumbnail?: string
}

export type PostDetail = TPost & {
  recordMap: ExtendedRecordMap
}

export type TPosts = TPost[]

export type TTags = {
  [tagName: string]: number
}
export type TCategories = {
  [category: string]: number
}

export type SchemeType = "light" | "dark"

// ── Notion Database types ─────────────────────────────────────────────────────

export type TDbPropertyType =
  | "title"
  | "rich_text"
  | "select"
  | "multi_select"
  | "status"
  | "date"
  | "url"
  | "checkbox"
  | "files"
  | "number"
  | "people"

export type TDbPropertySchema = {
  id: string
  name: string
  type: TDbPropertyType
}

export type TDbIcon =
  | { type: "emoji"; emoji: string }
  | { type: "external" | "file"; url: string }

export type TDbRow = {
  id: string
  url: string
  lastEdited: string
  icon?: TDbIcon | null
  values: Record<string, unknown>
}

export type TDbView = "table" | "gallery" | "list" | "board"

export type TDbGroupOption = {
  name: string
  color: string
}

export type TDbViewProperty = {
  propertyId: string
  name: string
  visible: boolean
  width?: number | null
}

export type TDbViewMeta = {
  id: string
  type: TDbView
  name?: string | null
  properties: TDbViewProperty[] | null
}

export type TNotionDatabase = {
  id: string
  title: string
  properties: TDbPropertySchema[]
  rows: TDbRow[]
  view: TDbView
  groupBy?: string | null
  groupOptions?: TDbGroupOption[] | null
  viewProperties?: TDbViewProperty[] | null
  views?: TDbViewMeta[]
  defaultViewId?: string
}
