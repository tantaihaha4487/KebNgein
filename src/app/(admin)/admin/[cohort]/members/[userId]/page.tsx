import { adminAdminCohortMembersUserIdPageMessages as messages } from "@/i18n/messages/th/admin/app";

import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdjustBalanceDialog } from "@/components/admin/adjust-balance-dialog";
import { RecomputeBalanceDialog } from "@/components/admin/recompute-balance-dialog";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, MemberBalanceLedgerModel, UserModel } from "@/lib/db/models";
import { formatDateTime } from "@/lib/format-date";
import type { BalanceSourceType } from "@/lib/constants";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { HistoryIcon } from "lucide-react";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { formatBaht } from "@/lib/validation/amount";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-amount": messages.invalidAmount,
  "reason-required": messages.reasonRequired,
  "not-active": messages.notActive,
  "no-student-record": messages.noStudentRecord,
  "invalid-member": messages.invalidMember,
};

const SOURCE_TYPE_LABELS: Record<BalanceSourceType, string> = {
  overpayment: messages.overpayment,
  underpayment: messages.underpayment,
  credit_applied: messages.creditApplied,
  collection_cancelled: messages.collectionCancelled,
  admin_adjustment: messages.adminAdjustment,
};

export default async function AdminMemberDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string; userId: string }>;
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const { cohort: cohortCode, userId } = await params;
  const { cohort, groupId, user: admin } = await requireCohortAdminPage(cohortCode);
  const { error, success } = await searchParams;
  if (!mongoose.isValidObjectId(userId)) notFound();

  await dbConnect();
  const user = await UserModel.findOne({ _id: userId, groupId }).lean();
  if (!user) notFound();

  const [ledgerEntries, settings] = await Promise.all([
    MemberBalanceLedgerModel.find({ userId, groupId }).sort({ createdAt: -1 }).limit(100).lean(),
    getSettings(),
  ]);
  const collectionIds = ledgerEntries.map((entry) => entry.collectionId).filter((id): id is NonNullable<typeof id> => !!id);
  const collections = await CollectionModel.find({ _id: { $in: collectionIds }, groupId }, { title: 1 }).lean();
  const collectionTitleById = new Map(collections.map((collection) => [String(collection._id), collection.title]));
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={[
          ...(admin.isSuperAdmin ? [{ href: "/admin", label: messages.label }] : []),
          { href: `/admin/${cohortCode}/members`, label: messages.members },
        ]}
        title={user.name}
        description={user.email}
      />

      {error && <Alert variant="destructive" role="alert"><AlertDescription>{ERROR_MESSAGES[error] ?? messages.text}</AlertDescription></Alert>}
      {success === "balance-recomputed" && <Alert role="status"><AlertDescription>{messages.copy}</AlertDescription></Alert>}

      <Card variant="elevated" className="gap-4">
        <CardHeader className="gap-3">
          <CardTitle className="text-display">
            {user.balanceSatang < 0 ? (
              <>{messages.copy2}<span className="font-money">{formatBaht(Math.abs(user.balanceSatang))}</span> <span className="text-h4">{messages.baht}</span></>
            ) : user.balanceSatang > 0 ? (
              <>{messages.copy3}<span className="font-money">{formatBaht(user.balanceSatang)}</span> <span className="text-h4">{messages.baht}</span></>
            ) : (
              <span className="text-h3">{messages.empty}</span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 @2xl/page:flex-row @2xl/page:items-end @2xl/page:justify-between">
          <div className="flex flex-wrap gap-2">
            <AdjustBalanceDialog userId={String(user._id)} userName={user.name} cohortCode={cohortCode} />
            <RecomputeBalanceDialog userId={String(user._id)} userName={user.name} cohortCode={cohortCode} />
          </div>
        </CardContent>
      </Card>

      <DataPanel title={messages.title} count={ledgerEntries.length} description={messages.description}>
        {ledgerEntries.length === 0 ? (
          <EmptyState icon={HistoryIcon} title={messages.title2} />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{messages.date}</TableHead>
                    <TableHead>{messages.copy4}</TableHead>
                    <TableHead>{messages.copy5}</TableHead>
                    <TableHead className="text-right">{messages.copy6}</TableHead>
                    <TableHead className="text-right">{messages.copy7}</TableHead>
                    <TableHead>{messages.reason}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledgerEntries.map((entry) => (
                    <TableRow key={String(entry._id)}>
                      <TableCell>{formatDateTime(entry.createdAt)}</TableCell>
                      <TableCell>{SOURCE_TYPE_LABELS[entry.sourceType as BalanceSourceType]}</TableCell>
                      <TableCell>{entry.collectionId ? (collectionTitleById.get(String(entry.collectionId)) ?? "—") : "—"}</TableCell>
                      <TableCell className={`text-right ${entry.amountDeltaSatang < 0 ? "text-destructive" : ""}`}><MoneyAmount satang={entry.amountDeltaSatang} showPlus /></TableCell>
                      <TableCell className="text-right"><MoneyAmount satang={entry.balanceAfterSatang} /></TableCell>
                      <TableCell className="max-w-64 whitespace-normal">{entry.reason ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {ledgerEntries.map((entry) => (
                <RowCard
                  key={String(entry._id)}
                  title={SOURCE_TYPE_LABELS[entry.sourceType as BalanceSourceType]}
                  subtitle={`${formatDateTime(entry.createdAt)} · ${entry.collectionId ? (collectionTitleById.get(String(entry.collectionId)) ?? "—") : "—"}`}
                  amount={<MoneyAmount satang={entry.amountDeltaSatang} showPlus className={entry.amountDeltaSatang < 0 ? "text-destructive" : ""} />}
                >
                  <dl className="grid grid-cols-2 gap-2 text-body-sm">
                    <div><dt className="text-caption text-subtle-foreground">{messages.copy7}</dt><dd><MoneyAmount satang={entry.balanceAfterSatang} /></dd></div>
                    <div className="col-span-2"><dt className="text-caption text-subtle-foreground">{messages.reason}</dt><dd>{entry.reason ?? "—"}</dd></div>
                  </dl>
                </RowCard>
              ))}
            </RowCardList>
          </>
        )}
      </DataPanel>
    </AdminPage>
  );
}
