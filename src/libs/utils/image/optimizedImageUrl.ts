import { IMAGE_PROXY_PATH } from "./proxyUtils"

// Must be one of images.deviceSizes in next.config.js. Twice the article column.
const WIDTH = 1920

/**
 * Serve proxied raster images in the body as AVIF/WebP. The original file name
 * decides: SVG is rejected by the optimizer and GIFs would gain nothing.
 */
export function optimizedImageUrl(originalUrl: string, proxiedUrl: string): string {
  if (!proxiedUrl.startsWith(`${IMAGE_PROXY_PATH}?`)) return proxiedUrl
  try {
    if (!/\.(?:png|jpe?g|webp)$/i.test(new URL(originalUrl).pathname)) return proxiedUrl
  } catch {
    return proxiedUrl
  }
  return `/_next/image?url=${encodeURIComponent(proxiedUrl)}&w=${WIDTH}&q=75`
}
