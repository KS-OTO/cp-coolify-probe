import { expect, it } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { PasskeySkeleton } from "./passkey-skeleton";

it("骨架渲染占位行", () => {
  const html = renderToStaticMarkup(<PasskeySkeleton />);
  expect(html).toContain("animate-pulse");
});
