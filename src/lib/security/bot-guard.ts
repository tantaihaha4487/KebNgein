/**
 * Edge-safe crawler/bot classification for Middleware and robots.ts.
 *
 * Keeps KebNgein unindexed and unscraped by search engines, AI crawlers, and
 * automated SEO/scraping bots, while allowing legitimate browsers, social
 * link-preview fetchers (LINE, Discord, etc.), and Google Search crawlers on
 * the public sign-in page (/) so Google can read `X-Robots-Tag: noindex`.
 */

// Only this synthetic, static image is public for homepage link previews.
export const PUBLIC_LINK_PREVIEW_IMAGE_PATH = "/og/kebngein-line-cover-02.png";

export const X_ROBOTS_TAG_VALUE =
  "noindex, nofollow, noarchive, nosnippet, noimageindex, noydir";

export const BOT_BLOCK_RESPONSE_HEADERS: Record<string, string> = {
  "X-Robots-Tag": X_ROBOTS_TAG_VALUE,
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Content-Type-Options": "nosniff",
  "Content-Type": "text/plain; charset=utf-8",
};

const SOCIAL_PREVIEW_BOT_PATTERNS = [
  "line/",
  "line-poker",
  "discordbot",
  "facebookexternalhit",
  "facebot",
  "slackbot",
  "telegrambot",
  "whatsapp",
  "twitterbot",
] as const;

/**
 * Google Search & inspection crawlers allowed to read ONLY `/` (public sign-in)
 * so they observe HTTP 200 + `X-Robots-Tag: noindex` and drop the URL from search.
 * AI-training crawlers like `Google-Extended` intentionally stay blocked everywhere.
 */
export const GOOGLE_SEARCH_CRAWLERS = [
  "Googlebot",
  "Googlebot-Image",
  "Googlebot-News",
  "Googlebot-Video",
  "GoogleOther",
  "Google-InspectionTool",
] as const;

export const EXPLICIT_DISALLOWED_BOTS = [
  "Google-Extended",
  "AdsBot-Google",
  "Mediapartners-Google",
  "APIs-Google",
  "Bingbot",
  "msnbot",
  "DuckDuckBot",
  "Baiduspider",
  "YandexBot",
  "Applebot",
  "Applebot-Extended",
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "PerplexityBot",
  "Perplexity-User",
  "CCBot",
  "Bytespider",
  "Amazonbot",
  "meta-externalagent",
  "meta-externalfetcher",
  "FacebookBot",
  "Diffbot",
  "Cohere-ai",
  "YouBot",
  "AI2Bot",
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "BLEXBot",
  "DataForSeoBot",
  "PetalBot",
  "ia_archiver",
] as const;

const GOOGLE_SEARCH_CRAWLER_SIGNATURES = GOOGLE_SEARCH_CRAWLERS.map((name) => name.toLowerCase());

const BLOCKED_CRAWLER_SIGNATURES = [
  ...GOOGLE_SEARCH_CRAWLER_SIGNATURES,
  ...EXPLICIT_DISALLOWED_BOTS.map((name) => name.toLowerCase()),
  "storebot-google",
  "adidxbot",
  "bingpreview",
  "slurp",
  "yandeximages",
  "yandexaccessibilitybot",
  "sogou",
  "exabot",
  "seznambot",
  "qwantify",
  "mojeekbot",
  "claude-user",
  "omgili",
  "omgilibot",
  "timpibot",
  "webzio-extended",
  "img2dataset",
  "deepseekbot",
  "mistralai-user",
  "duckassistbot",
  "rogerbot",
  "serpstatbot",
  "screaming frog",
  "archive.org_bot",
  "scrapy",
  "httrack",
  "nutch",
  "heritrix",
  "megaindex",
] as const;

export function isSocialPreviewUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return SOCIAL_PREVIEW_BOT_PATTERNS.some((pattern) => ua.includes(pattern));
}

export function isGoogleSearchCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  if (isSocialPreviewUserAgent(ua)) return false;
  return GOOGLE_SEARCH_CRAWLER_SIGNATURES.some((signature) => ua.includes(signature));
}

export function isBlockedCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  if (isSocialPreviewUserAgent(ua)) return false;
  return BLOCKED_CRAWLER_SIGNATURES.some((signature) => ua.includes(signature));
}

export function shouldBlockCrawlerRequest(
  userAgent: string | null | undefined,
  pathname: string,
): boolean {
  if (isSocialPreviewUserAgent(userAgent)) return false;
  if (isGoogleSearchCrawlerUserAgent(userAgent)) {
    return pathname !== "/";
  }
  return isBlockedCrawlerUserAgent(userAgent);
}
