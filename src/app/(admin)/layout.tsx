import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Suspense } from "react";
import { TopNav } from "@/components/nav/top-nav";
import { PageTransition } from "@/components/motion/page-transition";
import { FormFeedbackToast } from "@/components/providers/form-feedback-toast";

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "แดชบอร์ด" },
  { href: "/admin/pending", label: "รออนุมัติ" },
  { href: "/admin/members", label: "สมาชิก" },
  { href: "/admin/students", label: "รายชื่อนักศึกษา" },
  { href: "/admin/payments", label: "ตรวจสอบสลิป" },
  { href: "/admin/collections", label: "รายการเก็บเงิน" },
  { href: "/admin/billing-cycles", label: "รอบเก็บเงิน" },
  { href: "/admin/notifications", label: "การแจ้งเตือน" },
  { href: "/admin/settings", label: "ตั้งค่า" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status, role } = session.user;
  if (status !== "active") {
    redirect(
      status === "rejected" ? "/onboarding/rejected" : status === "pending" ? "/onboarding/pending" : "/onboarding"
    );
  }
  if (role !== "admin") redirect("/dashboard");

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <TopNav title="KebNgein แอดมิน" user={session.user} navItems={ADMIN_NAV_ITEMS} />
      <PageTransition>{children}</PageTransition>
      {/* useSearchParams needs a Suspense boundary to keep the layout statically shaped. */}
      <Suspense fallback={null}>
        <FormFeedbackToast />
      </Suspense>
    </div>
  );
}
