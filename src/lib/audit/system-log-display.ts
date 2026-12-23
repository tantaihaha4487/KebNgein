import { systemAuditLogMessages as messages } from "@/i18n/messages/th/admin/system-audit-logs";
import { EXPORT_FIELD_DEFINITIONS } from "@/lib/csv/export-payments";
import { formatBahtWithUnit } from "@/lib/validation/amount";

export function auditActionLabel(category: string, action: string): string {
  const code = action.toLowerCase();
  return ownLabel(messages.actionSpecific, `${category.toLowerCase()}:${code}`)
    ?? ownLabel(messages.legacyActions, code)
    ?? messages.unknownAction;
}

/** Expand translated display labels to stored keys, never match the same action in unrelated categories. */
export function auditActionSearchTerms(query: string): Array<{ category?: string; action: string }> {
  const needle = query.trim().toLocaleLowerCase("th");
  if (!needle) return [];
  const matches = (label: string) => label.toLocaleLowerCase("th").includes(needle);
  const specific = Object.entries(messages.actionSpecific).filter(([, label]) => matches(label))
    .map(([key]) => { const [category, action] = key.split(":"); return { category, action }; });
  const legacy = Object.entries(messages.legacyActions).filter(([, label]) => matches(label))
    .map(([action]) => ({ action }));
  return [...specific, ...legacy];
}

export function normalizeAuditEntityType(value?: string | null): string {
  return value?.trim().replace(/[_-]/g, "").toLowerCase() ?? "";
}

export function auditRelatedRecord({ entityType, entityId, relatedName, group }: {
  entityType?: string | null; entityId?: string | null; relatedName?: string | null;
  group?: { cohortCode?: string | null } | null;
}): { label: string; href: string | null } | null {
  const type = normalizeAuditEntityType(entityType);
  if (!type && !entityId) return null;
  const label = ownLabel(messages.entityLabels, type) ?? messages.entityUnknown;
  const result = { label: relatedName ? `${label} · ${relatedName}` : label, href: null as string | null };
  if (!entityId || !/^[a-f\d]{24}$/i.test(entityId)) return result;
  if (type === "problemreport") return { ...result, href: `/admin/system/problem-reports/${entityId}` };

  const cohortCode = group?.cohortCode;
  if (!cohortCode || !/^\d{2}$/.test(cohortCode)) return result;
  const path = type === "payment" ? "payments" : type === "collection" ? "collections" : type === "user" && relatedName ? "members" : null;
  return path ? { ...result, href: `/admin/${cohortCode}/${path}/${entityId}` } : result;
}

export type AuditDetailField = { key: string; label: string; value: string | AuditDetailField[] };

const numberFormat = new Intl.NumberFormat("th-TH");
const exportFieldLabels = Object.fromEntries(EXPORT_FIELD_DEFINITIONS.map(({ key, label }) => [key, label]));
function ownLabel(labels: Readonly<Record<string, string>>, key: string) {
  return Object.hasOwn(labels, key) ? labels[key] : null;
}

/** Render only named fields from the API's already sanitized record; do not render arbitrary JSON. */
export function auditMetadataFields(record: unknown, depth = 0): AuditDetailField[] {
  if (depth >= 6 || !record || typeof record !== "object" || Array.isArray(record)) return [];
  return Object.entries(record).flatMap(([key, raw]): AuditDetailField[] => {
    const label = ownLabel(messages.detailFields, key);
    if (!label) return [];
    let value: string | AuditDetailField[];
    if (typeof raw === "boolean") value = raw ? messages.detailValues.yes : messages.detailValues.no;
    else if (typeof raw === "number" && Number.isSafeInteger(raw)) {
      value = key.toLowerCase().endsWith("satang") ? formatBahtWithUnit(raw) : numberFormat.format(raw);
    } else if (typeof raw === "string") {
      value = key === "cohortCode" || key === "archivedAt"
        ? raw.slice(0, 500)
        : ownLabel(messages.detailValues, raw) ?? messages.unknownDetailValue;
    } else if (Array.isArray(raw)) {
      const labels = key === "changedFields" ? messages.changedFieldLabels : key === "fields" ? exportFieldLabels : null;
      value = raw.slice(0, 30).filter((item): item is string => typeof item === "string")
        .map((item) => labels ? ownLabel(labels, item) ?? messages.unknownDetailValue : item).join(", ");
    }
    else value = auditMetadataFields(raw, depth + 1);
    return value.length ? [{ key, label, value }] : [];
  });
}
