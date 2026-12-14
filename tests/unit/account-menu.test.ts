import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountMenu } from "@/components/nav/account-menu";

test("account menu button is disabled in server HTML, before React can open it", () => {
  const props = { href: "/support", label: "แจ้งปัญหา", menuLabel: "เมนูบัญชี" } as ComponentProps<typeof AccountMenu>;
  const button = renderToStaticMarkup(createElement(AccountMenu, props, "สมาชิก")).match(/<button[^>]*>/)?.[0];
  assert.match(button ?? "", /aria-label="เมนูบัญชี"/);
  assert.match(button ?? "", / disabled=""/);
});
