import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import { commonPrivacyMessages } from "@/i18n/messages/th/common/privacy";
import { authConfig } from "@/lib/auth/auth.config";
import {
  DEFAULT_PRIVACY_CONTACT_EMAIL,
  PDPA_CONSENT_TEXT_TH,
  PDPA_CONSENT_VERSION,
} from "@/lib/constants";
import { shouldBlockCrawlerRequest } from "@/lib/security/bot-guard";

describe("PDPA v1.2 public notice, billing consent v1.1 and reference PDFs", () => {
  test("PDPA consent version is 1.1 and cites statute, retention, third parties, and rights", () => {
    assert.equal(PDPA_CONSENT_VERSION, "1.1");
    assert.equal(DEFAULT_PRIVACY_CONTACT_EMAIL, "support@otamunic.app");
    assert.match(PDPA_CONSENT_TEXT_TH, /2562/);
    assert.match(PDPA_CONSENT_TEXT_TH, /มาตรา 23/);
    assert.match(PDPA_CONSENT_TEXT_TH, /1 ปี/);
    assert.match(PDPA_CONSENT_TEXT_TH, /Google/);
    assert.match(PDPA_CONSENT_TEXT_TH, /Resend/);
    assert.match(PDPA_CONSENT_TEXT_TH, /Cloudflare/);
    assert.match(PDPA_CONSENT_TEXT_TH, /support@otamunic\.app/);
    assert.match(PDPA_CONSENT_TEXT_TH, /pdpc\.or\.th/);
    assert.match(PDPA_CONSENT_TEXT_TH, /ubu\.ac\.th\/web\/ubuprivacy/);
    assert.match(commonPrivacyMessages.sec6HowToExercise, /support@otamunic\.app/);
  });

  test("optional DSSI activities are a separate purpose, not covered by billing consent", () => {
    assert.match(commonPrivacyMessages.versionBadge, /เวอร์ชัน 1\.2/);
    assert.equal(PDPA_CONSENT_VERSION, "1.1", "Public notice revision must not widen billing consent");
    assert.match(PDPA_CONSENT_TEXT_TH, /ไม่ครอบคลุมกิจกรรมอื่นของสาขา/);
    assert.match(PDPA_CONSENT_TEXT_TH, /จะไม่กระทบสิทธิ์การใช้ KebNgein/);
    assert.match(commonPrivacyMessages.sec3ActivityBody, /มาตรา 21–23/);
    assert.match(commonPrivacyMessages.sec3ActivityBody, /ขอความยินยอมแยกต่างหาก/);
    assert.match(commonPrivacyMessages.sec3ActivityBody, /ผู้รับ และระยะเวลาเก็บรักษาเป็นรายกิจกรรม/);
    assert.match(commonPrivacyMessages.sec3ActivityBody, /จะไม่กระทบสิทธิ์การใช้ KebNgein/);
    assert.match(commonPrivacyMessages.sec3ActivityLimit, /ไม่รวมข้อมูลการเงินหรือหลักฐานสลิป/);
    assert.match(commonPrivacyMessages.sec3ActivityLimit, /ไม่ใช่การอนุญาตให้ส่งออกรายชื่อโดยอัตโนมัติ/);
    assert.match(commonPrivacyMessages.sec3ActivityLimit, /ยังไม่มีระบบรับความยินยอมสำหรับกิจกรรมแยกในแอป/);
  });

  test("all three official PDPA reference PDFs exist locally with valid PDF headers", () => {
    const pdfs = [
      "pdpa-act-2562.pdf",
      "ubu-pdpa-notice-2569.pdf",
      "ubu-student-privacy-notice.pdf",
    ];
    for (const file of pdfs) {
      const fullPath = path.join(process.cwd(), "public", "privacy-docs", file);
      const buf = readFileSync(fullPath);
      assert.ok(buf.byteLength > 10_000, `${file} should be a non-empty PDF`);
      assert.equal(buf.subarray(0, 5).toString("ascii"), "%PDF-", `${file} must have %PDF- signature`);
    }
  });

  test("/privacy and /privacy-docs/* allow unauthenticated browsers while staying blocked for bots", () => {
    for (const publicPath of ["/privacy", "/privacy-docs/pdpa-act-2562.pdf"]) {
      const allowed = authConfig.callbacks.authorized({
        auth: null,
        request: new NextRequest(`http://localhost:3000${publicPath}`) as never,
      });
      assert.equal(allowed, true, `${publicPath} should be publicly readable`);
      assert.equal(shouldBlockCrawlerRequest("GPTBot/1.2", publicPath), true);
      assert.equal(shouldBlockCrawlerRequest("Mozilla/5.0 (compatible; Googlebot/2.1)", publicPath), true);
    }
  });
});
