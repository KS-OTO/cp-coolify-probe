/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableFooter, TableCaption } from "./table";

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

describe("Table 系列", () => {
  it("完整表格结构渲染表头与行内容", () => {
    const { container, unmount } = renderComponent(
      <Table>
        <TableCaption>用户列表</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>姓名</TableHead>
            <TableHead>邮箱</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>张三</TableCell>
            <TableCell>a@b.c</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>共 1 人</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );
    expect(container.querySelector("[data-slot='table']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table-container']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table-header']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table-body']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table-footer']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table-caption']")?.textContent).toContain("用户列表");

    const heads = Array.from(container.querySelectorAll("[data-slot='table-head']"));
    expect(heads.map((h) => h.textContent)).toEqual(["姓名", "邮箱"]);

    const rows = Array.from(container.querySelectorAll("[data-slot='table-row']"));
    expect(rows.length).toBe(3);
    const cells = Array.from(container.querySelectorAll("[data-slot='table-cell']"));
    expect(cells.map((c) => c.textContent)).toEqual(["张三", "a@b.c", "共 1 人"]);
    unmount();
  });

  it("className 合并", () => {
    const { container, unmount } = renderComponent(
      <Table className="t-blank">
        <TableRow className="t-row">x</TableRow>
      </Table>,
    );
    expect(container.querySelector("[data-slot='table']")!.className).toContain("t-blank");
    expect(container.querySelector("[data-slot='table-row']")!.className).toContain("t-row");
    unmount();
  });
});
