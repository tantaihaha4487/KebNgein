import assert from "node:assert/strict";
import test from "node:test";
import {
  SUPPORT_CONTACT_MAX_LENGTH,
  parseSupportContact,
  resolvePrivacyContact,
  validateSupportContact,
} from "@/lib/settings/support-contact";

test("an empty contact is hidden", () => {
  assert.deepEqual(parseSupportContact(""), { kind: "none" });
  assert.deepEqual(parseSupportContact("   "), { kind: "none" });
  assert.deepEqual(parseSupportContact(undefined), { kind: "none" });
});

test("https links and e-mail addresses become links", () => {
  assert.deepEqual(parseSupportContact(" https://line.me/ti/g2/abc "), {
    kind: "link",
    href: "https://line.me/ti/g2/abc",
    text: "https://line.me/ti/g2/abc",
  });
  assert.deepEqual(parseSupportContact("admin@ubu.ac.th"), {
    kind: "link",
    href: "mailto:admin@ubu.ac.th",
    text: "admin@ubu.ac.th",
  });
  assert.deepEqual(parseSupportContact("mailto:admin@ubu.ac.th"), {
    kind: "link",
    href: "mailto:admin@ubu.ac.th",
    text: "admin@ubu.ac.th",
  });
});

test("anything else stays plain text and never becomes a link", () => {
  assert.deepEqual(parseSupportContact("LINE: @kebngein"), { kind: "text", text: "LINE: @kebngein" });
  assert.deepEqual(parseSupportContact("javascript:alert(1)"), { kind: "text", text: "javascript:alert(1)" });
});

test("validation rejects unsafe schemes and over-long values", () => {
  assert.equal(validateSupportContact(""), null);
  assert.equal(validateSupportContact("https://line.me/ti/g2/abc"), null);
  assert.equal(validateSupportContact("LINE: @kebngein"), null);
  assert.match(validateSupportContact("javascript:alert(1)") ?? "", /https:\/\//);
  assert.match(validateSupportContact("data:text/html,hi") ?? "", /https:\/\//);
  assert.match(validateSupportContact("x".repeat(SUPPORT_CONTACT_MAX_LENGTH + 1)) ?? "", /ไม่เกิน/);
});

test("resolvePrivacyContact falls back to central email when empty and keeps it visible for non-email channels", () => {
  assert.deepEqual(resolvePrivacyContact(""), {
    primaryContact: {
      kind: "link",
      href: "mailto:support@otamunic.app",
      text: "support@otamunic.app",
    },
    centralEmailContact: {
      kind: "link",
      href: "mailto:support@otamunic.app",
      text: "support@otamunic.app",
    },
    isFallback: true,
    showSeparateCentralEmail: false,
  });

  assert.deepEqual(resolvePrivacyContact("https://line.me/ti/g2/abc"), {
    primaryContact: {
      kind: "link",
      href: "https://line.me/ti/g2/abc",
      text: "https://line.me/ti/g2/abc",
    },
    centralEmailContact: {
      kind: "link",
      href: "mailto:support@otamunic.app",
      text: "support@otamunic.app",
    },
    isFallback: false,
    showSeparateCentralEmail: true,
  });

  assert.deepEqual(resolvePrivacyContact("support@otamunic.app"), {
    primaryContact: {
      kind: "link",
      href: "mailto:support@otamunic.app",
      text: "support@otamunic.app",
    },
    centralEmailContact: {
      kind: "link",
      href: "mailto:support@otamunic.app",
      text: "support@otamunic.app",
    },
    isFallback: false,
    showSeparateCentralEmail: false,
  });
});
