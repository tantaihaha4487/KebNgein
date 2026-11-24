import { redirect } from "next/navigation";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Suspense } from "react";
import { TopNav } from "@/components/nav/top-nav";
import { PageTransition } from "@/components/motion/page-transition";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { shouldRedirectSuperAdminWithoutStudentRecord } from "@/components/member/member-route-guard";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const user = await requireActiveMemberPage();
  if (shouldRedirectSuperAdminWithoutStudentRecord(user)) redirect(ACTIVE_HOME_REDIRECT);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav title="KebNgein" user={user} navLabel="เมนูสมาชิก" navMobileLayout="links" navItems={[
        { href: "/balance", label: "เงินกองกลาง" },
        { href: "/dashboard", label: "รายการของฉัน", activePathPrefixes: ["/payments"] },
      ]} />
      <PageTransition className="scroll-mt-32">{children}</PageTransition>
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </div>
  );
}
