import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MotionProvider } from "@/components/motion/motion-provider";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerList, StaggerItem } from "@/components/motion/stagger";

test("member sections and rows are readable before client animation playback", () => {
  const html = renderToStaticMarkup(createElement(MotionProvider, null,
    createElement(FadeIn, null,
      createElement(StaggerList, null,
        createElement(StaggerItem, null, "ยอดที่ต้องจ่าย 100.00 บาท"),
      ),
    ),
  ));
  assert.match(html, /ยอดที่ต้องจ่าย 100\.00 บาท/);
  assert.doesNotMatch(html, /opacity:\s*0(?:[;"}]|$)/);
  assert.doesNotMatch(html, /visibility:\s*hidden/);
});
