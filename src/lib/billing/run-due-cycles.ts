import { dbConnect } from "@/lib/db/connect";
import { BillingCycleModel, CollectionModel } from "@/lib/db/models";
import { getCohortById, listCohorts } from "@/lib/cohorts";
import { getSettings } from "@/lib/settings/get-settings";
import {
  createCollectionWithPayments,
  ensurePaymentsForCollection,
  IncompleteCollectionError,
  NoEligibleMembersError,
} from "@/lib/billing/create-collection";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";
import { TIMEZONE } from "@/lib/constants";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { createDeadline, type Deadline } from "@/lib/runtime/deadline";

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function buildCycleRunKey(billingCycleId: unknown, windowStart: Date): string {
  return `${String(billingCycleId)}:${windowStart.toISOString()}`;
}

const cycleDateFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: TIMEZONE, dateStyle: "medium" });

export function renderCycleTitle(template: string, windowStart: Date): string {
  if (!template.includes("{date}")) return template;
  return template.replaceAll("{date}", cycleDateFormatter.format(windowStart));
}

export type RunDueCyclesResult = {
  cyclesEvaluated: number;
  collectionsCreated: number;
  skipped: {
    cycleId: string;
    reason: "duplicate-run-key" | "no-eligible-members" | "incomplete-collection";
  }[];
  errors: { cycleId: string; message: string }[];
};

/**
 * Requirement §13.3-§13.4: the single implementation shared by the cron
 * route and the admin "Run due cycles" manual fallback, so both use
 * identical business logic. Processes at most one due window per cycle per
 * call — a cycle that's been overdue for several intervals (e.g. cron was
 * down) catches up one window per subsequent invocation rather than
 * bursting many collections out of a single run.
 */
export async function runDueCycles(
  actorUserId: string | null,
  options: { groupId?: string; deadline?: Deadline } = {}
): Promise<RunDueCyclesResult> {
  await dbConnect();
  const deadline = options.deadline ?? createDeadline();

  const systemSettings = await getSettings();
  if (!systemSettings.automaticCyclesEnabled) {
    return { cyclesEvaluated: 0, collectionsCreated: 0, skipped: [], errors: [] };
  }

  const cohorts = options.groupId
    ? [await getCohortById(options.groupId)].filter((cohort) => cohort?.status === "active")
    : await listCohorts();
  const groupIds = cohorts.map((cohort) => cohort!._id);
  if (groupIds.length === 0) return { cyclesEvaluated: 0, collectionsCreated: 0, skipped: [], errors: [] };

  const now = new Date();
  const dueCycles = await BillingCycleModel.find({
    groupId: { $in: groupIds }, active: true, nextRunAt: { $lte: now },
  });

  const result: RunDueCyclesResult = {
    cyclesEvaluated: dueCycles.length,
    collectionsCreated: 0,
    skipped: [],
    errors: [],
  };

  for (const cycle of dueCycles) {
    if (deadline.expired()) break;
    const windowStart = cycle.nextRunAt;
    const cycleRunKey = buildCycleRunKey(cycle._id, windowStart);
    const dueDate = addDays(windowStart, cycle.dueInDays);
    const title = renderCycleTitle(cycle.collectionTitleTemplate, windowStart);

    try {
      await createCollectionWithPayments(
        {
          groupId: cycle.groupId,
          type: "recurring",
          title,
          reason: cycle.description ?? null,
          amountPerMemberSatang: cycle.amountSatang,
          dueDate,
          createdBy: actorUserId,
          billingCycleId: cycle._id,
          cycleRunKey,
        },
        deadline
      );
      result.collectionsCreated++;
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        const existing = await CollectionModel.findOne({ groupId: cycle.groupId, cycleRunKey });
        const outcome = existing
          ? await ensurePaymentsForCollection(existing, deadline)
          : null;
        if (!existing || !outcome || outcome.missingRemaining > 0) {
          result.skipped.push({
            cycleId: String(cycle._id),
            reason: "incomplete-collection",
          });
          continue;
        }
        await syncCollectionCompletion(existing._id);
        result.skipped.push({ cycleId: String(cycle._id), reason: "duplicate-run-key" });
      } else if (err instanceof IncompleteCollectionError) {
        result.skipped.push({
          cycleId: String(cycle._id),
          reason: "incomplete-collection",
        });
        continue;
      } else if (err instanceof NoEligibleMembersError) {
        result.skipped.push({ cycleId: String(cycle._id), reason: "no-eligible-members" });
      } else {
        // Unexpected failure — leave nextRunAt untouched so this window is retried next run.
        result.errors.push({ cycleId: String(cycle._id), message: err instanceof Error ? err.message : String(err) });
        continue;
      }
    }

    cycle.lastRunAt = windowStart;
    cycle.nextRunAt = addDays(windowStart, cycle.intervalDays);
    await cycle.save();
  }

  return result;
}
