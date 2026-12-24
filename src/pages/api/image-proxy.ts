import { NextApiRequest, NextApiResponse } from 'next'
import { errorLog } from 'src/libs/utils/logger'
import {
  ImageProxyMetadata,
  maskPresignedUrl,
  unwrapProxiedUrl,
} from 'src/libs/utils/image/proxyUtils'
import {
  appendJsonLog,
  getRequestIp,
  resolveLogFile,
} from 'src/libs/utils/image/proxyServer'
import { getOfficialNotionClient } from 'src/apis/notion-client/notionClient'
import { imageBlobCache, getImageCacheTtl } from 'src/libs/cache/imageBlobCache'
import { extractS3ImageId } from 'src/libs/utils/image/cache/hashUtils'
import { getIpHash, checkImageProxyRateLimit, isTrustedNotionFileUrl } from 'src/libs/utils/security'

const FETCH_TIMEOUT_MS = 10_000
const MAX_IMAGE_BYTES = 16 * 1024 * 1024

const REFRESHABLE_STATUS = new Set([401, 403, 404, 410])

const ALLOWED_HOSTS = [
  /\.notion\.so$/i,
  /^notion\.so$/i,
  /\.notion\.com$/i,
  /^notion\.com$/i,
  /\.notion-static\.com$/i,
  // GitHub repository cards publish their OG cover on this exact host.
  // Keep the allow-list narrow rather than permitting arbitrary GitHub assets.
  /^opengraph\.githubassets\.com$/i,
  /^github\.githubassets\.com$/i,
]

// www.notion.so/image/... answers with a redirect to this CDN host.
const NOTION_IMAGE_CDN_HOST = 'img.notionusercontent.com'

// Proxied bytes are untrusted. The sandbox stops scripts in an SVG from running
// on the blog origin when the proxy URL is opened as a document.
const IMAGE_RESPONSE_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'"

/** Stable Notion file UUID, read only from the path of a trusted Notion file URL. */
function getTrustedS3ImageId(rawUrl: string): string | null {
  if (!isTrustedNotionFileUrl(rawUrl)) return null
  const { origin, pathname } = new URL(rawUrl)
  return extractS3ImageId(`${origin}${pathname}`)?.toLowerCase() ?? null
}

// v2: entries written before the file UUID was verified must not be reused.
const s3CacheKey = (id: string) => `img_s3v2_${id.toLowerCase()}`

function sendImage(res: NextApiResponse, image: { buffer: Buffer; contentType: string }) {
  res.setHeader('Content-Type', image.contentType)
  res.setHeader('Content-Security-Policy', IMAGE_RESPONSE_CSP)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable')
  res.setHeader('CDN-Cache-Control', 'public, max-age=31536000')
  res.setHeader('Content-Length', image.buffer.byteLength)
  return res.status(200).send(image.buffer)
}

const LOG_FIELD_MAX_LEN = 2000

const isImageContentType = (value: string | null): boolean => {
  if (!value) return false
  const contentType = value.split(";")[0].trim().toLowerCase()
  return contentType.startsWith("image/")
}

function sanitizeForLog(value: string): string {
  if (!value) return ""
  try {
    return maskPresignedUrl(value).slice(0, LOG_FIELD_MAX_LEN)
  } catch {
    return String(value).slice(0, LOG_FIELD_MAX_LEN)
  }
}

/** Allow exactly one hop, from Notion's image endpoint to its own CDN. */
function getNotionCdnRedirect(from: string, location: string | null): string | null {
  if (!location) return null
  try {
    const source = new URL(from)
    const target = new URL(location, source)
    return /(^|\.)notion\.(so|com)$/i.test(source.hostname)
      && target.protocol === 'https:'
      && !target.port
      && target.hostname === NOTION_IMAGE_CDN_HOST
      ? target.toString()
      : null
  } catch {
    return null
  }
}

async function safeFetch(url: string): Promise<Response> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const request = (target: string) => fetch(target, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NotionImageProxy/1.0)' },
      redirect: 'manual',
      signal: controller.signal,
    })
    const isRedirect = (status: number) => status >= 300 && status < 400
    let response = await request(url)
    if (isRedirect(response.status)) {
      const target = getNotionCdnRedirect(url, response.headers.get('location'))
      if (!target) throw new Error(`Refusing to follow redirect: ${response.status}`)
      response = await request(target)
      if (isRedirect(response.status)) {
        throw new Error(`Refusing to follow redirect: ${response.status}`)
      }
    }
    return response
  } finally {
    clearTimeout(timeout)
  }
}

function validateImageSource(rawUrl: string, label = "image URL"): URL {
  const url = new URL(rawUrl)
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${label} protocol not allowed`)
  }
  if (!isTrustedNotionFileUrl(url.toString()) && !ALLOWED_HOSTS.some((re) => re.test(url.hostname))) {
    throw new Error(`${label} host not allowed`)
  }
  return url
}

async function readImageResponseBody(response: Response): Promise<{ buffer: Buffer; contentType: string }> {
  const contentType = response.headers.get("content-type") ?? ""
  if (!isImageContentType(contentType)) {
    throw new Error(`Disallowed content type: ${contentType || "unknown"}`)
  }

  const contentLengthHeader = response.headers.get("content-length")
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader)
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
      throw new Error(`Image response too large (${contentLength} bytes)`)
    }
  }

  const stream = response.body
  if (!stream) {
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      throw new Error(`Image response too large (${buffer.byteLength} bytes)`)
    }
    return { buffer, contentType }
  }

  const reader = stream.getReader()
  const chunks: Buffer[] = []
  let total = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    const chunk = Buffer.from(value)
    total += chunk.byteLength
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel("Image too large")
      throw new Error(`Image response too large (${total} bytes)`)
    }
    chunks.push(chunk)
  }

  return {
    buffer: Buffer.concat(chunks),
    contentType,
  }
}

// Signed URL in-memory LRU (50-min TTL — shorter than Notion's ~1h presigned expiry)
const signedUrlLru = new Map<string, { url: string; exp: number }>()
const SIGNED_URL_TTL_MS = 50 * 60 * 1000
const MAX_LRU_ENTRIES = 200

function getLruSignedUrl(id: string): string | null {
  const entry = signedUrlLru.get(id)
  if (entry && Date.now() < entry.exp) return entry.url
  signedUrlLru.delete(id)
  return null
}

function setLruSignedUrl(id: string, url: string): void {
  signedUrlLru.set(id, { url, exp: Date.now() + SIGNED_URL_TTL_MS })
  if (signedUrlLru.size > MAX_LRU_ENTRIES) {
    signedUrlLru.delete(signedUrlLru.keys().next().value!)
  }
}

// In-flight dedup: collapses concurrent cold-miss requests for the same cache key
const inFlightMap = new Map<string, Promise<{ buffer: Buffer; contentType: string } | null>>()

const firstQueryValue = (value: string | string[] | undefined): string | undefined => {
  if (Array.isArray(value)) {
    return value.find((v) => typeof v === "string" && v.length > 0)
  }
  return typeof value === "string" && value.length > 0 ? value : undefined
}

const parseProxyMetadata = (req: NextApiRequest): ImageProxyMetadata => {
  return {
    pageId: firstQueryValue(req.query.pageId as string | string[] | undefined),
    blockId: firstQueryValue(req.query.blockId as string | string[] | undefined),
    property: firstQueryValue(req.query.property as string | string[] | undefined),
    propertyType: firstQueryValue(req.query.propertyType as string | string[] | undefined),
    source: firstQueryValue(req.query.source as string | string[] | undefined),
  }
}

const shouldAttemptRefresh = (status?: number, metadata?: ImageProxyMetadata) => {
  if (!metadata) return false
  if (!metadata.blockId && !metadata.pageId) return false
  if (!status) return true
  return REFRESHABLE_STATUS.has(status)
}

const extractUrlFromFileValue = (value: any): string | null => {
  if (!value) return null
  if (value.type === "file") {
    return value.file?.url ?? null
  }
  if (value.type === "external") {
    return value.external?.url ?? null
  }
  return null
}

const extractUrlFromBlock = (block: any): string | null => {
  if (!block || typeof block !== "object") return null
  const type = block.type
  if (!type) return null
  const typeValue = (block as any)[type]
  if (!typeValue) return null
  return extractUrlFromFileValue(typeValue)
}

const extractUrlFromProperty = (
  property: any,
  declaredType: string | undefined,
  matches: (url: string | null) => boolean
): string | null => {
  if (!property || typeof property !== "object") return null
  const propType = declaredType || property.type

  if (propType === "files" || propType === "file") {
    const files: any[] | undefined = property.files
    if (Array.isArray(files) && files.length > 0) {
      return files.map(extractUrlFromFileValue).find(matches) ?? null
    }
  }

  if (propType === "url" && typeof property.url === "string") {
    return property.url
  }

  return null
}

const extractUrlFromCover = (cover: any): string | null => {
  if (!cover) return null
  return extractUrlFromFileValue(cover)
}

// blockId/pageId come from the query string, so when the caller expects a specific
// file only a URL for that same file UUID may be returned (and later cached).
const refreshImageUrlFromNotion = async (metadata: ImageProxyMetadata, expectedId?: string | null) => {
  const matches = (url: string | null) =>
    !!url && (!expectedId || getTrustedS3ImageId(url) === expectedId.toLowerCase())

  if (!metadata.blockId && !metadata.pageId) {
    return { url: null, via: undefined as string | undefined }
  }

  try {
    const notion = getOfficialNotionClient()

    if (metadata.blockId) {
      try {
        const block = await notion.blocks.retrieve({ block_id: metadata.blockId })
        const refreshed = extractUrlFromBlock(block)
        if (matches(refreshed)) {
          return { url: refreshed, via: "block" }
        }
      } catch (err) {
        console.log("[image-proxy] refresh via block failed", metadata.blockId, err instanceof Error ? err.message : err)
      }
    }

    if (metadata.pageId) {
      try {
        const page = await notion.pages.retrieve({ page_id: metadata.pageId })
        if (metadata.property) {
          const property = (page as any)?.properties?.[metadata.property]
          const refreshed = extractUrlFromProperty(property, metadata.propertyType, matches)
          if (refreshed) {
            return { url: refreshed, via: "page-property" }
          }
        }

        const coverUrl = extractUrlFromCover((page as any)?.cover)
        if (matches(coverUrl)) {
          return { url: coverUrl, via: "page-cover" }
        }
      } catch (err) {
        console.log("[image-proxy] refresh via page failed", metadata.pageId, err instanceof Error ? err.message : err)
      }
    }
  } catch (err) {
    console.log("[image-proxy] refresh initialization failed", err instanceof Error ? err.message : err)
  }

  return { url: null, via: undefined as string | undefined }
}

const PLACEHOLDER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4/OUbAAW7At6vMXm0AAAAAElFTkSuQmCC',
  'base64'
)

function sendPlaceholder(res: NextApiResponse, status: number, cacheControl: string) {
  res.setHeader('Content-Type', 'image/png')
  res.setHeader('Cache-Control', cacheControl)
  res.setHeader('Content-Length', PLACEHOLDER_PNG.byteLength)
  return res.status(status).send(PLACEHOLDER_PNG)
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (!checkImageProxyRateLimit(getIpHash(req)).ok) {
    return sendPlaceholder(res, 429, 'public, max-age=60, s-maxage=60')
  }

  const kind = firstQueryValue(req.query.kind as string | string[] | undefined)
  const id = firstQueryValue(req.query.id as string | string[] | undefined)
  const metadata = parseProxyMetadata(req)

  // ── kind=s3: stable UUID-keyed path with BLOB disk cache ─────────────────
  if (kind === 's3' && id) {
    const cacheKey = s3CacheKey(id)

    // In-flight dedup: wait for an identical concurrent cold-miss rather than
    // making a second Notion API call for the same image.
    const existing = inFlightMap.get(cacheKey)
    if (existing) {
      const result = await existing
      if (result) {
        return sendImage(res, result)
      }
    }

    // Register in-flight before any async work to collapse concurrent cold-misses.
    let resolveInFlight!: (v: { buffer: Buffer; contentType: string } | null) => void
    const inFlightPromise = new Promise<{ buffer: Buffer; contentType: string } | null>((r) => {
      resolveInFlight = r
    })
    inFlightMap.set(cacheKey, inFlightPromise)

    // BLOB disk cache check (HIT → resolve in-flight + respond without network call)
    try {
      const cached = await imageBlobCache.get(cacheKey)
      if (cached) {
        resolveInFlight(cached)
        inFlightMap.delete(cacheKey)
        return sendImage(res, cached)
      }
    } catch {
      // non-fatal cache read failure — continue to origin
    }

    try {
      let signedUrl = getLruSignedUrl(id)
      if (!signedUrl) {
        const refreshed = await refreshImageUrlFromNotion(metadata, id)
        if (!refreshed.url) {
          resolveInFlight(null)
          inFlightMap.delete(cacheKey)
          return sendPlaceholder(res, 200, 'public, max-age=60, s-maxage=60')
        }
        signedUrl = refreshed.url
        setLruSignedUrl(id, signedUrl)
      }

      let parsedSignedUrl: URL
      try {
        parsedSignedUrl = validateImageSource(signedUrl, "s3 image URL")
      } catch {
        resolveInFlight(null)
        inFlightMap.delete(cacheKey)
        return res.status(400).json({ error: 'Invalid URL' })
      }

      let signedUrlToUse = parsedSignedUrl.toString()

      // Fetch with retry; on 4xx refresh the signed URL from Notion API
      let image: { buffer: Buffer; contentType: string } | null = null
      let lastError: unknown
      const maxAttempts = 3

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let imageResponse: Response | undefined
        try {
          imageResponse = await safeFetch(signedUrlToUse)
        } catch (err) {
          lastError = err
          imageResponse = undefined
        }

        if (imageResponse?.ok) {
          try {
            image = await readImageResponseBody(imageResponse)
            break
          } catch (err) {
            lastError = err
            break
          }
        }

        const status = imageResponse?.status
        if (status && REFRESHABLE_STATUS.has(status)) {
          signedUrlLru.delete(id)
          const refreshed = await refreshImageUrlFromNotion(metadata, id)
          if (refreshed.url && refreshed.url !== signedUrlToUse) {
            try {
              const validated = validateImageSource(refreshed.url, "refreshed image URL")
              signedUrlToUse = validated.toString()
              setLruSignedUrl(id, signedUrlToUse)
              lastError = undefined
              continue
            } catch {
              lastError = new Error("Refreshed URL failed allow-list validation")
            }
          }
        }

        if (imageResponse && !imageResponse.ok) {
          lastError = new Error(`HTTP ${imageResponse.status}`)
        }
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, Math.pow(2, attempt) * 100))
        }
      }

      if (!image) {
        const err = lastError || new Error('Failed to fetch image')
        resolveInFlight(null)
        inFlightMap.delete(cacheKey)
        throw err
      }

      // Persist to BLOB disk cache (non-blocking — client gets response immediately)
      imageBlobCache
        .set(cacheKey, image.buffer, image.contentType, getImageCacheTtl({ id }))
        .catch(() => {})

      resolveInFlight(image)
      inFlightMap.delete(cacheKey)

      return sendImage(res, image)
    } catch (error) {
      resolveInFlight(null)
      inFlightMap.delete(cacheKey)
      console.error('[image-proxy] kind=s3 failed:', sanitizeForLog(error instanceof Error ? error.message : String(error)))
      try {
        const slackWebhook = process.env.SLACK_WEBHOOK
        if (slackWebhook) {
          const metaParts: string[] = []
          if (metadata.pageId) metaParts.push(`pageId=${metadata.pageId}`)
          if (metadata.blockId) metaParts.push(`blockId=${metadata.blockId}`)
          fetch(slackWebhook, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: `:warning: image-proxy (kind=s3) failed\n• id: ${id}\n• ${metaParts.join(', ')}\n• message: ${error instanceof Error ? error.message : String(error)}`,
            }),
          }).catch(() => {})
        }
      } catch { /* non-fatal */ }
      return sendPlaceholder(res, 200, 'public, max-age=600, s-maxage=600')
    }
  }

  // ── Legacy url= path (non-S3 CDN URLs; also handles old ISR cache entries) ─
  const url = firstQueryValue(req.query.url as string | string[] | undefined)

  if (!url) {
    return res.status(400).json({ error: 'Missing or invalid URL parameter' })
  }

  const finalUrl = unwrapProxiedUrl(url)

  if (process.env.NODE_ENV !== 'production') {
    console.log('[image-proxy] received url=', sanitizeForLog(url))
    console.log('[image-proxy] finalUrl=', sanitizeForLog(finalUrl))
  }

  // Fallback: if unwrapping didn't produce an absolute URL, try to find an
  // embedded https substring (possibly percent-encoded) and decode from there.
  let resolvedUrl = finalUrl
  if (!/^https?:\/\//i.test(resolvedUrl)) {
    const idx = url.toString().search(/https?:/i)
    if (idx !== -1) {
      let candidate = url.toString().substring(idx)
      for (let i = 0; i < 6 && !/^https?:\/\//i.test(candidate); i++) {
        try {
          candidate = decodeURIComponent(candidate)
        } catch (e) {
          break
        }
      }
      if (/^https?:\/\//i.test(candidate)) {
        resolvedUrl = candidate
      }
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log('[image-proxy] resolvedUrl=', sanitizeForLog(resolvedUrl))
  }

  if (metadata.blockId || metadata.pageId || metadata.property) {
    if (process.env.NODE_ENV !== 'production') {
      console.log('[image-proxy] metadata=', metadata)
    }
  }

  // Heuristic: recover missing X-Amz params from a partially-encoded raw input
  try {
    if (resolvedUrl.includes('X-Amz-Algorithm') && !resolvedUrl.includes('X-Amz-Signature')) {
      const raw = String(url)
      let decodedRaw = raw
      try {
        decodedRaw = decodeURIComponent(raw)
      } catch {
        // ignore decode errors and fall back to raw
      }

      const amzMatches = decodedRaw.match(/(X-Amz-[A-Za-z0-9_-]+=[^&\s]+)/g)
      if (amzMatches && amzMatches.length) {
        try {
          const u = new URL(resolvedUrl)
          const existing = new Set(Array.from(u.searchParams.keys()))

          for (const token of amzMatches) {
            const [k, ...rest] = token.split('=')
            const v = rest.join('=')
            if (!existing.has(k)) {
              u.searchParams.append(k, v)
            }
          }

          const merged = u.toString()
          if (process.env.NODE_ENV !== 'production') {
            console.log('[image-proxy] heuristic: merged additional X-Amz params into resolvedUrl')
          }
          resolvedUrl = merged
        } catch (e) {
          if (process.env.NODE_ENV !== 'production') {
            console.log('[image-proxy] heuristic merge failed', e && (e as Error).message)
          }
        }
      }
    }
  } catch (e) {
    if (process.env.NODE_ENV !== 'production') {
      console.log('[image-proxy] heuristic step error', e && (e as Error).message)
    }
  }

  let parsedUrl: URL
  try {
    parsedUrl = validateImageSource(resolvedUrl, 'image URL')
  } catch (error) {
    if (error instanceof Error && error.message.includes('protocol')) {
      return res.status(403).json({ error: 'Protocol not allowed' })
    }
    if (error instanceof Error && error.message.includes('host')) {
      return res.status(403).json({ error: 'Host not allowed' })
    }
    return res.status(400).json({ error: 'Invalid URL' })
  }
  resolvedUrl = parsedUrl.toString()

  // BLOB cache check for legacy url= requests that contain a stable S3 UUID
  const legacyS3Id = getTrustedS3ImageId(resolvedUrl)
  const legacyCacheKey = legacyS3Id ? s3CacheKey(legacyS3Id) : null
  if (legacyCacheKey) {
    try {
      const cached = await imageBlobCache.get(legacyCacheKey)
      if (cached) {
        return sendImage(res, cached)
      }
    } catch {
      // non-fatal
    }
  }

  const refreshDiagnostics: { attempted: boolean; success: boolean; via?: string } = {
    attempted: false,
    success: false,
  }

  let lastStatus: number | null = null
  try {
    let image: { buffer: Buffer; contentType: string } | null = null
    let lastError: unknown
    let currentUrl = resolvedUrl

    const maxAttempts = 3
    let attempt = 1

    while (attempt <= maxAttempts) {
      let imageResponse: Response | undefined
      try {
        imageResponse = await safeFetch(currentUrl)
        lastStatus = imageResponse.status
      } catch (err) {
        lastError = err
        lastStatus = null
        imageResponse = undefined
      }

      if (imageResponse?.ok) {
        try {
          image = await readImageResponseBody(imageResponse)
          resolvedUrl = currentUrl
          break
        } catch (err) {
          lastError = err
          break
        }
      }

      const status = imageResponse?.status
      if (!refreshDiagnostics.attempted && shouldAttemptRefresh(status, metadata)) {
        refreshDiagnostics.attempted = true
        const refreshed = await refreshImageUrlFromNotion(metadata, legacyS3Id)
        if (refreshed.url && refreshed.url !== currentUrl) {
          try {
            const validatedRefreshed = validateImageSource(refreshed.url, 'refreshed image URL')
            refreshDiagnostics.success = true
            refreshDiagnostics.via = refreshed.via
            currentUrl = validatedRefreshed.toString()
            resolvedUrl = currentUrl
            lastError = undefined
            if (process.env.NODE_ENV !== 'production') {
              console.log('[image-proxy] refreshed image URL from Notion', {
                via: refreshed.via,
                blockId: metadata.blockId,
                pageId: metadata.pageId,
                property: metadata.property,
              })
            }
            continue
          } catch {
            lastError = new Error('Refreshed URL failed allow-list validation')
          }
        }
      }

      if (imageResponse && !imageResponse.ok) {
        lastError = new Error(`HTTP ${imageResponse.status}`)
      }

      if (attempt >= maxAttempts) {
        break
      }

      await new Promise((resolve) => setTimeout(resolve, Math.pow(2, attempt) * 100))
      attempt += 1
    }

    if (!image) {
      throw lastError || new Error('Failed to fetch image')
    }

    // Populate BLOB cache for any legacy url= requests that contain an S3 UUID
    // so subsequent kind=s3 requests immediately get a cache HIT.
    if (legacyCacheKey) {
      imageBlobCache
        .set(legacyCacheKey, image.buffer, image.contentType, getImageCacheTtl({ id: legacyS3Id ?? undefined }))
        .catch(() => {})
    }

    return sendImage(res, image)
  } catch (error) {
    console.error('Error proxying image:', error)

    try {
      const logFile = resolveLogFile('image-proxy-errors.jsonl')
      const record = {
        timestamp: new Date().toISOString(),
        ip: getRequestIp(req),
        receivedUrl: sanitizeForLog(url),
        rawRequestUrl: sanitizeForLog(String(req.url)),
        finalUrl: sanitizeForLog(finalUrl),
        resolvedUrl: sanitizeForLog(resolvedUrl),
        maskedResolvedUrl: maskPresignedUrl(resolvedUrl),
        status: lastStatus,
        message: error instanceof Error ? error.message : String(error),
        stack: error && (error as any).stack ? String((error as any).stack).slice(0, 2000) : undefined,
        userAgent: req.headers['user-agent'],
        metadata,
        refresh: refreshDiagnostics,
      }
      appendJsonLog(logFile, record)
    } catch (fsErr) {
      errorLog('[image-proxy] failed to write error log', fsErr)
    }
    try {
      const slackWebhook = process.env.SLACK_WEBHOOK
      if (slackWebhook) {
        try {
          const rawRequestUrl = sanitizeForLog(String(req.url))
          const metaParts: string[] = []
          if (metadata.blockId) metaParts.push(`blockId=${metadata.blockId}`)
          if (metadata.pageId) metaParts.push(`pageId=${metadata.pageId}`)
          if (metadata.property) metaParts.push(`property=${metadata.property}`)
          const metaLine = metaParts.length ? `\n• meta: ${metaParts.join(', ')}` : ''
          const refreshLine = refreshDiagnostics.attempted
            ? `\n• refresh: ${refreshDiagnostics.success ? `success via ${refreshDiagnostics.via}` : 'attempted but failed'}`
            : ''
          const maskedResolved = maskPresignedUrl(resolvedUrl)
          const slackBody = {
            text: `:warning: image-proxy failed\n• requested: ${rawRequestUrl}\n• resolved: ${maskedResolved}\n• message: ${error instanceof Error ? error.message : String(error)}${metaLine}${refreshLine}`,
          }
          fetch(slackWebhook, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(slackBody),
          }).catch((e) => console.log('[image-proxy] slack notify failed', e && (e as Error).message))
        } catch (e) {
          console.log('[image-proxy] slack notify error', e && (e as Error).message)
        }
      }
    } catch (e) {
      console.log('[image-proxy] slack notify outer error', e && (e as Error).message)
    }

    try {
      return sendPlaceholder(res, 200, 'public, max-age=600, s-maxage=600')
    } catch {
      return res.status(500).json({ error: 'Failed to proxy image' })
    }
  }
}

// Disable body parser for this API route (we're handling binary data)
export const config = {
  api: {
    bodyParser: false,
    responseLimit: '16mb',
  },
}
