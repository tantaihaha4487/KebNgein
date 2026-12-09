import { pageMessages as messages } from "@/i18n/messages/th/common/app";
import { productMessages } from "@/i18n/messages/th/common/product";

import Link from "next/link";
import type { Metadata } from "next";
import { PUBLIC_LINK_PREVIEW_IMAGE_PATH } from "@/lib/security/bot-guard";
import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth, signIn } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FadeIn } from "@/components/motion/fade-in";

// Use the configured public origin on self-hosted installs, without trusting request headers.
function deploymentOrigin(): URL | undefined {
  for (const value of [process.env.APP_URL, process.env.AUTH_URL]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" || url.protocol === "http:") {
        return new URL(url.origin);
      }
    } catch {
      // Use the next configured candidate, or Next.js's deployment fallback.
    }
  }
  return undefined;
}

export const metadata: Metadata = {
  metadataBase: deploymentOrigin(),
  openGraph: {
    type: "website",
    locale: "th_TH",
    siteName: productMessages.shortName,
    title: productMessages.name,
    description: productMessages.description,
    images: [
      {
        url: PUBLIC_LINK_PREVIEW_IMAGE_PATH,
        width: 1200,
        height: 630,
        type: "image/png",
        alt: productMessages.linkPreviewImageAlt,
      },
    ],
  },
};

export default async function LandingPage() {
  const session = await auth();
  if (session?.user) {
    const { status } = session.user;
    if (status === "active") {
      redirect(ACTIVE_HOME_REDIRECT);
    }
    if (status === "rejected") redirect("/onboarding/rejected");
    if (status === "pending") redirect("/onboarding/pending");
    redirect("/onboarding");
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <FadeIn>
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-16 items-center justify-center rounded-xl bg-primary-soft font-heading text-3xl font-bold text-primary-soft-foreground">{messages.bahtSymbol}</div>
          <h1 className="font-heading text-h1 text-foreground">{productMessages.name}</h1>
          <p className="max-w-sm text-body text-subtle-foreground">{messages.intro}</p>
        </div>
      </FadeIn>

      <FadeIn delay={0.08}>
        <Card variant="elevated" className="w-full max-w-sm">
          <CardHeader className="text-center">
            <CardTitle>{messages.signIn}</CardTitle>
            <CardDescription>{messages.audience}</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              action={async () => {
                "use server";
                await signIn("google", { redirectTo: "/onboarding" });
              }}
            >
              <Button type="submit" className="w-full" size="lg">{messages.signInWithGoogle}</Button>
            </form>
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.12}>
        <Link
          href="/privacy"
          className="inline-flex min-h-11 items-center text-body-sm text-subtle-foreground underline-offset-4 outline-none transition-colors hover:text-foreground hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring"
        >
          {messages.privacyNoticeLink}
        </Link>
      </FadeIn>
    </main>
  );
}
