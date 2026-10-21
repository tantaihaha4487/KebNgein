import { redirect } from "next/navigation";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Suspense } from "react";
import { TopNav } from "@/components/nav/top-nav";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { PageTransition } from "@/components/motion/page-transition";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { shouldRedirectSuperAdminWithoutStudentRecord } from "@/components/member/member-route-guard";
import { getCohortById } from "@/lib/cohorts";
import { getSettings } from "@/lib/settings/get-settings";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const user = await requireActiveMemberPage();
  if (shouldRedirectSuperAdminWithoutStudentRecord(user)) redirect(ACTIVE_HOME_REDIRECT);

  const cohortContext = user.groupId
    ? await Promise.all([getCohortById(user.groupId), getSettings()])
    : null;
  const cohort = cohortContext?.[0] ?? null;
  const settings = cohortContext?.[1] ?? null;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav title="KebNgein" user={user} navLabel="เมนูสมาชิก" navItems={[
        { href: "/dashboard", label: "รายการของฉัน", activePathPrefixes: ["/payments"] },
        { href: "/balance", label: "ยอดเงินกลาง" },
      ]} />
      {cohort && settings && (
        <div role="region" aria-label="ข้อมูลรุ่นปัจจุบัน" className="mx-auto w-full max-w-3xl px-4 pt-4">
          <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} />
        </div>
      )}
      <PageTransition className="scroll-mt-32">{children}</PageTransition>
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </div>
  );
}
