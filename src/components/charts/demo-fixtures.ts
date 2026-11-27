import { chartsDemoFixturesMessages as messages } from "@/i18n/messages/th/admin/charts";

import type {
  CollectionChartData,
  CollectionProgressRow,
  IncomeSourceBreakdown,
  PaymentStatusCounts,
  TreasuryMonthPoint,
} from "@/lib/reports/finance-chart-types";

export const treasuryTrendChartFixture: TreasuryMonthPoint[] = [
  { month: "2026-05", incomeSatang: 5_250_000, expenseSatang: 1_850_000, balanceSatang: 7_400_000 },
  { month: "2026-06", incomeSatang: 4_880_000, expenseSatang: 2_120_000, balanceSatang: 10_160_000 },
  { month: "2026-07", incomeSatang: 6_100_000, expenseSatang: 3_400_000, balanceSatang: 12_860_000 },
  { month: "2026-08", incomeSatang: 4_560_000, expenseSatang: 2_450_000, balanceSatang: 14_970_000 },
  { month: "2026-09", incomeSatang: 7_230_000, expenseSatang: 2_900_000, balanceSatang: 19_300_000 },
  { month: "2026-10", incomeSatang: 5_880_000, expenseSatang: 3_150_000, balanceSatang: 22_030_000 },
];

export const incomeSourceBreakdownFixture: IncomeSourceBreakdown = {
  openingBalanceSatang: 4_500_000,
  collectedSatang: 17_840_000,
  manualIncomeSatang: 1_275_000,
};

export const collectionRateCountsFixture: PaymentStatusCounts = {
  paid: 86,
  paid_by_credit: 12,
  pending_review: 9,
  unpaid: 14,
  rejected: 3,
  overdue: 6,
};

export const collectionRateDonutFixture = {
  counts: collectionRateCountsFixture,
  paidSatang: 18_750_000,
  expectedSatang: 24_000_000,
};

export const collectionProgressBarsFixture: CollectionProgressRow[] = [
  {
    id: "collection-annual-fee",
    title: messages.title,
    dueDate: "2026-10-31",
    paidSatang: 14_250_000,
    pendingReviewSatang: 1_100_000,
    outstandingSatang: 2_200_000,
    overdueSatang: 450_000,
  },
  {
    id: "collection-orientation",
    title: messages.title2,
    dueDate: "2026-10-15",
    paidSatang: 5_760_000,
    pendingReviewSatang: 680_000,
    outstandingSatang: 1_240_000,
    overdueSatang: 320_000,
  },
  {
    id: "collection-club",
    title: messages.title3,
    dueDate: "2026-11-05",
    paidSatang: 2_100_000,
    pendingReviewSatang: 250_000,
    outstandingSatang: 4_750_000,
    overdueSatang: 0,
  },
  {
    id: "collection-shirt",
    title: messages.title4,
    dueDate: "2026-10-20",
    paidSatang: 7_850_000,
    pendingReviewSatang: 0,
    outstandingSatang: 0,
    overdueSatang: 0,
  },
];

export const collectionPaymentTimelineFixture: CollectionChartData = {
  collectionStatus: "active",
  targetSatang: 24_000_000,
  statusCounts: collectionRateCountsFixture,
  timeline: [
    { date: "2026-10-01", cumulativePaidSatang: 2_250_000 },
    { date: "2026-10-04", cumulativePaidSatang: 4_900_000 },
    { date: "2026-10-08", cumulativePaidSatang: 8_200_000 },
    { date: "2026-10-11", cumulativePaidSatang: 10_750_000 },
    { date: "2026-10-15", cumulativePaidSatang: 13_600_000 },
    { date: "2026-10-19", cumulativePaidSatang: 18_750_000 },
  ],
};
