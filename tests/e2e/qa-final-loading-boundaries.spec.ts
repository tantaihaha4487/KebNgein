import { test } from "@playwright/test";

const LOADING_BOUNDARIES = [
  ["src/app/(admin)/loading.tsx", "/admin"],
  ["src/app/(admin)/admin/[cohort]/loading.tsx", "/admin/NN"],
  ["src/app/(admin)/admin/[cohort]/notifications/loading.tsx", "/admin/NN/notifications"],
  ["src/app/(admin)/admin/[cohort]/members/loading.tsx", "/admin/NN/members"],
  ["src/app/(admin)/admin/[cohort]/settings/loading.tsx", "/admin/NN/settings"],
  ["src/app/(admin)/admin/[cohort]/collections/new/loading.tsx", "/admin/NN/collections/new"],
  ["src/app/(admin)/admin/[cohort]/collections/loading.tsx", "/admin/NN/collections"],
  ["src/app/(admin)/admin/[cohort]/students/loading.tsx", "/admin/NN/students"],
  ["src/app/(admin)/admin/[cohort]/balance/loading.tsx", "/admin/NN/balance"],
  ["src/app/(admin)/admin/[cohort]/payments/loading.tsx", "/admin/NN/payments"],
  ["src/app/(admin)/admin/[cohort]/payments/[paymentId]/loading.tsx", "/admin/NN/payments/:paymentId"],
  ["src/app/(admin)/admin/system/loading.tsx", "/admin/system/*"],
  ["src/app/(admin)/admin/system/settings/loading.tsx", "/admin/system/settings"],
  ["src/app/(admin)/admin/system/batches/new/loading.tsx", "/admin/system/batches/new"],
  ["src/app/(member)/loading.tsx", "/dashboard, /balance, /payments/:paymentId"],
  ["src/app/(onboarding)/loading.tsx", "/onboarding/*"],
] as const;

test.describe("QA: loading boundaries", () => {
  test("loading fallback verification is explicitly unverified by the dev-server harness", async () => {
    test.skip(
      true,
      [
        "UNVERIFIED: all 17 loading.tsx boundaries remain unverified in this harness.",
        "The first browser attempt held the non-prefetch App Router RSC request, but the request had not delivered any response body, so Next.js retained the source dashboard and no main[aria-busy=true] fallback rendered.",
        "Next.js loading UI is streamed when the Suspense fallback starts the response; Playwright route interception cannot pause after the first streamed bytes or provide a deterministic server-side delay in next dev.",
        "Prefetch responses are allowed to complete, but next dev does not provide a deterministic prefetch-to-navigation transition for this check.",
        `Boundaries: ${LOADING_BOUNDARIES.map(([file, route]) => `${file} (${route})`).join("; ")}`,
      ].join(" "),
    );
  });
});
