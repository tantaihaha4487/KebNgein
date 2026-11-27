import { authErrorPageMessages as messages } from "@/i18n/messages/th/auth/app";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { FadeIn } from "@/components/motion/fade-in";
import { AlertCircleIcon } from "lucide-react";
import { SAFE_ERROR_MESSAGES_TH } from "@/lib/constants";

// Only `InvalidDomain` may show the wrong-domain message. Auth.js emits
// `AccessDenied` for several unrelated reasons (a cancelled consent screen, a
// server-side failure it wrapped), so it gets a generic message instead.
const ERROR_MESSAGES: Record<string, string> = {
  InvalidDomain: SAFE_ERROR_MESSAGES_TH.invalidDomain,
  EmailNotVerified: messages.emailNotVerified,
  AccessDenied: messages.accessDenied,
  ServerError: messages.serverError,
  AccountEmailConflict: messages.accountEmailConflict,
  Configuration: messages.serverError,
  Verification: messages.verification,
  Default: messages.signIn,
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const message = (error && ERROR_MESSAGES[error]) || ERROR_MESSAGES.Default;

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
      <FadeIn className="w-full max-w-sm">
      <Card variant="elevated" className="w-full">
        <CardHeader className="items-center text-center">
          <span
            aria-hidden
            className="mx-auto mb-1 flex size-12 items-center justify-center rounded-full bg-destructive/[0.10] text-destructive-hover"
          >
            <AlertCircleIcon className="size-6" />
          </span>

          <CardTitle as="h1">{messages.signIn2}</CardTitle>
          <CardDescription>{message}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/" className={cn(buttonVariants(), "w-full")}>{messages.copy}</Link>
        </CardContent>
      </Card>
      </FadeIn>
    </main>
  );
}
