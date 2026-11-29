"use client";

import { Select } from "@base-ui/react/select";
import { Check, ChevronDown, Landmark } from "lucide-react";
import Image from "next/image";

import { adminSettingsFormMessages as messages } from "@/i18n/messages/th/admin/admin";
import { validationBankAccountMessages } from "@/i18n/messages/th/errors/validation";
import { cn } from "@/lib/utils";
import { OTHER_BANK_OPTION } from "@/lib/validation/bank-account";

const bankLabels = validationBankAccountMessages.thaiBanks;
type BankCode = keyof typeof bankLabels;

const bankColors: Record<BankCode, string> = {
  kbank: "#138f2d",
  scb: "#4e2e7f",
  ktb: "#1ba5e1",
  bbl: "#1e4598",
  bay: "#fec43b",
  ttb: "#0050a8",
  gsb: "#eb198d",
  baac: "#4b9b1d",
  uob: "#0b3979",
  cimb: "#7e2f36",
  kk: "#199cc5",
  tisco: "#12549f",
  lhb: "#6d6e71",
  ghb: "#f57d23",
  ibank: "#184615",
  tcrb: "#0a4ab3",
};

type BankOption = { value: string; label: string; code?: BankCode };

const placeholder: BankOption = { value: "", label: messages.bankSelectPlaceholder };
const options: BankOption[] = [
  placeholder,
  ...(Object.keys(bankLabels) as BankCode[]).map((code) => ({
    value: bankLabels[code],
    label: bankLabels[code],
    code,
  })),
  { value: OTHER_BANK_OPTION, label: messages.bankOtherOption },
];

function BankLogo({ option }: { option: BankOption }) {
  return (
    <span
      aria-hidden="true"
      data-slot={option.value ? "bank-logo" : undefined}
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-md",
        option.value === OTHER_BANK_OPTION && "bg-secondary text-secondary-foreground",
      )}
      style={option.code ? { backgroundColor: bankColors[option.code] } : undefined}
    >
      {option.code && (
        <Image
          alt=""
          className="size-6 object-contain"
          height={24}
          src={`/bank-logos/${option.code}.webp`}
          unoptimized
          width={24}
        />
      )}
      {option.value === OTHER_BANK_OPTION && <Landmark className="size-4" />}
    </span>
  );
}

export function BankSelect({
  id,
  value,
  onValueChange,
  invalid,
}: {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  invalid: boolean;
}) {
  const selected = options.find((option) => option.value === value) ?? placeholder;

  return (
    <Select.Root
      items={options}
      value={selected.value}
      onValueChange={(nextValue) => onValueChange(nextValue ?? "")}
    >
      <Select.Trigger
        id={id}
        aria-invalid={invalid}
        className="flex h-11 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-base transition-colors outline-none hover:border-primary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/10 md:text-body-sm"
      >
        {selected.value && <BankLogo option={selected} />}
        <Select.Value className="min-w-0 flex-1 truncate">{selected.label}</Select.Value>
        <Select.Icon className="shrink-0 text-muted-foreground">
          <ChevronDown aria-hidden="true" className="size-4" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner align="start" alignItemWithTrigger={false} sideOffset={4} className="isolate z-50">
          <Select.Popup className="w-(--anchor-width) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
            <Select.List className="max-h-[min(24rem,var(--available-height))] overflow-y-auto overscroll-contain p-1">
              {options.map((option) => (
                <Select.Item
                  key={option.value}
                  value={option.value}
                  label={option.label}
                  className="flex min-h-11 cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-body-sm outline-none select-none data-highlighted:bg-secondary data-highlighted:text-secondary-foreground"
                >
                  <BankLogo option={option} />
                  <Select.ItemText className="min-w-0 flex-1 break-words">{option.label}</Select.ItemText>
                  <span className="grid size-5 shrink-0 place-items-center">
                    <Select.ItemIndicator className="text-primary">
                      <Check aria-hidden="true" className="size-4" />
                    </Select.ItemIndicator>
                  </span>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
