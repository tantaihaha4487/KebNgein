import Image from "next/image";
import { LandmarkIcon } from "lucide-react";
import { getThaiBankCode, THAI_BANK_CODES, THAI_BANK_LABELS, THAI_BANK_LOGO_COLORS } from "@/lib/validation/bank-account";

export function PaymentChannelLogo({ kind, bankName }: {
  kind: "promptpay" | "bank_transfer";
  bankName?: string | null;
}) {
  if (kind === "promptpay") {
    return (
      <Image
        src="/payment-logos/promptpay.png"
        alt=""
        width={48}
        height={16}
        unoptimized
        className="h-auto w-12 shrink-0 rounded-xs bg-white"
      />
    );
  }

  const name = bankName?.trim() ?? "";
  const bankCode = getThaiBankCode(name) ?? THAI_BANK_CODES.find(
    (code) => THAI_BANK_LABELS[code].replace(/ \(.*\)$/, "") === name,
  );
  if (!bankCode) return <LandmarkIcon aria-hidden className="size-5 shrink-0" />;

  return (
    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm" style={{ backgroundColor: THAI_BANK_LOGO_COLORS[bankCode] }}>
      <Image src={`/bank-logos/${bankCode}.webp`} alt="" width={20} height={20} unoptimized />
    </span>
  );
}
