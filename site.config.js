const CONFIG = {
  // profile setting (required)
  profile: {
    name: "jung-geun",
    image: "/avatar.svg", // If you want to create your own notion avatar, check out https://notion-avatar.vercel.app
    role: "system developer",
    bio: "I develop everything using everything.",
    email: "pieroot@konkuk.ac.kr",
    linkedin: "pieroot",
    github: "jung-geun", // Contact link and About-page contribution graph
    instagram: "__jung__02",
  },
  projects: [
    {
      name: `Tablog`,
      href: "https://github.com/jung-geun/tablog",
    },
    {
      name: `openstack-afterglow`,
      href: "https://github.com/jung-geun/openstack-afterglow",
    },
    {
      name: `NFD2NFC`,
      href: "https://github.com/jung-geun/NFD2NFC",
    },
    {
      name: `animal-pose-classification`,
      href: "https://github.com/jung-geun/animal-pose-classification",
    },
  ],
  // blog setting (required)
  blog: {
    title: "pieroot log",
    description: "시스템 개발자 jung-geun의 기술 블로그. 개발 과정에서 배운 내용과 논문, 프로젝트 기록을 공유합니다.",
    theme: "one-dark-pro-mix", // 'one-dark-pro-mix' | 'dark-modern' | 'light-modern' | 'system'
  },

  // CONFIG configration (required)
  link: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  since: 2026, // If leave this empty, current year will be used.
  lang: "ko-KR",
  timeZone: "Asia/Seoul",

  // notion configuration (required)
  notionConfig: {
    dataSourceId: process.env.NOTION_DATASOURCE_ID,
  },

  // plugin configuration (optional)
  googleAnalytics: {
    enable: true,
    config: {
      measurementId: process.env.NEXT_PUBLIC_GOOGLE_MEASUREMENT_ID || "",
    },
  },
  googleAdsense: {
    enable: process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_DISABLE !== "true",
    config: {
      client:
        process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_CLIENT || "",
      mode: process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_MODE || "auto",
      // Operator confirmation only: keep Auto ads ON, Banner/Multiplex and text ad intents OFF.
      // Keep this site's Auto optimize OFF too; verify settings before confirming. Not a Google API.
      autoAdsInPageDisabledConfirmed:
        process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_AUTO_ADS_IN_PAGE_DISABLED_CONFIRMED === "true",
      // Operator confirmation only: turn Auto ads OFF in AdSense before enabling manual units.
      // The SDK can still inject Auto ads if the account setting remains on.
      autoAdsDisabledConfirmed:
        process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_AUTO_ADS_DISABLED_CONFIRMED === "true",
      // Display ad unit slot IDs (AdSense > Ads > By ad unit > Display). "" = slot not rendered.
      slots: {
        article: (process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_ARTICLE_SLOT || "").trim(),
        postBottom: (process.env.NEXT_PUBLIC_GOOGLE_ADSENSE_POST_BOTTOM_SLOT || "").trim(),
      },
    },
  },
  notionComments: {
    enable: process.env.NEXT_PUBLIC_NOTION_COMMENTS_ENABLE === "true",
    cacheTtlSec: 45,
  },
  utterances: {
    enable: Boolean(process.env.NEXT_PUBLIC_UTTERANCES_REPO),
    config: {
      repo: process.env.NEXT_PUBLIC_UTTERANCES_REPO || "",
      "issue-term": "og:title",
      label: "💬 Utterances",
    },
  },
  cusdis: {
    enable: false,
    config: {
      host: "https://cusdis.com",
      appid: "", // Embed Code -> data-app-id value
    },
  },
  // About is a permanent top-level document in the editor chrome.
  aboutSlug: "backend-ai-infrastructure-developer",

  // stack/skills for About page widget (optional — remove to hide StackGrid)
  stack: {
    Languages:   ["TypeScript", "Python", "Go", "Bash", "Rust", "C/C++", "SQL", "PHP", "Java"],
    Infra:       ["OpenStack", "Kubernetes", "Docker", "Ceph", "GCP"],
    "AI / ML":   ["TensorFlow", "PyTorch", "Transformers", "DCGM"],
    Observability: ["Prometheus", "Grafana", "OpenSearch"],
    Editors:     ["vim", "VS Code"],
    OS:          ["Ubuntu", "CentOS", "macOS"],
  },

  isProd: process.env.NODE_ENV === "production",
  // revalidate time (in seconds) for ISR on pages like [slug] and index.
  // Can be configured via environment variable REVALIDATE_HOURS (e.g., 6 or 12).
  revalidateTime: (function () {
    const hours = parseInt(process.env.REVALIDATE_HOURS || process.env.NEXT_PUBLIC_REVALIDATE_HOURS || '6', 10)
    if (Number.isNaN(hours) || hours <= 0) return 6 * 3600
    return hours * 3600
  })(),
}

module.exports = { CONFIG }
