import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { auth } from "@/auth";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { getSettings } from "@/lib/settings/get-settings";
import { resolvePrivacyContact } from "@/lib/settings/support-contact";
import { PdpaNoticeContent } from "@/components/privacy/pdpa-notice-content";
import { commonPrivacyMessages as messages } from "@/i18n/messages/th/common/privacy";
import { FadeIn } from "@/components/motion/fade-in";

export default async function PrivacyPolicyPage() {
  const [session, settings] = await Promise.all([auth(), getSettings()]);
  const contact = resolvePrivacyContact(settings.supportContact);

  const user = session?.user;
  let backHref = "/";
  let backLabel: string = messages.backHome;
  if (user) {
    if (user.status === "active") {
      if (user.isSuperAdmin || user.isGroupAdmin) {
        backHref = ACTIVE_HOME_REDIRECT;
        backLabel = messages.backAdmin;
      } else {
        backHref = "/dashboard";
        backLabel = messages.backDashboard;
      }
    } else {
      backHref = "/onboarding";
      backLabel = messages.backOnboarding;
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <FadeIn>
        <div className="flex flex-col gap-2">
          <Link
            href={backHref}
            className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md px-2 text-body-sm text-subtle-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            {backLabel}
          </Link>
          <h1 className="font-heading text-h2 text-foreground">{messages.pageTitle}</h1>
          <p className="text-body-sm text-subtle-foreground">{messages.pageSubtitle}</p>
        </div>
      </FadeIn>

      <FadeIn delay={0.05}>
        <PdpaNoticeContent
          contact={contact}
          canUseSupportMenu={user?.status === "active" && Boolean(user.studentRecordId)}
        />
      </FadeIn>
    </main>
  );
}
