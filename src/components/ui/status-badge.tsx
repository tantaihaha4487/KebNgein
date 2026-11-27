import { uiStatusBadgeMessages as messages } from "@/i18n/messages/th/common/ui";

import {
  AlertTriangleIcon,
  BanIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  ClockIcon,
  FileTextIcon,
  LinkIcon,
  LoaderIcon,
  MailCheckIcon,
  SendIcon,
  UserCheckIcon,
  WalletIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { getDisplayPaymentStatus } from "@/lib/billing/overdue"
import { cn } from "@/lib/utils"
import type {
  CollectionStatus,
  NotificationJobStatus,
  PaymentStatus,
  StudentRecordStatus,
  UserStatus,
  TreasuryEntryStatus,
  TreasuryEntryType,
} from "@/lib/constants"

/**
 * The single source of truth for how a status looks anywhere in the app.
 *
 * Before this existed, `PAYMENT_STATUS_LABELS` / `_VARIANTS` were copy-pasted into eight
 * files and had already drifted: "จ่ายแล้ว" and "รอตรวจสอบ" both rendered as the same solid
 * green badge, and only one page ever used the semantic `--success` / `--warning` tokens.
 *
 * The colour assignment is chosen so status is *preattentive* — recognised as a shape and a
 * hue before the label is read:
 *
 *   unpaid          neutral   nothing is wrong yet, so nothing shouts
 *   pending_review  amber     in motion, but not the user's turn to act
 *   paid            green     the ONLY green on the screen now that primary is navy
 *   rejected        red       needs action
 *   overdue         red       needs action, and the deadline has passed
 *
 * Every chip pairs an icon with its label so the distinction survives colour-blindness and
 * greyscale printing (DESIGN.md rule 8).
 */

type Variant = "default" | "secondary" | "destructive" | "success" | "warning" | "info" | "outline"

type StatusSpec = {
  label: string
  variant: Variant
  icon: LucideIcon
}

const PAYMENT_STATUS: Record<PaymentStatus, StatusSpec> = {
  unpaid: { label: messages.unpaid, variant: "outline", icon: CircleDashedIcon },
  pending_review: { label: messages.pendingReview, variant: "warning", icon: ClockIcon },
  paid: { label: messages.paid, variant: "success", icon: CheckCircle2Icon },
  paid_by_credit: { label: messages.label, variant: "success", icon: WalletIcon },
  rejected: { label: messages.rejected, variant: "destructive", icon: XCircleIcon },
  overdue: { label: messages.overdue, variant: "destructive", icon: AlertTriangleIcon },
}

const COLLECTION_STATUS: Record<CollectionStatus, StatusSpec> = {
  draft: { label: messages.label2, variant: "outline", icon: FileTextIcon },
  active: { label: messages.loadingLabel, variant: "info", icon: LoaderIcon },
  completed: { label: messages.label3, variant: "success", icon: CheckCircle2Icon },
  cancelled: { label: messages.cancelLabel, variant: "secondary", icon: BanIcon },
}

const STUDENT_RECORD_STATUS: Record<StudentRecordStatus, StatusSpec> = {
  available: { label: messages.label4, variant: "outline", icon: CircleDashedIcon },
  linked: { label: messages.label5, variant: "success", icon: LinkIcon },
  disabled: { label: messages.closeLabel, variant: "secondary", icon: BanIcon },
}

const USER_STATUS: Record<UserStatus, StatusSpec> = {
  onboarding: { label: messages.loadingLabel2, variant: "outline", icon: CircleDashedIcon },
  pending: { label: messages.pendingLabel, variant: "warning", icon: ClockIcon },
  active: { label: messages.label6, variant: "success", icon: UserCheckIcon },
  rejected: { label: messages.label7, variant: "destructive", icon: XCircleIcon },
  disabled: { label: messages.closeLabel, variant: "secondary", icon: BanIcon },
}

const NOTIFICATION_STATUS: Record<NotificationJobStatus, StatusSpec> = {
  queued: { label: messages.pendingLabel2, variant: "outline", icon: ClockIcon },
  processing: { label: messages.loadingLabel3, variant: "info", icon: SendIcon },
  sent: { label: messages.submitLabel, variant: "success", icon: MailCheckIcon },
  failed: { label: messages.label8, variant: "destructive", icon: XCircleIcon },
  cancelled: { label: messages.cancel, variant: "secondary", icon: BanIcon },
}

function StatusChip({ spec, className }: { spec: StatusSpec; className?: string }) {
  const Icon = spec.icon
  return (
    <Badge
      data-slot="badge"
      variant={spec.variant}
      className={cn("h-7 gap-1.5", className)}
    >
      <Icon aria-hidden />
      {spec.label}
    </Badge>
  )
}

/**
 * Payment status chip.
 *
 * Pass the raw persisted `status` plus the collection's `dueDate` — overdue is derived here
 * via the shared `getDisplayPaymentStatus()` helper so no call site can forget to compute
 * it. Two pages previously inlined that logic and a third silently never showed "เกินกำหนด".
 */
function PaymentStatusBadge({
  status,
  dueDate,
  collectionStatus,
  className,
}: {
  status: PaymentStatus
  dueDate: Date
  /** A payment in a cancelled collection is frozen: show that instead of overdue/unpaid. */
  collectionStatus?: CollectionStatus
  className?: string
}) {
  const spec = collectionStatus === "cancelled"
    ? COLLECTION_STATUS.cancelled
    : PAYMENT_STATUS[getDisplayPaymentStatus(status, dueDate)]
  return <StatusChip spec={spec} className={className} />
}

function CollectionStatusBadge({
  status,
  className,
}: {
  status: CollectionStatus
  className?: string
}) {
  return <StatusChip spec={COLLECTION_STATUS[status]} className={className} />
}

function StudentRecordStatusBadge({
  status,
  className,
}: {
  status: StudentRecordStatus
  className?: string
}) {
  return <StatusChip spec={STUDENT_RECORD_STATUS[status]} className={className} />
}

function UserStatusBadge({ status, className }: { status: UserStatus; className?: string }) {
  return <StatusChip spec={USER_STATUS[status]} className={className} />
}

function NotificationStatusBadge({
  status,
  className,
}: {
  status: NotificationJobStatus
  className?: string
}) {
  return <StatusChip spec={NOTIFICATION_STATUS[status]} className={className} />
}

function TreasuryEntryBadge({
  entryType,
  status,
  className,
}: {
  entryType: TreasuryEntryType
  status: TreasuryEntryStatus
  className?: string
}) {
  const badgeClassName = cn("w-28", className)
  if (status === "voided") {
    return <StatusChip spec={{ label: messages.cancelLabel, variant: "secondary", icon: BanIcon }} className={badgeClassName} />
  }

  return (
    <StatusChip
      spec={
        entryType === "income"
          ? { label: messages.label9, variant: "success", icon: TrendingUpIcon }
          : { label: messages.label10, variant: "destructive", icon: TrendingDownIcon }
      }
      className={badgeClassName}
    />
  )
}

/** Label lookups for places that need the text without the chip (CSV exports, emails). */
const PAYMENT_STATUS_LABELS = Object.fromEntries(
  Object.entries(PAYMENT_STATUS).map(([key, spec]) => [key, spec.label])
) as Record<PaymentStatus, string>

export {
  CollectionStatusBadge,
  NotificationStatusBadge,
  PAYMENT_STATUS_LABELS,
  PaymentStatusBadge,
  StudentRecordStatusBadge,
  TreasuryEntryBadge,
  UserStatusBadge,
}
