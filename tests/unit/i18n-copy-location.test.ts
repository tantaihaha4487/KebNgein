import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import test from "node:test";
import ts from "typescript";

const rosterHeaders = new Set(["รหัสประจำตัว", "ชื่อ", "สถานภาพ", "สาขาวิชา", "ปีการศึกษาที่เข้า"]);

function isLegacyEmailBaseline(node: ts.Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isVariableDeclaration(parent) && parent.name.getText() === "LEGACY_DEFAULT_EMAIL_BODIES") {
      return true;
    }
  }
  return false;
}

test("Thai product copy stays in the catalog, not in application files", () => {
  const hardcoded: string[] = [];

  function scan(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (path !== "src/i18n") scan(path);
        continue;
      }
      // OCR pattern text is read from outside the application, not displayed as product copy.
      if (!/\.tsx?$/.test(path) || path === "src/lib/ocr/parse-slip-text.ts") continue;
      const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);

      function visit(node: ts.Node) {
        // Template quasis are string fragments too; scan them without counting comments or regexes.
        if (
          ts.isStringLiteralLike(node) || ts.isJsxText(node) ||
          ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
        ) {
          const content = node.text;
          if (
            /\p{Script=Thai}/u.test(content) &&
            !(path === "src/lib/validation/reg-roster.ts" && rosterHeaders.has(content)) &&
            !(path === "src/lib/db/models/cohort-group.model.ts" && isLegacyEmailBaseline(node))
          ) {
            hardcoded.push(`${path}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`);
          }
        }
        ts.forEachChild(node, visit);
      }

      visit(file);
    }
  }

  scan("src");
  assert.deepEqual(hardcoded, []);
});
