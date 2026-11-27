"use client";

import { onboardingPdpaConsentFormMessages as messages } from "@/i18n/messages/th/auth/onboarding";


import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

/**
 * The continue button stays disabled until the box is ticked, so it never looks like
 * consent can be skipped. The hint says why, and is dropped once it no longer applies.
 */
export function PdpaConsentForm() {
  const [checked, setChecked] = useState(false);

  return (
    <form action="/api/onboarding/pdpa" method="POST" className="flex flex-col gap-4">
      <label htmlFor="pdpa-consent" className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md p-1 text-body-sm">
        <Checkbox
          id="pdpa-consent"
          name="consent"
          required
          className="mt-0.5"
          checked={checked}
          onCheckedChange={(next) => setChecked(next === true)}
        />
        <span>{messages.copy}</span>
      </label>
      <div className="flex flex-col gap-2">
        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={!checked}
          aria-describedby={checked ? undefined : "pdpa-consent-hint"}
        >{messages.copy2}</Button>
        {!checked && (
          <p id="pdpa-consent-hint" className="text-center text-caption text-subtle-foreground">{messages.copy3}</p>
        )}
      </div>
    </form>
  );
}
