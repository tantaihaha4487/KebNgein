import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NextRequest, type NextFetchEvent } from "next/server";
import nextConfig from "../../next.config";
import robots from "@/app/robots";
import { authConfig } from "@/lib/auth/auth.config";
import {
  BOT_BLOCK_RESPONSE_HEADERS,
  EXPLICIT_DISALLOWED_BOTS,
  GOOGLE_SEARCH_CRAWLERS,
  PUBLIC_LINK_PREVIEW_IMAGE_PATH,
  X_ROBOTS_TAG_VALUE,
  isBlockedCrawlerUserAgent,
  isGoogleSearchCrawlerUserAgent,
  isSocialPreviewUserAgent,
  shouldBlockCrawlerRequest,
} from "@/lib/security/bot-guard";

function createFetchEvent(): NextFetchEvent {
  return {
    waitUntil: () => {},
    passThroughOnException: () => {},
    sourcePage: "/",
  } as unknown as NextFetchEvent;
}

describe("bot-guard User-Agent classification", () => {
  test("blocks search engines, AI crawlers, and SEO scrapers", () => {
    const blockedAgents = [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Googlebot-Image/1.0",
      "Google-Extended",
      "Mozilla/5.0 (compatible; Bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)",
      "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)",
      "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
      "anthropic-ai",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
      "CCBot/2.0 (https://commoncrawl.org/faq/)",
      "Bytespider",
      "Amazonbot/0.1",
      "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
      "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
      "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
      "Scrapy/2.11.0 (+https://scrapy.org)",
      "ia_archiver",
    ];

    for (const ua of blockedAgents) {
      assert.equal(isBlockedCrawlerUserAgent(ua), true, `Expected bot UA to be blocked: ${ua}`);
    }
  });

  test("allows Google Search crawlers only on / while keeping AI crawlers blocked everywhere", () => {
    for (const bot of GOOGLE_SEARCH_CRAWLERS) {
      assert.equal(isGoogleSearchCrawlerUserAgent(bot), true, `Expected Google Search UA: ${bot}`);
      assert.equal(shouldBlockCrawlerRequest(bot, "/"), false, `Expected ${bot} allowed on /`);
      assert.equal(shouldBlockCrawlerRequest(bot, "/dashboard"), true, `Expected ${bot} blocked on /dashboard`);
      assert.equal(shouldBlockCrawlerRequest(bot, "/api/admin/65/settings"), true, `Expected ${bot} blocked on API`);
    }

    for (const aiOrScraper of [
      "Google-Extended",
      "GPTBot/1.2",
      "ClaudeBot/1.0",
      "AhrefsBot/7.0",
    ]) {
      assert.equal(isGoogleSearchCrawlerUserAgent(aiOrScraper), false);
      assert.equal(shouldBlockCrawlerRequest(aiOrScraper, "/"), true, `Expected ${aiOrScraper} blocked on /`);
      assert.equal(shouldBlockCrawlerRequest(aiOrScraper, "/dashboard"), true);
    }
  });

  test("allows legitimate browsers, Playwright, and empty User-Agent", () => {
    const allowedAgents = [
      "",
      null,
      undefined,
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
    ];

    for (const ua of allowedAgents) {
      assert.equal(isBlockedCrawlerUserAgent(ua), false, `Expected UA to be allowed: ${String(ua)}`);
      assert.equal(shouldBlockCrawlerRequest(ua, "/"), false);
    }
  });

  test("allows social link-preview bots including LINE preview so shared login links render cleanly", () => {
    const socialAgents = [
      "Linespider/1.0 Line/14.2.0",
      "facebookexternalhit/1.1;line-poker/1.0",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "TelegramBot (like TwitterBot)",
      "WhatsApp/2.23.20.0 A",
      "Twitterbot/1.0",
    ];

    for (const ua of socialAgents) {
      assert.equal(isSocialPreviewUserAgent(ua), true, `Expected social preview UA: ${ua}`);
      assert.equal(isBlockedCrawlerUserAgent(ua), false, `Expected social preview UA not to be blocked: ${ua}`);
      assert.equal(shouldBlockCrawlerRequest(ua, "/"), false);
    }
  });

  test("exports strict X-Robots-Tag response headers", () => {
    assert.match(X_ROBOTS_TAG_VALUE, /noindex/);
    assert.match(X_ROBOTS_TAG_VALUE, /nofollow/);
    assert.match(X_ROBOTS_TAG_VALUE, /noarchive/);
    assert.match(X_ROBOTS_TAG_VALUE, /nosnippet/);
    assert.match(X_ROBOTS_TAG_VALUE, /noimageindex/);
    assert.equal(BOT_BLOCK_RESPONSE_HEADERS["X-Robots-Tag"], X_ROBOTS_TAG_VALUE);
    assert.match(BOT_BLOCK_RESPONSE_HEADERS["Cache-Control"], /no-store/);
  });
});

describe("robots.txt, next.config headers, and middleware enforcement", () => {
  test("exposes only the homepage cover to signed-out preview fetchers", () => {
    const lineAgent = "Linespider/1.0 Line/14.2.0";
    const requestFor = (path: string) => new NextRequest(`https://kebngein.example${path}`, {
      headers: { "user-agent": lineAgent },
    });

    assert.equal(authConfig.callbacks.authorized({ auth: null, request: requestFor(PUBLIC_LINK_PREVIEW_IMAGE_PATH) }), true);
    assert.equal(shouldBlockCrawlerRequest(lineAgent, PUBLIC_LINK_PREVIEW_IMAGE_PATH), false);
    assert.equal(shouldBlockCrawlerRequest("Googlebot-Image/1.0", PUBLIC_LINK_PREVIEW_IMAGE_PATH), true);
    assert.equal(authConfig.callbacks.authorized({ auth: null, request: requestFor("/og/private.png") }), false);
    assert.equal(authConfig.callbacks.authorized({ auth: null, request: requestFor("/dashboard") }), false);
  });

  test("allows Google Search bots on / only while disallowing internal routes and explicit AI/SEO bots", () => {
    const config = robots();
    assert.equal(config.sitemap, undefined);
    assert.ok(Array.isArray(config.rules));

    const wildcardRule = config.rules.find((r) => r.userAgent === "*");
    assert.deepEqual(wildcardRule, { userAgent: "*", disallow: "/" });

    for (const bot of GOOGLE_SEARCH_CRAWLERS) {
      const rule = config.rules.find((r) => r.userAgent === bot);
      assert.deepEqual(
        rule,
        { userAgent: bot, allow: "/$", disallow: "/" },
        `Expected Allow: /$ + Disallow: / rule for ${bot}`,
      );
    }

    for (const bot of EXPLICIT_DISALLOWED_BOTS) {
      const rule = config.rules.find((r) => r.userAgent === bot);
      assert.deepEqual(rule, { userAgent: bot, disallow: "/" }, `Missing Disallow: / rule for ${bot}`);
    }
  });

  test("next.config.ts sets font CORS headers and global X-Robots-Tag anti-indexing header", async () => {
    assert.equal(typeof nextConfig.headers, "function");
    const rules = await nextConfig.headers!();
    const fontsCors = rules.find((r) => r.source === "/fonts/:file(.*\\.woff2)");
    assert.ok(fontsCors);
    assert.deepEqual(
      fontsCors.headers.find((h) => h.key === "Access-Control-Allow-Origin"),
      { key: "Access-Control-Allow-Origin", value: "*" },
    );

    const catchAll = rules.find((r) => r.source === "/(.*)");
    assert.ok(catchAll);
    assert.deepEqual(
      catchAll.headers.find((h) => h.key === "X-Robots-Tag"),
      { key: "X-Robots-Tag", value: X_ROBOTS_TAG_VALUE },
    );
  });

  test("middleware excludes /robots.txt and /fonts/, allows Googlebot on /, blocks crawlers on internal paths & AI bots", async () => {
    const prevSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "test-secret-for-middleware-unit-check-1234";
    const { config: middlewareConfig, middleware } = await import("@/middleware");
    const matcherRegex = new RegExp(`^${middlewareConfig.matcher[0]}$`);
    assert.equal(matcherRegex.test("/robots.txt"), false);
    assert.equal(matcherRegex.test("/fonts/noto-sans-thai.woff2"), false);
    assert.equal(matcherRegex.test("/manifest.webmanifest"), false);
    assert.equal(matcherRegex.test("/"), true);

    try {
      const googleRootRes = await middleware(
        new NextRequest("http://localhost:3000/", {
          headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
        }),
        createFetchEvent(),
      );
      assert.notEqual(googleRootRes?.status, 403);

      for (const blockedPath of ["/dashboard", "/api/member/payments/123"]) {
        const googleInternalRes = await middleware(
          new NextRequest(`http://localhost:3000${blockedPath}`, {
            headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
          }),
          createFetchEvent(),
        );
        assert.ok(googleInternalRes instanceof Response);
        assert.equal(googleInternalRes.status, 403);
        assert.equal(googleInternalRes.headers.get("X-Robots-Tag"), X_ROBOTS_TAG_VALUE);
      }

      for (const blockedBot of ["GPTBot/1.2", "Google-Extended"]) {
        const aiRes = await middleware(
          new NextRequest("http://localhost:3000/", {
            headers: { "user-agent": blockedBot },
          }),
          createFetchEvent(),
        );
        assert.ok(aiRes instanceof Response);
        assert.equal(aiRes.status, 403);
        assert.equal(aiRes.headers.get("X-Robots-Tag"), X_ROBOTS_TAG_VALUE);
      }

      const lineRes = await middleware(
        new NextRequest("http://localhost:3000/", {
          headers: { "user-agent": "facebookexternalhit/1.1;line-poker/1.0" },
        }),
        createFetchEvent(),
      );
      assert.notEqual(lineRes?.status, 403);

      const browserRes = await middleware(
        new NextRequest("http://localhost:3000/", {
          headers: {
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          },
        }),
        createFetchEvent(),
      );
      assert.notEqual(browserRes?.status, 403);

      const cronRes = await middleware(
        new NextRequest("http://localhost:3000/api/cron/run-due-cycles", {
          headers: { "user-agent": "Googlebot/2.1" },
        }),
        createFetchEvent(),
      );
      assert.notEqual(cronRes?.status, 403);
    } finally {
      if (prevSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prevSecret;
    }
  });
});
