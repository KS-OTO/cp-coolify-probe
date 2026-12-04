/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationPrevious,
  PaginationNext,
  PaginationEllipsis,
} from "./pagination";

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("Pagination", () => {
  it("渲染 nav，带 role=navigation 与 aria-label=pagination", () => {
    const { container, unmount } = renderComponent(<Pagination />);
    const nav = container.querySelector("[data-slot='pagination']");
    expect(nav).not.toBeNull();
    expect(nav!.getAttribute("role")).toBe("navigation");
    expect(nav!.getAttribute("aria-label")).toBe("pagination");
    unmount();
  });

  it("Previous / Next 渲染与 aria-label", () => {
    const { container, unmount } = renderComponent(
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious href="/page/1" />
          </PaginationItem>
          <PaginationItem>
            <PaginationNext href="/page/3" />
          </PaginationItem>
        </PaginationContent>
      </Pagination>,
    );
    expect(container.querySelector("[data-slot='pagination-content']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='pagination-item']").length).toBe(2);

    const prev = container.querySelector("[data-slot='pagination-link'][aria-label='Go to previous page']");
    expect(prev).not.toBeNull();
    expect(prev!.getAttribute("href")).toBe("/page/1");
    expect(prev!.textContent).toContain("Previous");

    const next = container.querySelector("[data-slot='pagination-link'][aria-label='Go to next page']");
    expect(next).not.toBeNull();
    expect(next!.getAttribute("href")).toBe("/page/3");
    expect(next!.textContent).toContain("Next");
    unmount();
  });

  it("PaginationLink 渲染与 isActive 映射 aria-current / data-active", () => {
    const { container, unmount } = renderComponent(
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationLink href="/page/2" isActive>
              2
            </PaginationLink>
          </PaginationItem>
          <PaginationItem>
            <PaginationLink href="/page/3">3</PaginationLink>
          </PaginationItem>
        </PaginationContent>
      </Pagination>,
    );
    const links = Array.from(container.querySelectorAll("[data-slot='pagination-link']"));
    expect(links.length).toBe(2);
    expect(links[0].getAttribute("aria-current")).toBe("page");
    expect(links[0].getAttribute("data-active")).toBe("true");
    expect(links[0].textContent).toContain("2");
    // data-active={isActive}：isActive 为 falsy 时 React 不渲染该属性
    expect(links[1].getAttribute("aria-current")).toBeNull();
    expect(links[1].hasAttribute("data-active")).toBe(false);
    unmount();
  });

  it("PaginationEllipsis 渲染省略号", () => {
    const { container, unmount } = renderComponent(<PaginationEllipsis />);
    expect(container.querySelector("[data-slot='pagination-ellipsis']")).not.toBeNull();
    unmount();
  });
});
