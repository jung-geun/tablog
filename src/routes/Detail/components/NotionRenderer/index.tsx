import dynamic from "next/dynamic"
import Image from "next/image"
import Link from "next/link"
import { useRouter } from "next/router"
import { ExtendedRecordMap, Block } from "notion-types"
import useScheme from "src/hooks/useScheme"
import DatabasePlaceholder from "src/components/DatabasePlaceholder"
import NotionDatabase from "src/components/NotionDatabase"
import { useDatabaseQuery } from "src/hooks/useDatabasesQuery"
import { useListItemColorEffect } from "./useListItemColorEffect"
import { SafeBlock } from "./SafeBlock"
import { useEffect, useMemo, useCallback } from "react"
import { createProxyRequestUrl } from "src/libs/utils/image/proxyUtils"
import { customMapImageUrl } from "src/libs/utils/notion/customMapImageUrl"
import { unwrapBlock } from "src/libs/utils/notion/unwrapBlock"
import { normalizeInlineMath } from "src/libs/utils/notion/inlineMath"
import {
  buildIdToSlug,
  rewriteRecordMapInternalLinks,
} from "src/libs/utils/notion/rewriteInternalLinks"
import usePostsQuery from "src/hooks/usePostsQuery"
import { optimizedImageUrl } from "src/libs/utils/image/optimizedImageUrl"
import { NotionRenderer as CoreNotionRenderer } from "react-notion-x"
import { ArticleCode, ArticleEquation, ManualArticleAds } from "./ManualArticleAds"
import ArticleFlow from "src/components/ArticleFlow"
import { normalizeArticleHeadings } from "./headings"
import { createPreviewPageLink } from "./PageLink"
import { normalizeStandalonePageLinks } from "./standalonePageLinks"

// core styles shared by all of react-notion-x (required)
import "react-notion-x/src/styles.css"

// used for code syntax highlighting (optional)
import "prismjs/themes/prism-tomorrow.css"

// used for rendering equations (optional)

import "katex/dist/katex.min.css"
import { FC } from "react"
import styled from "@emotion/styled"


// Keep the article core, code text and KaTeX output synchronous on server and
// client; only browser-dependent media/modal widgets below are client-only.


// react-notion-x 의 components.Collection 슬롯을 우리 DB 렌더러로 교체.
// react-notion-x 가 본인 트리 안에서 직접 렌더하므로, portal 기반 sibling 인젝션이
// 야기하던 insertBefore/removeChild race 가 원천 차단된다.
const Collection: FC<{ block: Block }> = ({ block }) => {
  const format = block.format
  const databaseId = format && "database_id" in format && typeof format.database_id === "string"
    ? format.database_id
    : block.id
  const properties = block.properties
  const title = properties && "title" in properties && Array.isArray(properties.title)
    ? properties.title.map((segment: unknown) => Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : "").join("")
    : "데이터베이스"
  return <DatabaseBlockRenderer databaseId={databaseId} title={title} />
}
const Pdf = dynamic(
  () => import("react-notion-x/build/third-party/pdf").then((m) => m.Pdf),
  {
    ssr: false,
  }
)
const Modal = dynamic(
  () => import("react-notion-x/build/third-party/modal").then((m) => m.Modal),
  {
    ssr: false,
  }
)

const mapImageUrlWrapper = (url: string | undefined, block: Block) => {
  if (!url) return ""
  const mapped = customMapImageUrl(url, block, { source: 'recordMap' })
  return block.type === "image" ? optimizedImageUrl(url, mapped) : mapped
}

type Props = {
  recordMap: ExtendedRecordMap | null
  manualAds?: boolean
}

// collection_view_page 블록(non-root)을 collection_view 로 변환한다.
// react-notion-x 는 collection_view_page 를 level > 0 에서 PageLink 로 렌더하고
// components.Collection 을 호출하지 않는다. collection_view 로 변환하면
// case "collection_view": 경로로 우리 Collection 컴포넌트가 직접 호출된다.
function normalizeForCollection(rm: ExtendedRecordMap | null): ExtendedRecordMap | null {
  if (!rm) return null
  let changed = false
  const newBlock: ExtendedRecordMap["block"] = {}
  const rootId = Object.keys(rm.block)[0]

  for (const [id, boxed] of Object.entries(rm.block)) {
    if (!boxed) { newBlock[id] = boxed; continue }
    const block = unwrapBlock(boxed)
    if (block?.type === "collection_view_page" && id !== rootId) {
      changed = true
      const value = boxed.value
      const normalized: Block = { ...block, type: "collection_view", properties: { source: [], ...block.properties }, format: undefined }
      newBlock[id] = "value" in value && "role" in value
        ? { ...boxed, value: { ...value, value: normalized } }
        : { ...boxed, value: normalized }
    } else {
      newBlock[id] = boxed
    }
  }

  return changed ? { ...rm, block: newBlock } : rm
}

// Renders a single database block: fetches from React Query cache; falls back to placeholder.
const DatabaseBlockRenderer: FC<{ databaseId: string; title: string }> = ({ databaseId, title }) => {
  const database = useDatabaseQuery(databaseId)
  if (database) return <NotionDatabase database={database} />
  return <DatabasePlaceholder databaseId={databaseId} title={title} />
}

const NotionRenderer: FC<Props> = ({ recordMap, manualAds = false }) => {
  const [scheme] = useScheme()
  const allPosts = usePostsQuery()

  // Pre-built id → slug map of every post in this blog DB.
  const idToSlug = useMemo(() => buildIdToSlug(allPosts), [allPosts])
  const standaloneLinks = useMemo(
    () => normalizeStandalonePageLinks(recordMap, allPosts, idToSlug),
    [recordMap, allPosts, idToSlug]
  )
  const PageLink = useMemo(
    () => createPreviewPageLink(allPosts, idToSlug, standaloneLinks.targets),
    [allPosts, idToSlug, standaloneLinks.targets]
  )

  // Pre-rewrite the recordMap so any inline notion.so link that points to a
  // sibling post becomes /{slug} BEFORE react-notion-x renders it. This avoids
  // post-render DOM mutation; the rendered <a> already has the correct href.
  const internalRecordMap = useMemo(
    () => rewriteRecordMapInternalLinks(standaloneLinks.recordMap, idToSlug),
    [standaloneLinks.recordMap, idToSlug]
  )
  const renderedRecordMap = useMemo(
    () => normalizeInlineMath(normalizeArticleHeadings(normalizeForCollection(internalRecordMap))),
    [internalRecordMap]
  )

  const mapPageUrl = useCallback((pageId: string) => {
    const id = pageId.replace(/-/g, "").toLowerCase()
    const slug = idToSlug.get(standaloneLinks.targets.get(id) ?? id)
    return slug ? `/${slug}` : "https://www.notion.so/" + pageId.replace(/-/g, "")
  }, [idToSlug, standaloneLinks.targets])

  const router = useRouter()

  // The rewritten recordMap gives every internal link an `/slug` href. Some
  // react-notion-x renderers still emit `target="_blank" rel="noopener"`, which
  // would open the internal slug in a *browser* tab instead of the in-app
  // EditorChrome tab. Intercept on the capture phase so we beat any default
  // navigation, and route internal hrefs through the SPA.
  //
  // Capture also covers links inside lazily mounted interactive blocks.
  useEffect(() => {
    if (typeof window === 'undefined') return

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return
      if (e.button !== 0) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement | null)?.closest('a') as HTMLAnchorElement | null
      if (!a) return
      if (!a.closest('.notion-page')) return
      const href = a.getAttribute('href')
      if (!href) return
      if (!href.startsWith('/') || href.startsWith('//')) return
      e.preventDefault()
      e.stopPropagation()
      router.push(href)
    }
    document.addEventListener('click', onClick, { capture: true })
    return () => document.removeEventListener('click', onClick, { capture: true })
  }, [router])

  // Log all blocks in the current page (dev/test only)
  useEffect(() => {
    if (!recordMap) return

    const blocks = Object.entries(recordMap.block)
    const totalBlocks = blocks.length

    // Count blocks by type
    const typeStats: Record<string, number> = {}
    const specialBlocks: Array<{ id: string; type: string; info?: string }> = []

    blocks.forEach(([blockId, blockData]) => {
      const type = unwrapBlock(blockData)?.type ?? 'unknown'
      typeStats[type] = (typeStats[type] ?? 0) + 1

      // Track special blocks
      if (['collection_view_page', 'collection_view', 'image', 'video', 'audio', 'pdf', 'file', 'equation'].includes(type)) {
        specialBlocks.push({ id: blockId, type })
      }
    })

    if (process.env.NODE_ENV !== 'production') {
      console.group('📋 [Page Blocks]')
      console.log(`Total blocks: ${totalBlocks}`)

      console.group('📊 Block Types Summary:')
      Object.entries(typeStats)
        .sort(([, a], [, b]) => b - a)
        .forEach(([type, count]) => {
          console.log(`  ${type}: ${count}`)
        })
      console.groupEnd()

      if (specialBlocks.length > 0) {
        console.group('🎯 Special Blocks:')
        specialBlocks.forEach(({ id, type }) => {
          console.log(`  ${id} | type: ${type}`)
        })
        console.groupEnd()
      }

      console.group('📄 All Blocks:')
      blocks.forEach(([blockId, blockData], index) => {
        const type = unwrapBlock(blockData)?.type ?? 'unknown'
        const role = blockData.role
        console.log(`  [${index + 1}] ${blockId} | type: ${type} | role: ${role}`)
      })
      console.groupEnd()
      console.groupEnd()
    }
  }, [recordMap])
  // Apply colors to list items (bullets, backgrounds) that might be missed by react-notion-x
  useListItemColorEffect(recordMap)

  useEffect(() => {
    document.querySelectorAll<HTMLAnchorElement>('.notion-page-link').forEach((el) => {
      if (!el.textContent?.trim() && !el.getAttribute('aria-label')) {
        el.setAttribute('aria-label', '페이지')
      }
    })
  }, [recordMap])

  // RNX renders user mentions as a bare <img class="notion-user"> with no
  // accompanying text — visually it's a 1em circle most readers won't
  // notice. Wrap each one in a pill with the @name pulled from `alt`, so
  // mentions read inline like the Notion source. Idempotent: skips images
  // already inside a `.notion-user-pill` parent. Observe body for mentions
  // added later by browser-only interactive blocks.
  useEffect(() => {
    if (!recordMap || typeof window === "undefined") return
    const enhance = () => {
      const imgs = document.querySelectorAll<HTMLImageElement>('img.notion-user')
      imgs.forEach((img) => {
        if (img.parentElement?.classList.contains("notion-user-pill")) return
        const name = img.getAttribute("alt") || ""
        const pill = document.createElement("span")
        pill.className = "notion-user-pill"
        const nameSpan = document.createElement("span")
        nameSpan.className = "notion-user-name"
        nameSpan.textContent = name ? `@${name}` : ""
        img.replaceWith(pill)
        pill.appendChild(img)
        if (name) pill.appendChild(nameSpan)
      })
    }
    enhance()
    const obs = new MutationObserver(enhance)
    obs.observe(document.body, { childList: true, subtree: true })
    return () => obs.disconnect()
  }, [recordMap])


  // YouTube 라이트 로딩을 iframe으로 교체 및 오디오 블록 렌더링
  useEffect(() => {
    if (!recordMap || typeof window === "undefined") return

    const pendingTimeouts = new Set<ReturnType<typeof setTimeout>>()
    const trackTimeout = (timeoutId: ReturnType<typeof setTimeout>) => {
      pendingTimeouts.add(timeoutId)
      return timeoutId
    }

    const replaceYouTubeLite = () => {
      const ytLiteElements = document.querySelectorAll(".notion-yt-lite")

      ytLiteElements.forEach((element) => {
        // 이미 처리된 요소는 건너뜀
        if (element.hasAttribute("data-yt-processed")) return

        // 썸네일에서 YouTube ID 추출
        const img = element.querySelector("img.notion-yt-thumbnail")
        if (!img) return

        const src = img.getAttribute("src")
        if (!src) return

        const match = src.match(/vi\/([^/]+)\//)
        if (!match) return

        const videoId = match[1]

        // iframe 생성
        const iframe = document.createElement("iframe")
        iframe.src = `https://www.youtube.com/embed/${videoId}`
        iframe.style.cssText = "width: 100%; height: 100%; border: none; position: absolute; top: 0; left: 0;"
        iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        iframe.allowFullscreen = true
        iframe.title = "YouTube video"

        // 부모 요소 스타일 수정
        const parent = element.parentElement
        if (parent) {
          parent.style.position = "relative"
          parent.style.paddingBottom = "56.25%"
          parent.style.height = "0"
          parent.style.width = "auto"
          parent.style.maxWidth = "100%"
          parent.style.overflow = "hidden"
          parent.style.borderRadius = "4px"
          parent.style.background = "#f1f1f1"
        }

        // 교체
        element.replaceWith(iframe)
        element.setAttribute("data-yt-processed", "true")

        // figure 요소 찾아서 제거하고 iframe만 남기기
        const figureTimer = setTimeout(() => {
          const figure = iframe.closest("figure.notion-asset-wrapper-video")
          if (figure) {
            const figureParent = figure.parentElement
            if (figureParent) {
              // 새로운 wrapper 생성
              const wrapper = document.createElement("div")
              wrapper.style.cssText =
                "position: relative; width: 100%; max-width: 100%; padding-bottom: 56.25%; height: 0; overflow: hidden; border-radius: 4px; background: #f1f1f1; margin: 1rem 0;"

              // iframe 스타일 수정 (wrapper 내에서 absolute)
              iframe.style.cssText = "width: 100%; height: 100%; border: none; position: absolute; top: 0; left: 0;"

              // wrapper에 iframe 추가
              wrapper.appendChild(iframe)

              // wrapper를 figure 밖으로 이동
              figureParent.insertBefore(wrapper, figure)

              // figure 제거
              figure.remove()
            }
          }
          pendingTimeouts.delete(figureTimer)
        }, 100)
        trackTimeout(figureTimer)
      })
    }

    // 오디오 블록 렌더링 (react-notion-x가 오디오를 지원하지 않으므로 직접 처리)
    const renderAudioBlocks = () => {
      // recordMap에서 audio 타입 블록 찾기
      Object.entries(recordMap.block).forEach(([blockId, blockData]) => {
        const blockValue = unwrapBlock(blockData)
        if (blockValue?.type === "audio") {
          const element = document.querySelector(`[data-block-id="${blockId}"]`)
          if (!element || element.hasAttribute("data-audio-processed")) return
          const format = (blockValue.format || {}) as any
          const properties = blockValue.properties || {}

          let audioUrl = null

          // URL 파싱 - 여러 소스 확인
          if (properties.source && Array.isArray(properties.source) && properties.source.length > 0) {
            audioUrl = properties.source[0][0]
          }
          if (!audioUrl && format.display_source) {
            audioUrl = format.display_source
          }
          if (!audioUrl && format.block_source) {
            for (const sourceItem of format.block_source) {
              if (sourceItem.url) {
                audioUrl = sourceItem.url
                break
              }
            }
          }

          if (audioUrl) {
            const wrapper = document.createElement("div")
            wrapper.className = "notion-audio-wrapper"
            wrapper.style.cssText = "margin: 1rem 0;"

            const audioEl = document.createElement("audio")
            audioEl.controls = true
            audioEl.preload = "metadata"
            audioEl.style.cssText = "width: 100%; max-width: 100%;"

            const sourceEl = document.createElement("source")
            sourceEl.src = audioUrl

            audioEl.appendChild(sourceEl)
            wrapper.appendChild(audioEl)
            element.innerHTML = ""
            element.appendChild(wrapper)
            element.setAttribute("data-audio-processed", "true")

            if (process.env.NODE_ENV !== "production") {
              console.log("🎵 [Audio] Rendered audio block from recordMap:", blockId, audioUrl)
            }
          }
        }
      })
    }

    const initialReplaceTimeout = setTimeout(replaceYouTubeLite, 500)
    const initialAudioTimeout = setTimeout(renderAudioBlocks, 500)
    trackTimeout(initialReplaceTimeout)
    trackTimeout(initialAudioTimeout)

    let ytTimer: ReturnType<typeof setTimeout> | null = null
    const observer = new MutationObserver(() => {
      if (ytTimer) {
        clearTimeout(ytTimer)
        pendingTimeouts.delete(ytTimer)
      }
      ytTimer = trackTimeout(
        setTimeout(() => {
          replaceYouTubeLite()
          renderAudioBlocks()
        }, 300)
      )
    })

    const notionPage = document.querySelector(".notion-page") ?? document.body
    observer.observe(notionPage, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      if (ytTimer) {
        clearTimeout(ytTimer)
      }
      for (const timeoutId of pendingTimeouts) {
        clearTimeout(timeoutId)
      }
      pendingTimeouts.clear()
    }
  }, [recordMap])


  // Refresh expired image URLs on load failure
  useEffect(() => {
    if (!recordMap || typeof window === "undefined") return

    const refreshImageOnLoadError = async (img: HTMLImageElement, blockId: string) => {
      try {
        if (process.env.NODE_ENV !== "production") {
          console.log(`🔄 [ImageRefresh] Refreshing image for block ${blockId}`)
        }

        const response = await fetch(`/api/refresh-image?blockId=${encodeURIComponent(blockId)}`)
        if (!response.ok) {
          throw new Error(`Failed to refresh: ${response.status}`)
        }

        const data = await response.json()
        if (!data.url) {
          throw new Error("No URL in response")
        }

        if (process.env.NODE_ENV !== "production") {
          console.log(`✅ [ImageRefresh] Refreshed URL for block ${blockId}`)
        }

        // Next/image commonly keeps a stale srcset; clear it so the browser
        // reloads with the new proxied URL.
        img.srcset = ""
        img.removeAttribute("sizes")

        img.src = createProxyRequestUrl(data.url, {
          blockId,
          source: "notion-renderer",
        })
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          console.error(`❌ [ImageRefresh] Failed to refresh image for block ${blockId}:`, error)
        }
      }
    }

    // Track blocks that have been attempted to refresh to avoid infinite loops.
    const refreshAttempts = new Set<string>()

    const handleImageError = (event: Event) => {
      const img = event.target as HTMLImageElement | null
      if (!img || !(img instanceof HTMLImageElement)) return
      if (!img.matches("img.notion-asset-wrapper-image, img.medium-zoom-image")) return

      const container = img.closest("[data-block-id]")
      if (!container) return

      const blockId = container.getAttribute("data-block-id")
      if (!blockId) return

      if (refreshAttempts.has(blockId)) {
        if (process.env.NODE_ENV !== "production") {
          console.log(`⏭️ [ImageRefresh] Already attempted to refresh block ${blockId}, skipping`)
        }
        return
      }

      // Only refresh Notion/S3 images that are likely to have temporary signature expiry.
      const currentSrc = img.currentSrc || img.src
      if (
        !currentSrc.includes("notion.so/image/") &&
        !currentSrc.includes("amazonaws.com") &&
        !currentSrc.includes("/api/image-proxy") &&
        !currentSrc.includes("/_next/image")
      ) return

      refreshAttempts.add(blockId)

      if (process.env.NODE_ENV !== "production") {
        console.log(`⚠️ [ImageRefresh] Image load failed for block ${blockId}, attempting refresh`)
      }

      void refreshImageOnLoadError(img, blockId)
    }

    document.addEventListener("error", handleImageError, { capture: true })
    return () => {
      document.removeEventListener("error", handleImageError, { capture: true })
    }
  }, [recordMap])

  // Handle case where recordMap is not available
  if (!recordMap) {
    return (
      <StyledWrapper>
        <div style={{
          padding: '2rem',
          textAlign: 'center',
          color: 'var(--color-mute, rgb(var(--c-mute)))'
        }}>
          <p>콘텐츠를 불러오는 중 문제가 발생했습니다.</p>
          <p>잠시 후 다시 시도해주세요.</p>
        </div>
      </StyledWrapper>
    )
  }

  return (
    <StyledWrapper className={scheme === 'dark' ? 'dark' : 'light'}>
      {/* Text-scan protection only; automatic in-page formats are disabled account-side. */}
      <ManualArticleAds recordMap={recordMap} enabled={manualAds}>
      <ArticleFlow className="google-anno-skip">
        <CoreNotionRenderer
          darkMode={scheme === "dark"}
          recordMap={renderedRecordMap ?? recordMap}
          components={{
            Code: ArticleCode,
            Collection,
            Equation: ArticleEquation,
            Modal,
            Pdf,
            PageLink,
            nextImage: Image,
            nextLink: Link,
          }}
          mapPageUrl={mapPageUrl}
          mapImageUrl={mapImageUrlWrapper}
        />
      </ArticleFlow>
      </ManualArticleAds>
    </StyledWrapper>
  )
}

export default NotionRenderer

const StyledWrapper = styled.div`
  --fg-color: var(--color-ink, rgb(var(--c-ink)));
  font-family: var(--font-sans, "Pretendard Variable", Pretendard, system-ui, sans-serif);
  color: var(--color-ink, rgb(var(--c-ink)));
  min-width: 0;
  max-width: 100%;

  .notion, .notion-page, .notion-page-content, .notion-page-content-inner {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  /* Let nested columns shrink around their own table scroll containers. */
  .notion-row, .notion-column {
    min-width: 0;
    max-width: 100%;
  }

  /* RNX emits no wrapper: keep its block IDs on the table scroll shell and
     use the existing tbody for full-width, intrinsic column layout. */
  .notion-simple-table {
    display: block;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    overflow-x: auto;
    border: 0;
    padding: 1px;
    overflow-wrap: normal;
    word-break: normal;
  }

  .notion-simple-table > tbody {
    display: table;
    width: 100%;
    table-layout: auto;
    border-collapse: collapse;
    border-spacing: 0;
  }

  .notion-simple-table td {
    white-space: pre-wrap;
    vertical-align: top;
  }

  /* Keep RNX's inline widths as hints, but never squeeze text into slivers.
     Unbreakable tokens increase the inner table width and scroll locally. */
  .notion-simple-table-cell {
    min-width: 8rem;
  }

  /* RNX links set break-word directly, so resetting the table alone is not enough. */
  .notion-simple-table .notion-link {
    overflow-wrap: normal;
    word-break: normal;
  }

  /* Base Notion text & link styling */
  .notion-text, .notion-page-content {
    color: var(--color-ink, rgb(var(--c-ink)));
    line-height: 1.7;
  }

  .notion-link, a.notion-link {
    color: var(--color-signal, rgb(var(--c-signal))) !important;
    text-decoration: underline;
    text-underline-offset: 3px;
    text-decoration-color: rgb(var(--c-signal) / 0.4);
    transition: text-decoration-color 0.15s ease;

    &:hover {
      text-decoration-color: var(--color-signal, rgb(var(--c-signal)));
    }
  }

  /* Notion headings */
  .notion-h1, .notion-h2, .notion-h3 {
    color: var(--color-strong, rgb(var(--c-strong)));
    font-family: var(--font-sans, "Pretendard Variable", Pretendard, system-ui, sans-serif);
    letter-spacing: -0.02em;
  }

  /* Card surfaces: callout, bookmark, quote */
  .notion-callout {
    border-radius: 12px !important;
    border: 1px solid var(--color-hairline, rgb(var(--c-hairline))) !important;
    background-color: var(--color-sunken, rgb(var(--c-sunken))) !important;
  }

  .notion-bookmark {
    border-radius: 12px !important;
    border: 1px solid var(--color-hairline, rgb(var(--c-hairline))) !important;
    background-color: var(--color-card, rgb(var(--c-card))) !important;
    color: var(--color-ink, rgb(var(--c-ink))) !important;
    transition: border-color 0.15s ease;

    &:hover {
      border-color: var(--color-soft, rgb(var(--c-soft))) !important;
    }
  }

  .notion-bookmark-title {
    color: var(--color-strong, rgb(var(--c-strong))) !important;
  }

  .notion-bookmark-description {
    color: var(--color-mute, rgb(var(--c-mute))) !important;
  }

  .notion-bookmark-link-text {
    color: var(--color-signal, rgb(var(--c-signal))) !important;
  }

  /* Reuse bookmark surfaces without RNX's fixed-height page-link styling. */
  .notion-page-preview {
    min-width: 0;
    max-width: 100%;

    &:focus-visible {
      outline: 2px solid var(--color-signal, rgb(var(--c-signal)));
      outline-offset: 2px;
    }

    > div:first-child {
      min-width: 0;
    }

    .notion-bookmark-title {
      white-space: normal;
      overflow-wrap: anywhere;
    }

    .notion-bookmark-description {
      height: auto;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow-wrap: anywhere;
    }

    .notion-bookmark-image {
      min-width: 0;

      img {
        object-fit: cover;
      }
    }

    @media (max-width: 640px) {
      flex-direction: column;

      > div:first-child {
        flex: none;
      }

      .notion-bookmark-image {
        display: block;
        flex: none;
        width: 100%;
        height: 140px;
      }
    }
  }

  .notion-quote {
    border-left: 3px solid var(--color-signal, rgb(var(--c-signal))) !important;
    padding-left: 1em !important;
    margin: 1em 0 !important;
    color: var(--color-strong, rgb(var(--c-strong))) !important;
  }

  .notion-hr {
    border-color: var(--color-hairline, rgb(var(--c-hairline))) !important;
  }

  /* // TODO: why render? */
  .notion-collection-page-properties {
    display: none !important;
  }
  .notion-page {
    padding: 0;
  }
  .notion-list {
    width: 100%;
  }
  
  /* Handle synced_block: hide the container but show children */
  .notion-synced-block {
    display: none !important;
  }
  
  /* Make sure synced_block children are visible */
  .notion-synced-block > .notion-block {
    display: block !important;
  }
  
  /* Hide unsupported block type containers (table_of_contents is supported) */
  .notion-breadcrumb,
  .notion-transclusion_container {
    display: none !important;
  }

  /* to_do checkboxes are read-only — clicks would not persist back to Notion.
     Disable interaction and signal read-only intent. */
  .notion-to-do-item .notion-property-checkbox {
    cursor: default;
    pointer-events: none;
  }

  /* Audio block styling */
  .notion-audio {
    margin: 1rem 0;
  }
  
  .notion-audio-wrapper {
    width: 100%;
    max-width: 100%;
  }
  
  .notion-audio audio {
    width: 100%;
    max-width: 100%;
  }
  
  /* Dark mode audio styling */
  &.dark .notion-audio audio {
    background: #2a2a2a;
    border-radius: 4px;
  }
  
  
  /* KaTeX math styling for dark mode */
  .katex {
    font-size: 1em !important;
  }
  
  .katex-display {
    margin: 1em 0 !important;
  }
  
  /* Dark mode KaTeX styling */
  [data-theme="dark"] .katex,
  .dark .katex {
    color: #e6e6e6 !important;
  }
  
  [data-theme="dark"] .katex .katex-mathml,
  .dark .katex .katex-mathml {
    color: #e6e6e6 !important;
  }
  
  /* Math delimiters styling */
  [data-theme="dark"] .katex .delimsizing,
  .dark .katex .delimsizing {
    color: #e6e6e6 !important;
  }
  
  [data-theme="dark"] .katex .delimsizing.size1,
  .dark .katex .delimsizing.size1 {
    color: #e6e6e6 !important;
  }
  
  /* Ensure math equations are visible in dark mode */
  .notion-equation {
    background: transparent !important;
  }
  
  [data-theme="dark"] .notion-equation,
  .dark .notion-equation {
    background: transparent !important;
  }
  
  /* Notion color classes - Light mode */
  .notion-default {
    color: var(--color-ink, rgb(var(--c-ink)));
  }
  .notion-gray {
    color: var(--color-mute, rgb(var(--c-mute)));
  }
  .notion-brown {
    color: #9f6b53;
  }
  .notion-orange {
    color: #d9730d;
  }
  .notion-yellow {
    color: #dfab01;
  }
  .notion-green {
    color: #0f7b6c;
  }
  .notion-blue {
    color: #0b6e99;
  }
  .notion-purple {
    color: #6940a5;
  }
  .notion-pink {
    color: #ad3a6a;
  }
  .notion-red {
    color: #d92a2a;
  }
  
  /* Notion background color classes - Light mode */
  .notion-default_background {
    background-color: transparent;
  }
  .notion-gray_background {
    background-color: var(--color-sunken, rgb(var(--c-sunken)));
  }
  .notion-brown_background {
    background-color: #f3e9e7;
  }
  .notion-orange_background {
    background-color: #faebdd;
  }
  .notion-yellow_background {
    background-color: #fbf3db;
  }
  .notion-green_background {
    background-color: #ddedea;
  }
  .notion-blue_background {
    background-color: #d6eaf3;
  }
  .notion-purple_background {
    background-color: #eae4f2;
  }
  .notion-pink_background {
    background-color: #f4e5ed;
  }
  .notion-red_background {
    background-color: #fbe4e4;
  }
  
  /* Dark mode color adjustments */
  &.dark .notion-default { color: #FFFFFF; }
  &.dark .notion-gray { color: #9B9B9B; }
  &.dark .notion-brown { color: #937264; }
  &.dark .notion-orange { color: #FFA344; }
  &.dark .notion-yellow { color: #FFDC49; }
  &.dark .notion-green { color: #4DAB9A; }
  &.dark .notion-blue { color: #529CCA; }
  &.dark .notion-purple { color: #9A6DD7; }
  &.dark .notion-pink { color: #E255A1; }
  &.dark .notion-red { color: #FF7369; }
  
  /* Dark mode background color adjustments */
  &.dark .notion-gray_background { background-color: #454B4E; }
  &.dark .notion-brown_background { background-color: #434040; }
  &.dark .notion-orange_background { background-color: #594A3A; }
  &.dark .notion-yellow_background { background-color: #59563B; }
  &.dark .notion-green_background { background-color: #354C4B; }
  &.dark .notion-blue_background { background-color: #364954; }
  &.dark .notion-purple_background { background-color: #443F57; }
  &.dark .notion-pink_background { background-color: #533B4C; }
  &.dark .notion-red_background { background-color: #594141; }

  /* Notion database item colors (tags, etc) */
  .notion-item-default { background-color: rgba(206, 205, 202, 0.5); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-gray { background-color: rgba(155, 154, 151, 0.4); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-brown { background-color: rgba(140, 46, 0, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-orange { background-color: rgba(245, 93, 0, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-yellow { background-color: rgba(233, 168, 0, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-green { background-color: rgba(0, 135, 107, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-blue { background-color: rgba(0, 120, 223, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-purple { background-color: rgba(103, 36, 222, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-pink { background-color: rgba(221, 0, 129, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }
  .notion-item-red { background-color: rgba(255, 0, 26, 0.2); color: var(--color-ink, rgb(var(--c-ink))); }

  &.dark .notion-item-default { background-color: rgba(206, 205, 202, 0.5); }
  &.dark .notion-item-gray { background-color: rgba(151, 154, 155, 0.5); }
  &.dark .notion-item-brown { background-color: rgba(147, 114, 100, 0.5); }
  &.dark .notion-item-orange { background-color: rgba(255, 163, 68, 0.5); }
  &.dark .notion-item-yellow { background-color: rgba(255, 220, 73, 0.5); }
  &.dark .notion-item-green { background-color: rgba(77, 171, 154, 0.5); }
  &.dark .notion-item-blue { background-color: rgba(82, 156, 202, 0.5); }
  &.dark .notion-item-purple { background-color: rgba(154, 109, 215, 0.5); }
  &.dark .notion-item-pink { background-color: rgba(226, 85, 161, 0.5); }
  &.dark .notion-item-red { background-color: rgba(255, 115, 105, 0.5); }

  /* Equation block styling */
  .notion-equation-block {
    text-align: center;
    overflow: auto;
  }
  
  .notion-equation-block .katex-display {
    margin: 1em 0;
  }
  
  .notion-equation-block .katex {
    font-size: 1.3em;
  }
  
  /* Inline equation styling to ensure visibility */
  .notion-inline-equation .katex {
    font-size: 1em;
  }
  
  /* Video block styling */
  .notion-video {
    margin: 1rem 0;
  }
  
  .notion-video-wrapper {
    position: relative;
  }
  
  /* Dark mode video background */
  &.dark .notion-video-wrapper {
    background: #2a2a2a;
  }
  
  /* 비디오 asset wrapper 스타일 수정 */
  .notion-asset-wrapper {
    width: auto !important;
    max-width: 100% !important;
  }
  
  .notion-asset-wrapper-video {
    width: auto !important;
    max-width: 100% !important;
  }
  
  .notion-asset-wrapper-video > div {
    width: auto !important;
    max-width: 100% !important;
  }
  
  .notion-asset-wrapper-video video {
    max-width: 100% !important;
    height: auto !important;
  }
  
  /* 메인 컨테이너 내에서만 비디오 표시 */
  .notion-page .notion-asset-wrapper-video {
    max-width: 100%;
    overflow: hidden;
  }
  
  /* YouTube 라이트 로딩 숨기기 */
  .notion-yt-lite {
    display: none !important;
  }

  /* Image / asset captions: Notion centers the caption under the image.
     RNX defaults to left-align which makes blog posts look unbalanced. */
  .notion-asset-caption {
    text-align: center;
    font-size: 0.875em;
    color: rgb(var(--c-mute, 97 93 89));
    margin-top: 0.5rem;
  }

  /* User mention: RNX renders a tiny <img class="notion-user"> with no
     accompanying text, which the user almost cannot see. Bump it to a
     pill that pairs the avatar with the @name (taken from the alt
     attribute) so mentions read naturally inline. */
  .notion-user {
    display: inline-block;
    width: 1em;
    height: 1em;
    border-radius: 50%;
    object-fit: cover;
    vertical-align: -0.15em;
    margin: 0 0.15em;
  }
  .notion-user::after {
    /* attr(alt) on a replaced element is unreliable across engines, so
       text fallback is handled by enhanceUserMentions runtime helper. */
  }
  .notion-user-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.2em;
    padding: 0.05em 0.35em 0.05em 0.1em;
    border-radius: 999px;
    background: rgb(var(--c-elevated, 215 202 168) / 0.5);
    color: inherit;
    line-height: 1.4;
    vertical-align: -0.15em;
  }
  .notion-user-pill > img.notion-user {
    margin: 0;
  }
  .notion-user-pill > .notion-user-name {
    font-size: 0.95em;
  }
`
