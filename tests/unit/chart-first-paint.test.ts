import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Area, AreaChart, Bar, BarChart } from "recharts";
import { ChartContainer } from "@/components/ui/chart";
import { IncomeSourceDonut } from "@/components/charts/income-source-donut";
import { CollectionRateDonut } from "@/components/charts/collection-rate-donut";
import { TreasuryTrendChart } from "@/components/charts/treasury-trend-chart";

test("financial donut charts include visible SVG segments before hydration", () => {
  for (const content of [
    createElement(IncomeSourceDonut, { breakdown: { openingBalanceSatang: 150000, collectedSatang: 788000, manualIncomeSatang: 260000 } }),
    createElement(CollectionRateDonut, { paidSatang: 5000, expectedSatang: 10000 }),
  ]) {
    const html = renderToStaticMarkup(content);
    assert.match(html, /data-chart-static="pie"/);
    assert.match(html, /<circle/);
    assert.doesNotMatch(html, /NaN|Infinity/);
  }
});

test("first-paint donut gaps preserve small positive income segments", () => {
  const html = renderToStaticMarkup(createElement(IncomeSourceDonut, {
    breakdown: { openingBalanceSatang: 0, collectedSatang: 99500, manualIncomeSatang: 500 },
  }));
  const lengths = Array.from(html.matchAll(/stroke-dasharray="([^ ]+) 100"/g), ([, length]) => Number(length));
  assert.equal(lengths.length, 2);
  assert.ok(lengths.every((length) => length > 0));
});

test("fund trends render their series before hydration, including negative balances", () => {
  const html = renderToStaticMarkup(createElement(TreasuryTrendChart, {
    points: [
      { month: "2026-10", incomeSatang: 0, expenseSatang: 5000, balanceSatang: -5000 },
      { month: "2026-11", incomeSatang: 10000, expenseSatang: 0, balanceSatang: 5000 },
    ],
  }));
  assert.match(html, /data-chart-static="cartesian"/);
  assert.match(html, /<path/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test("shared first-paint charts support zero-valued area and negative bar series", () => {
  for (const plot of [
    createElement(AreaChart, { data: [{ amount: 0 }] }, createElement(Area, { dataKey: "amount" })),
    createElement(BarChart, { data: [{ amount: -10000 }, { amount: 3000 }] }, createElement(Bar, { dataKey: "amount" })),
  ]) {
    const html = renderToStaticMarkup(createElement(ChartContainer, { config: {} } as ComponentProps<typeof ChartContainer>, plot));
    assert.match(html, /<svg/);
    assert.doesNotMatch(html, /NaN|Infinity/);
  }
});
