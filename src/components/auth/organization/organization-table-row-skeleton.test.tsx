import { act } from "react";

import { expect, it, mock } from "bun:test";

import { createRoot } from "react-dom/client";

mock.module("@/components/auth/user/user-view", () => ({
  UserView: () => <span data-testid="user-view-skeleton" />,
}));

const { OrganizationTableRowSkeleton } = await import("./organization-table-row-skeleton");

it("骨架列数与 columnIds 完全一致（含 select/actions）", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() =>
    root.render(
      <table>
        <tbody>
          <OrganizationTableRowSkeleton columnIds={["select", "user", "role", "actions"]} />
        </tbody>
      </table>,
    ),
  );
  expect(container.querySelectorAll("td").length).toBe(4);
  act(() => root.unmount());
});
