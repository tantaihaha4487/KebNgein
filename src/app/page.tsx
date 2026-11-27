import { pageMessages as messages } from "@/i18n/messages/th/common/app";
import { productMessages } from "@/i18n/messages/th/common/product";

import { redirect } from "next/navigation";
import { ACTIVE_HOME_REDIRECT } from "@/lib/auth/home-path";
import { auth, signIn } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FadeIn } from "@/components/motion/fade-in";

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

    </main>
  );
}
