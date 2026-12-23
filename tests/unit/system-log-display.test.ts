import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import test from "node:test";
import ts from "typescript";
import { EXPORT_FIELD_DEFINITIONS } from "@/lib/csv/export-payments";
import { systemAuditLogMessages as messages } from "@/i18n/messages/th/admin/system-audit-logs";
import { auditActionLabel, auditActionSearchTerms, auditMetadataFields, auditRelatedRecord } from "@/lib/audit/system-log-display";
import { FIELD_NAMES, METADATA_ENUMS, sanitizeAuditMetadata } from "@/lib/audit/system-log-query";

function source(path: string) {
  return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
}
function filePaths(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    // Forward slashes work for FS reads on Windows and match our repository path inventory.
    const path = posix.join(dir, entry.name);
    return entry.isDirectory() ? filePaths(path) : path.endsWith(".ts") ? [path] : [];
  });
}
function walk(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}
function literalActions(node: ts.Expression): string[] {
  if (ts.isStringLiteral(node)) return [node.text];
  if (ts.isConditionalExpression(node)) return [...literalActions(node.whenTrue), ...literalActions(node.whenFalse)];
  return [];
}
function producerActions(path: string): string[] {
  const actions = new Set<string>();
  walk(source(path), (node) => {
    if (ts.isPropertyAssignment(node) && node.name.getText() === "action") {
      literalActions(node.initializer).forEach((action) => actions.add(action));
    }
  });
  assert.ok(actions.size, path);
  return [...actions];
}

test("every production audit writer has an explicit Thai category/action label", () => {
  const settingsProducer = "src/lib/cohorts/settings-audit-outbox.ts";
  const dynamicActions: Record<string, { expression: string; actions: string[] }> = {
    [settingsProducer]: { expression: "entry.action", actions: producerActions(settingsProducer) },
    "src/lib/payment-destination/central-audit-outbox.ts": { expression: "entry.action", actions: producerActions(settingsProducer) },
    "src/lib/billing/collection-completion.ts": { expression: "pending.action", actions: producerActions("src/lib/billing/collection-completion.ts") },
    "src/lib/problem-reports/audit-outbox.ts": { expression: "action", actions: [
      ...producerActions("src/lib/problem-reports/service.ts"),
      "problem_report_updated", // default for older outbox entries
    ] },
  };

  const actual = new Set<string>();
  for (const path of filePaths("src")) {
    walk(source(path), (node) => {
      if (!ts.isCallExpression(node) || node.expression.getText() !== "writeAuditLog") return;
      const [entry] = node.arguments;
      assert.ok(entry && ts.isObjectLiteralExpression(entry), `Check writer inventory: ${path}`);
      const categoryProperty = entry.properties.find((item) => item.name?.getText() === "category");
      assert.ok(categoryProperty && ts.isPropertyAssignment(categoryProperty) && ts.isStringLiteral(categoryProperty.initializer), path);
      const category = categoryProperty.initializer.text;
      const property = entry.properties.find((item) => item.name?.getText() === "action");
      assert.ok(property && (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)), path);
      const actionExpression = ts.isPropertyAssignment(property) ? property.initializer : property.name;
      const literal = literalActions(actionExpression);
      const dynamic = dynamicActions[path];
      const actions = literal.length ? literal : dynamic?.expression === actionExpression.getText() ? dynamic.actions : [];
      assert.ok(actions.length, `Add dynamic writer inventory for ${path}: ${actionExpression.getText()}`);
      for (const action of actions) actual.add(`${category}:${action}`);
    });
  }
  assert.ok(actual.size >= 49, "writer discovery did not cover the production source");
  for (const key of actual) {
    assert.ok(Object.hasOwn(messages.actionSpecific, key), `Missing Thai label for ${key}`);
    assert.match(messages.actionSpecific[key as keyof typeof messages.actionSpecific], /[ก-๙]/u, key);
  }
  assert.equal(auditActionLabel("legacy", "unknown"), messages.unknownAction);
  assert.equal(auditActionLabel("collection", "CREATED"), messages.actionSpecific["collection:created"]);
});

test("Thai action search uses the labels users see, retaining category and supporting legacy codes", () => {
  assert.deepEqual(auditActionSearchTerms("รับแจ้งปัญหา"), [{ category: "admin", action: "problem_report_created" }]);
  assert.deepEqual(auditActionSearchTerms("สร้างรอบเก็บ"), [{ category: "billing", action: "created" }]);
  assert.ok(auditActionSearchTerms("อนุมัติการชำระเงิน").some((term) => term.action === "payment_approved"));
  assert.deepEqual(auditActionSearchTerms("  "), []);
});

test("summary accepts only verified count and enum values; an empty record has no display rows", () => {
  const summary = sanitizeAuditMetadata({
    cyclesEvaluated: 4, collectionsCreated: 2, skipped: 0, errors: 1, memberCount: 10, paidByCreditCount: 1,
    amountMatch: "match", receiverMatch: "mismatch", entryType: "expense",
    studentId: "69000000000", recipientEmail: "private@example.test", reason: "Private free text",
    before: { targetId: "hidden", password: "hidden" },
  });
  assert.deepEqual(summary, {
    cyclesEvaluated: 4, collectionsCreated: 2, skipped: 0, errors: 1, memberCount: 10, paidByCreditCount: 1,
    amountMatch: "match", receiverMatch: "mismatch", entryType: "expense",
  });
  assert.deepEqual(auditMetadataFields(summary).filter(({ key }) => key === "skipped" || key === "entryType"), [
    { key: "skipped", label: messages.detailFields.skipped, value: "0" },
    { key: "entryType", label: messages.detailFields.entryType, value: messages.detailValues.expense },
  ]);
  const invalid = sanitizeAuditMetadata({
    cyclesEvaluated: -1, errors: [{ message: "private" }], skipped: "5", memberCount: 4.5,
    paidByCreditCount: Number.NaN, amountMatch: "free text", receiverMatch: true,
    entryType: "private@example.test", after: { countsByStatus: { unknown: 1 }, keys: ["private"] },
  });
  assert.deepEqual(invalid, {});
  assert.deepEqual(auditMetadataFields(invalid), []);
  assert.deepEqual(auditMetadataFields({ privateNote: "hidden", before: {}, after: { hidden: true } }), []);
});

test("related labels normalize legacy aliases and link only recognized records in valid route scopes", () => {
  const entityId = "507f1f77bcf86cd799439011";
  const group = { cohortCode: "69" };
  for (const entityType of ["Collection", "collection"]) {
    assert.deepEqual(auditRelatedRecord({ entityType, entityId, group }), {
      label: messages.entityLabels.collection, href: `/admin/69/collections/${entityId}`,
    });
  }
  for (const entityType of ["AppSettings", "app_settings"]) {
    assert.equal(auditRelatedRecord({ entityType, entityId })?.label, messages.entityLabels.appsettings);
  }
  assert.equal(auditRelatedRecord({ entityType: "User", entityId, group })?.href, null);
  assert.equal(auditRelatedRecord({ entityType: "user", entityId, group, relatedName: "Fixture" })?.href, `/admin/69/members/${entityId}`);
  assert.equal(auditRelatedRecord({ entityType: "user", entityId, relatedName: "Fixture" })?.href, null);
  assert.equal(auditRelatedRecord({ entityType: "Payment", entityId: "invalid", group })?.href, null);
  assert.equal(auditRelatedRecord({ entityType: "problem_report", entityId })?.href, `/admin/system/problem-reports/${entityId}`);
});

test("all allowlisted metadata enum values and named fields have Thai display labels", () => {
  for (const [key, values] of METADATA_ENUMS) {
    for (const raw of values) {
      const record = sanitizeAuditMetadata({ [key]: raw });
      assert.equal(record[key], raw, "stored values stay unchanged");
      const field = auditMetadataFields(record)[0];
      assert.ok(field, key);
      assert.equal(typeof field.value, "string");
      assert.match(field.value as string, /[ก-๙]/u, `${key}:${raw}`);
      assert.notEqual(field.value, messages.unknownDetailValue, `${key}:${raw}`);
    }
  }
  for (const field of FIELD_NAMES) {
    const raw = sanitizeAuditMetadata({ changedFields: [field] });
    const [display] = auditMetadataFields(raw);
    assert.equal(typeof display.value, "string");
    assert.match(display.value as string, /[ก-๙]/u, field);
    assert.notEqual(display.value, messages.unknownDetailValue, field);
  }
  for (const { key, label } of EXPORT_FIELD_DEFINITIONS) {
    assert.equal(auditMetadataFields(sanitizeAuditMetadata({ fields: [key] }))[0].value, label);
  }
  assert.equal(auditMetadataFields({ changedFields: ["promptPayId"] })[0].value, "หมายเลขพร้อมเพย์");
  assert.equal(auditMetadataFields({ status: "paid" })[0].value, "ชำระแล้ว");
  assert.equal(auditMetadataFields({ status: "new_unmapped_enum" })[0].value, messages.unknownDetailValue);
  assert.equal(auditMetadataFields({ cohortCodes: ["69", "70"] })[0].value, "69, 70");
  assert.deepEqual(sanitizeAuditMetadata({ promptPayId: "0812345678" }), {});
});
