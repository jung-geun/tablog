// A post URL answers with its Markdown export when the client lists text/markdown
// and does not list text/html before it. Browsers never send text/markdown.
const POST_ROUTE = "/:slug((?!(?:about|search|series|graph|ontology|api|404|500|_next)$)[^/.]+)"
const PREFERS_MARKDOWN =
  "(?!.*text/html.*text/markdown).*text/markdown(?!\\s*;\\s*q=0(?:\\.0*)?\\s*(?:,|$)).*"

module.exports = {
  output: 'standalone',
  compiler: {
    emotion: true,
  },
  experimental: {
    turbopackSourceMaps: false,
  },
  async redirects() {
    return [
      {
        source: "/security.txt",
        destination: "/.well-known/security.txt",
        permanent: true,
      },
    ]
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/health", destination: "/api/health" },
        { source: "/robots.txt", destination: "/api/robots" },
        { source: "/llms.txt", destination: "/api/llms" },
        { source: "/:key([a-fA-F0-9]{8,128})\\.txt", destination: "/api/indexnow-key?key=:key" },
        { source: "/:slug\\.md", destination: "/api/markdown/:slug" },
        {
          source: POST_ROUTE,
          has: [{ type: "header", key: "accept", value: PREFERS_MARKDOWN }],
          destination: "/api/markdown/:slug",
        },
      ],
      afterFiles: [],
      fallback: [],
    }
  },
  async headers() {
    // CSP — Report-Only 모드로 시작. 브라우저 콘솔에서 위반 사항 모니터링 후
    // 안정되면 헤더 키를 'Content-Security-Policy'로 바꿔 enforce로 전환.
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.googletagmanager.com https://*.google-analytics.com https://*.googlesyndication.com https://*.doubleclick.net https://*.googleadservices.com https://*.adtrafficquality.google https://www.google.com https://utteranc.es https://cdn.jsdelivr.net",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
      "connect-src 'self' https://*.google-analytics.com https://*.googletagmanager.com https://*.doubleclick.net https://*.googlesyndication.com https://*.adtrafficquality.google",
      "media-src 'self' blob: https://*.amazonaws.com https://prod-files-secure.s3.us-west-2.amazonaws.com",
      "frame-src 'self' https://utteranc.es https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net https://*.googleadservices.com https://*.googletagmanager.com https://*.adtrafficquality.google https://www.youtube.com https://www.youtube-nocookie.com https://open.spotify.com https://gist.github.com",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; ')

    const securityHeaders = [
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      { key: 'Content-Security-Policy-Report-Only', value: csp },
    ]
    return [
      {
        source: "/runtime-config.js",
        headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }],
      },
      { source: "/:path*", headers: securityHeaders },
      { source: POST_ROUTE, headers: [{ key: "Vary", value: "Accept" }] },
    ]
  },
  images: {
    localPatterns: [
      { pathname: '/api/image-proxy' },
    ],
    remotePatterns: [
      { protocol: 'https', hostname: 'www.notion.so' },
      { protocol: 'https', hostname: 'lh5.googleusercontent.com' },
      { protocol: 'https', hostname: 'us-west-2.amazonaws.com' },
      { protocol: 'https', hostname: 's3.us-west-2.amazonaws.com' },
      { protocol: 'https', hostname: 's3-us-west-2.amazonaws.com' },
      { protocol: 'https', hostname: 'prod-files-secure.s3.us-west-2.amazonaws.com' },
    ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [320, 480, 640, 828, 1080, 1280, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256],
    minimumCacheTTL: 86400,
  },
  // Generate 404 page instead of failing build for missing pages
  generateBuildId: async () => {
    return `build-${ Date.now() }`
  },
  // Error handling during static generation
  onDemandEntries: {
    maxInactiveAge: 60 * 1000,
    pagesBufferLength: 2,
  }
}
