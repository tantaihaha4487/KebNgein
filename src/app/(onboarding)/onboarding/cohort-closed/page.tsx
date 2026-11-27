import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { BanIcon } from "lucide-react";
import { SupportContactAction } from "@/components/onboarding/support-contact-action";
import { getSettings } from "@/lib/settings/get-settings";
import { parseSupportContact } from "@/lib/settings/support-contact";
import { getCohortClosedPageDecision } from "@/components/onboarding/cohort-closed-guard";

export const metadata: Metadata = {
  title: "รุ่นนี้ปิดการใช้งานแล้ว",
};

export default async function CohortClosedPage() {
  const session = await auth();
  const decision = getCohortClosedPageDecision(session?.user?.status ?? null);

  if (decision === "sign-in") redirect("/");
  if (decision === "active-home") redirect(ACTIVE_HOME_REDIRECT);

  const contact = parseSupportContact((await getSettings()).supportContact);

  return (
    <OnboardingPanel accountLabel={session?.user?.email ?? session?.user?.name ?? "บัญชี Google"}>
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full bg-secondary text-subtle-foreground"
        >
          <BanIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-h3 text-foreground">รุ่นนี้ปิดการใช้งานแล้ว</h1>
          <p className="text-body-sm text-subtle-foreground">
            หากข้อมูลคลาดเคลื่อน ติดต่อแอดมินรุ่น
          </p>
        </div>
        <SupportContactAction contact={contact} />
      </div>
    </OnboardingPanel>
  );
}
