import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Suspense } from "react";
import { TopNav } from "@/components/nav/top-nav";
import { PageTransition } from "@/components/motion/page-transition";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const user = await requireActiveMemberPage();

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav title="KebNgein" user={user} navLabel="เมนูสมาชิก" navItems={[
        { href: "/dashboard", label: "รายการของฉัน", activePathPrefixes: ["/payments"] },
        { href: "/balance", label: "ยอดเงินกลาง" },
      ]} />
      <PageTransition>{children}</PageTransition>
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </div>
  );
}
