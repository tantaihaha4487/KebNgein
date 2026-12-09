import { onboardingOnboardingPageMessages as messages } from "@/i18n/messages/th/auth/app";

import Link from "next/link";
import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth } from "@/auth";
import { getOnboardingUserFields } from "@/lib/onboarding/get-onboarding-user";
import { getSettings } from "@/lib/settings/get-settings";
import { parseSupportContact } from "@/lib/settings/support-contact";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { SupportContactAction } from "@/components/onboarding/support-contact-action";
import { PDPA_CONSENT_TEXT_TH } from "@/lib/constants";
import { PdpaConsentForm } from "@/components/onboarding/pdpa-consent-form";

export default async function PdpaConsentPage() {
  const session = await auth();
  if (!session?.user) redirect("/");

  const { status } = session.user;
  if (status === "active") redirect(ACTIVE_HOME_REDIRECT);
  if (status === "pending") redirect("/onboarding/pending");
  if (status === "rejected") redirect("/onboarding/rejected");

  const [fields, settings] = await Promise.all([getOnboardingUserFields(session.user.id), getSettings()]);
  if (fields?.pdpaConsentAt) redirect("/onboarding/student-id");
  const contact = parseSupportContact(settings.supportContact);

  return (
    <OnboardingPanel
      accountLabel={session.user.email ?? session.user.name ?? messages.accountLabel}
      currentStep={1}
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="font-heading text-h3 text-foreground">{messages.copy}</h1>
        <p className="text-body-sm text-subtle-foreground">{messages.copy2}</p>
      </div>
      <section
        aria-label={messages.ariaLabel}
        className="rounded-md border border-info/30 bg-info/[0.06] p-4 text-body-sm text-foreground"
      >
        <h2 className="mb-2 font-medium">{messages.copy3}</h2>
        <ul className="list-disc space-y-2 pl-5 marker:text-info-foreground">
          <li>{messages.copy4}</li>
          <li>{messages.copy5}</li>
          <li>{messages.copy6}</li>
        </ul>
      </section>
      <details className="rounded-md border border-border px-4 py-1 open:bg-secondary/40">
        <summary className="min-h-11 cursor-pointer py-2.5 text-body-sm font-medium text-foreground outline-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring">{messages.copy7}</summary>
        <div
          role="region"
          aria-label={messages.ariaLabel2}
          className="pb-3 text-body-sm text-muted-foreground"
        >
          <p className="whitespace-pre-line">{PDPA_CONSENT_TEXT_TH}</p>
        </div>
      </details>
      <PdpaConsentForm />
      {/* Kept below the consent controls to preserve keyboard Tab flow (signOut -> disclosure -> checkbox). */}
      <div className="flex flex-col items-center gap-3 border-t border-border pt-3">
        <Link
          href="/privacy"
          className="inline-flex min-h-11 items-center text-body-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring"
        >
          {messages.viewFullPolicyLink}
        </Link>
        <SupportContactAction contact={contact} />
      </div>
    </OnboardingPanel>
  );
}
