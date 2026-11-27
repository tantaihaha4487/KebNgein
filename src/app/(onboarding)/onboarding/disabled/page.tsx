import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { BanIcon } from "lucide-react";
import { SupportContactAction } from "@/components/onboarding/support-contact-action";
import { getSettings } from "@/lib/settings/get-settings";
import { parseSupportContact } from "@/lib/settings/support-contact";

export const metadata: Metadata = {
  title: "บัญชีถูกปิดใช้งาน",
};

export default async function OnboardingDisabledPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "onboarding") redirect("/onboarding");
  if (status === "pending") redirect("/onboarding/pending");
  if (status === "rejected") redirect("/onboarding/rejected");

  const contact = parseSupportContact((await getSettings()).supportContact);

  return (
    <OnboardingPanel accountLabel={session.user.email ?? session.user.name ?? "บัญชี Google"}>
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full bg-secondary text-subtle-foreground"
        >
          <BanIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-h3 text-foreground">บัญชีถูกปิดใช้งาน</h1>
          <p className="text-body-sm text-subtle-foreground">
            ติดต่อแอดมินรุ่น หรือเปลี่ยนบัญชี Google
          </p>
        </div>
        <SupportContactAction contact={contact} />
      </div>
    </OnboardingPanel>
  );
}
