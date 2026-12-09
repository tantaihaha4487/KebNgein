import { getEditableCohortSettings, toEffectiveCohortSettings } from "@/lib/cohorts";
import { renderCollectionNoticeTemplate } from "@/lib/email/collection-notice-template";
import { maskBankAccountNumber, normalizeBankAccountNumber } from "@/lib/validation/bank-account";
import { maskPromptPayId, normalizePromptPayId } from "@/lib/validation/promptpay-id";
import {
  maskDestinationIdentifier,
  resolveCollectionPaymentDestination,
  type IssuanceDestination,
} from "@/lib/payment-destination/resolve";
import { getCentralPaymentChannels } from "@/lib/payment-destination/server";
import type { PaymentChannelSettingsLike } from "@/lib/payment-destination/types";

const NO_CHANNELS = {
  promptPayEnabled: false, promptPayId: "", promptPayRecipientName: "",
  bankTransferEnabled: false, bankName: "", bankAccountNumber: "", bankAccountName: "",
};

/** The notice renderer keeps leading digits in its masks; previews here show only the last four. */
function tailOnlyMasks(text: string, sources: readonly PaymentChannelSettingsLike[]): string {
  const replacements = new Map<string, string>();
  for (const source of sources) {
    const promptPay = normalizePromptPayId(source.promptPayId ?? "");
    const bank = normalizeBankAccountNumber(source.bankAccountNumber ?? "");
    const variants = /^0[0-9]{9}$/.test(promptPay) ? [promptPay, `66${promptPay.slice(1)}`] : [promptPay];
    for (const digits of variants) {
      if (digits.length > 7) replacements.set(maskPromptPayId(digits), maskDestinationIdentifier(digits));
    }
    if (bank.length > 7) replacements.set(maskBankAccountNumber(bank), maskDestinationIdentifier(bank));
  }
  let result = text;
  for (const [mask, tail] of [...replacements].sort(([left], [right]) => right.length - left.length)) {
    result = result.replaceAll(mask, tail);
  }
  return result;
}

/**
 * Masked notice preview for a collection about to be issued with `destination`. Literal copies
 * of either source's saved numbers in the template are masked too, so the preview response never
 * carries a full PromptPay ID or account number.
 */
export async function renderDestinationEmailPreview(
  groupId: string,
  destination: IssuanceDestination,
  values: Record<string, string>,
): Promise<{ subject: string; body: string }> {
  const [stored, central] = await Promise.all([getEditableCohortSettings(groupId), getCentralPaymentChannels()]);
  const effective = toEffectiveCohortSettings(stored);
  const channels = destination.snapshot
    ? resolveCollectionPaymentDestination({ paymentDestination: destination.snapshot }, effective)
    : { ...effective, ...NO_CHANNELS };
  const { subject, text } = renderCollectionNoticeTemplate(
    { subject: effective.emailTemplateSubject, body: effective.emailTemplateBody },
    values,
    { ...channels, promptPayId: channels.promptPayId ?? "" },
    { preview: true, knownDestinations: [stored, central], useConfirmedDestination: Boolean(destination.snapshot) },
  );
  const sources = [stored, central, ...(destination.snapshot ? [destination.snapshot] : [])];
  return { subject: tailOnlyMasks(subject, sources), body: tailOnlyMasks(text, sources) };
}
