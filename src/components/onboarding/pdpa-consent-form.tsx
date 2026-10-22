"use client";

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
        <span>ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น</span>
      </label>
      <div className="flex flex-col gap-2">
        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={!checked}
          aria-describedby={checked ? undefined : "pdpa-consent-hint"}
        >
          ยินยอมและดำเนินการต่อ
        </Button>
        {!checked && (
          <p id="pdpa-consent-hint" className="text-center text-caption text-subtle-foreground">
            ติ๊กยินยอมด้านบนก่อน จึงจะกดต่อได้
          </p>
        )}
      </div>
    </form>
  );
}
