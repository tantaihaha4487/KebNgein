import { memberLayoutMessages as messages } from "@/i18n/messages/th/member/app";
import { problemReportMessages } from "@/i18n/messages/th/common/problem-reports";
import { memberReportsPath } from "@/lib/problem-reports/contract";
import { productMessages } from "@/i18n/messages/th/common/product";

import { redirect } from "next/navigation";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Suspense } from "react";
import { TopNav } from "@/components/nav/top-nav";
import { PageTransition } from "@/components/motion/page-transition";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { shouldRedirectSuperAdminWithoutStudentRecord } from "@/components/member/member-route-guard";

export default async function MemberLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  const user = await requireActiveMemberPage();
  if (shouldRedirectSuperAdminWithoutStudentRecord(user)) redirect(ACTIVE_HOME_REDIRECT);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav title={productMessages.shortName} user={user} navLabel={messages.navLabel} navMobileLayout="links" navItems={[
        { href: "/dashboard", label: messages.label2, activePathPrefixes: ["/payments"] },
        { href: "/balance", label: messages.label },
        ...(user.role === "admin" ? [{ href: "/admin", label: messages.adminLink, hideOnPath: "/dashboard" }] : []),
      ]} accountLink={{ href: memberReportsPath, label: problemReportMessages.memberMenu, menuLabel: problemReportMessages.accountMenu }} />
      <PageTransition className="scroll-mt-32">{children}</PageTransition>
      {modal}
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </div>
  );
}
