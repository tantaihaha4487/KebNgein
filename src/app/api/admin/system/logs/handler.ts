import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireSuperAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { APP_SETTINGS_ID, AppSettingsModel, AuditLogModel, CohortGroupModel, UserModel } from "@/lib/db/models";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { escapeRegexLiteral, getAuditLogGroup, parseSystemLogQuery, sanitizeAuditMetadata } from "@/lib/audit/system-log-query";
import { systemAuditLogApiMessages as messages } from "@/i18n/messages/th/admin/system-audit-log-api";
import { auditActionSearchTerms, normalizeAuditEntityType } from "@/lib/audit/system-log-display";
import { formatCohortLabel } from "@/lib/cohorts/label";

type Dependencies = { authorize: typeof requireSuperAdmin; connect: typeof dbConnect };
const SEARCH_MAX_TIME_MS = 4_000;

export function createSystemLogsGetHandler(overrides: Partial<Dependencies> = {}) {
  const authorize = overrides.authorize ?? requireSuperAdmin;
  const connect = overrides.connect ?? dbConnect;
  const jsonNoStore = (body: unknown, status = 200) => NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  });
  return async function GET(request: Request) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) {
      crossSite.headers.set("Cache-Control", "private, no-store, max-age=0");
      crossSite.headers.set("Pragma", "no-cache");
      return crossSite;
    }

    try {
      await authorize();
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return jsonNoStore({ error: error.message }, error.status);
      }
      throw error;
    }

    const url = new URL(request.url);
    const parsed = parseSystemLogQuery(url.searchParams);
    if (!parsed.ok) return jsonNoStore({ error: parsed.error }, 400);
    const query = parsed.value;
    await connect();

    const filter: Record<string, unknown> = {};
    if (query.categories) filter.category = { $in: query.categories };
    if (query.cohort.kind === "system") filter.groupId = null;
    if (query.cohort.kind === "id") filter.groupId = new mongoose.Types.ObjectId(query.cohort.value);
    if (query.cohort.kind === "code") {
      const group = await CohortGroupModel.findOne({ cohortCode: query.cohort.value }).select("_id").lean();
      // An unknown cohort must produce an explicit empty match, not depend on a sentinel ObjectId.
      if (group) filter.groupId = group._id;
      else filter._id = { $in: [] };
    }
    if (query.from || query.toExclusive) {
      const createdAt: Record<string, Date> = {};
      if (query.from) createdAt.$gte = query.from;
      if (query.toExclusive) createdAt.$lt = query.toExclusive;
      filter.createdAt = createdAt;
    }
    if (query.search) {
      const literal = new RegExp(escapeRegexLiteral(query.search), "i");
      const searchFilter: Record<string, unknown>[] = [
        { actorEmail: literal },
        { action: literal },
        { entityType: literal },
        { entityId: query.search },
        ...auditActionSearchTerms(query.search),
      ];
      if (mongoose.Types.ObjectId.isValid(query.search) && /^[a-f\d]{24}$/i.test(query.search)) {
        const objectId = new mongoose.Types.ObjectId(query.search);
        searchFilter.push({ entityId: objectId }, { _id: objectId });
      }
      filter.$or = searchFilter;
    }

    const skip = (query.page - 1) * query.limit;
    const pageQuery = AuditLogModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(query.limit).lean();
    const countQuery = AuditLogModel.countDocuments(filter);
    if (query.search) {
      pageQuery.maxTimeMS(SEARCH_MAX_TIME_MS);
      countQuery.maxTimeMS(SEARCH_MAX_TIME_MS);
    }
    const result = await Promise.all([
      pageQuery,
      countQuery,
      CohortGroupModel.find({}).select("_id cohortCode nickname status").sort({ cohortCode: 1 }).lean(),
      AppSettingsModel.findById(APP_SETTINGS_ID).select("currentAcademicYear").lean(),
    ]).catch((error: unknown) => {
      if (query.search && error instanceof mongoose.mongo.MongoServerError && error.code === 50) return null;
      throw error;
    });
    if (!result) return jsonNoStore({ error: messages.searchTimedOut }, 503);
    const [rows, total, cohortOptions, settings] = result;
    const actorIds = [...new Set(rows.flatMap((row) => row.actorUserId ? [String(row.actorUserId)] : []))];
    const relatedMemberIds = [...new Set(rows.flatMap((row) => {
      const id = String(row.entityId ?? "");
      return row.groupId && normalizeAuditEntityType(row.entityType) === "user" && /^[a-f\d]{24}$/i.test(id) ? [id.toLowerCase()] : [];
    }))];
    const groupIds = [...new Set(rows.flatMap((row) => row.groupId ? [String(row.groupId)] : []))];
    const [users, groups, relatedMembers] = await Promise.all([
      actorIds.length ? UserModel.find({ _id: { $in: actorIds } }).select("_id name email").lean() : [],
      groupIds.length ? CohortGroupModel.find({ _id: { $in: groupIds } }).select("_id cohortCode nickname").lean() : [],
      relatedMemberIds.length ? UserModel.find({ _id: { $in: relatedMemberIds }, groupId: { $in: groupIds } }).select("_id name groupId").lean() : [],
    ]);
    const userById = new Map(users.map((user) => [String(user._id), user]));
    const groupById = new Map(groups.map((group) => [String(group._id), group]));
    const memberById = new Map(relatedMembers.map((member) => [String(member._id), member]));
    const academicYear = settings?.currentAcademicYear ?? currentAcademicYear();
    const items = rows.map((row) => {
      const actor = row.actorUserId ? userById.get(String(row.actorUserId)) : null;
      const group = row.groupId ? groupById.get(String(row.groupId)) : null;
      const groupRef = row.groupId ? String(row.groupId) : null;
      const relatedMember = normalizeAuditEntityType(row.entityType) === "user" && groupRef
        ? memberById.get(String(row.entityId ?? "").toLowerCase()) : undefined;
      return {
        id: String(row._id),
        createdAt: toIsoOrNull(row.createdAt),
        actor: {
          id: row.actorUserId ? String(row.actorUserId) : null,
          name: actor?.name || null,
          // Preserve the email recorded on the event; current profile email can change later.
          email: row.actorEmail || actor?.email || null,
          system: !row.actorUserId,
        },
        actorEmail: row.actorEmail,
        category: row.category,
        group: groupRef ? {
          id: groupRef,
          cohortCode: group?.cohortCode ?? null,
          nickname: group?.nickname ?? null,
          label: group ? formatCohortLabel(group, academicYear) : messages.unknownCohort,
        } : { id: null, cohortCode: null, nickname: null, label: messages.system },
        groupId: groupRef,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
        // Only the name visible on a member page in the event's own cohort. Never join another cohort's profile.
        relatedName: relatedMember && String(relatedMember.groupId) === groupRef ? relatedMember.name || null : null,
        metadata: sanitizeAuditMetadata(row.metadata ?? {}),
        displayGroup: getAuditLogGroup(row.category)?.key ?? null,
      };
    });

    return jsonNoStore({
      items,
      cohorts: cohortOptions.map((cohort) => ({
        id: String(cohort._id),
        cohortCode: cohort.cohortCode,
        label: formatCohortLabel(cohort, academicYear),
        nickname: cohort.nickname ?? null,
        status: cohort.status,
      })),
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    });
  };
}

function currentAcademicYear() {
  return Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date())) + 543;
}

function toIsoOrNull(value: Date | string | null | undefined) {
  const date = value instanceof Date ? value : value ? new Date(value) : null;
  return !date || Number.isNaN(date.getTime()) ? null : date.toISOString();
}
