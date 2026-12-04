/// <reference lib="dom" />

import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 全局测试环境已注册。
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// EmptyState（空态引导）内部使用 useIntlayer("semantic")——测试环境统一返回 key
mock.module("next-intlayer", () => ({
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_target, key) =>
          ["emptyTitle", "emptyDescription", "retry"].includes(String(key)) ? String(key) : String(key),
      },
    ),
}));

import React, { act, useState } from "react";

import { createRoot } from "react-dom/client";

import { Tabs } from "@/components/ui/tabs";

import {
  ManagementDialogs,
  ProviderTab,
  type ProviderRow,
  type SourceRow,
  type SmtpForm,
} from "./email-management-view";
import type { EmailContent } from "./smtp-fields";

const content = new Proxy(
  {},
  {
    get: (_target, key) => String(key),
  },
) as EmailContent;

const provider: ProviderRow = {
  id: "provider-1",
  sourceId: "better_auth",
  name: "Primary SMTP",
  host: "smtp.example.com",
  port: 465,
  secure: true,
  username: "mailer@example.com",
  fromAddress: "noreply@example.com",
  fromName: "Open Template",
  replyTo: null,
  maxRetries: 5,
  enabled: false,
  gatewayPriority: null,
  passwordConfigured: true,
};

const enabledProvider: ProviderRow = { ...provider, id: "provider-2", gatewayPriority: 1 };

const sources: SourceRow[] = [
  { id: "better_auth", name: "Better Auth", implemented: true, enabled: true },
  { id: "casdoor", name: "Casdoor", implemented: false, enabled: false },
];

const emptyForm: SmtpForm = {
  name: "",
  host: "",
  port: 587,
  secure: false,
  username: "",
  password: "",
  fromAddress: "",
  fromName: "",
  replyTo: "",
};

function ProviderHarness({
  providers,
  onVerifySaved = mock(() => {}),
  onSendTest = mock(() => {}),
  onOpenCreate = mock(() => {}),
}: {
  providers: ProviderRow[];
  onVerifySaved?: (id: string) => void;
  onSendTest?: (id: string) => void;
  onOpenCreate?: () => void;
}) {
  const [form, setForm] = useState(emptyForm);
  return React.createElement(
    Tabs,
    { defaultValue: "providers" },
    React.createElement(ProviderTab, {
      content,
      sources,
      providers,
      form,
      setForm,
      createOpen: false,
      busy: null,
      errors: {},
      onOpenCreate,
      onCloseCreate: mock(() => {}),
      onVerifyDraft: mock(() => {}),
      onSave: mock(() => {}),
      onEdit: mock(() => {}),
      onVerifySaved,
      onSendTest,
      onRequestDelete: mock(() => {}),
    }),
  );
}

function DialogHarness({
  onDelete,
  editTarget = null,
  onCloseEdit = mock(() => {}),
}: {
  onDelete: (id: string) => Promise<boolean>;
  editTarget?: ProviderRow | null;
  onCloseEdit?: () => void;
}) {
  const [deleteTarget, setDeleteTarget] = useState<ProviderRow | null>(provider);
  const [editForm, setEditForm] = useState(emptyForm);
  return React.createElement(ManagementDialogs, {
    content,
    editTarget,
    editForm,
    setEditForm,
    deleteTarget,
    busy: null,
    errors: {},
    onCloseEdit,
    onSave: mock(() => {}),
    onSetDeleteTarget: setDeleteTarget,
    onDelete,
  });
}

function render(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  return { container, unmount: () => act(() => root.unmount()) };
}

function click(element: Element | null) {
  if (!(element instanceof HTMLElement)) throw new Error("Button not found");
  act(() => element.click());
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("email-management-view", () => {
  it("renders the add button and the empty provider state", () => {
    const { container, unmount } = render(React.createElement(ProviderHarness, { providers: [] }));

    expect(container.textContent).toContain("addProviderButton");
    expect(container.textContent).toContain("emptyProviders");

    unmount();
  });

  it("keeps test delivery available for an account outside the gateway", () => {
    const { container, unmount } = render(React.createElement(ProviderHarness, { providers: [provider] }));
    const testButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "testEmail");

    expect(testButton).toHaveProperty("disabled", false);
    expect(container.textContent).toContain("smtp.example.com:465");

    unmount();
  });

  it("submits a delete confirmation once and closes after success", async () => {
    let resolveDelete: ((result: boolean) => void) | undefined;
    const onDelete = mock(
      () =>
        new Promise<boolean>((resolve) => {
          resolveDelete = resolve;
        }),
    );
    const { unmount } = render(React.createElement(DialogHarness, { onDelete }));
    const confirm = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "delete" && button.closest("[data-slot='alert-dialog-content']"),
    );

    click(confirm ?? null);
    click(confirm ?? null);
    expect(onDelete).toHaveBeenCalledTimes(1);

    await act(async () => resolveDelete?.(true));
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();

    unmount();
  });

  it("marks the active provider with a highlight badge and pins it first", () => {
    const { container, unmount } = render(
      React.createElement(ProviderHarness, { providers: [provider, enabledProvider] }),
    );
    const cards = container.querySelectorAll("[data-slot='card'][data-active]");

    expect(cards.length).toBe(2);
    expect(cards[0]).toHaveProperty("dataset.active", "true");
    expect(cards[1]).toHaveProperty("dataset.active", "false");
    expect(cards[0]?.className).toContain("ring-primary/25");
    expect(container.textContent).toContain("providerInGateway");
    expect(container.textContent).toContain("credentialConfigured");

    unmount();
  });

  it("runs verify and test callbacks from the provider action group", () => {
    const onVerifySaved = mock(() => {});
    const onSendTest = mock(() => {});
    const { container, unmount } = render(
      React.createElement(ProviderHarness, {
        providers: [enabledProvider],
        onVerifySaved,
        onSendTest,
      }),
    );

    const buttons = [...container.querySelectorAll("button")];
    const verifyButton = buttons.find(
      (button) => button.textContent === "verify" && button.closest("[data-slot='card'][data-active]"),
    );
    click(verifyButton ?? null);
    expect(onVerifySaved).toHaveBeenCalledWith("provider-2");

    const testButton = buttons.find(
      (button) => button.textContent === "testEmail" && button.closest("[data-slot='card'][data-active]"),
    );
    expect(testButton).toHaveProperty("disabled", false);
    click(testButton ?? null);
    expect(onSendTest).toHaveBeenCalledWith("provider-2");

    unmount();
  });

  it("shows a password placeholder and keeps the value empty when credentials are configured", async () => {
    render(React.createElement(DialogHarness, { onDelete: mock(async () => true), editTarget: provider }));
    await act(async () => {});

    const password = document.querySelector<HTMLInputElement>("#edit-smtp-password");
    expect(password).toHaveProperty("value", "");
    expect(password?.getAttribute("placeholder")).toBe("passwordPlaceholder");

    document.body.innerHTML = "";
  });
  it("emptyProvidersAction opens the create dialog", () => {
    const onOpenCreate = mock(() => {});
    const { container, unmount } = render(React.createElement(ProviderHarness, { providers: [], onOpenCreate }));
    const action = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "emptyProvidersAction",
    );
    click(action ?? null);
    expect(onOpenCreate).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("shows the unconfigured credential badge when no password is saved", () => {
    const { container, unmount } = render(
      React.createElement(ProviderHarness, {
        providers: [{ ...provider, passwordConfigured: false }],
      }),
    );

    expect(container.textContent).toContain("credentialNotConfigured");
    unmount();
  });

  it("closes the create dialog through its close button", async () => {
    const onCloseCreate = mock(() => {});
    function CreateHarness() {
      const [form, setForm] = useState(emptyForm);
      return React.createElement(
        Tabs,
        { defaultValue: "providers" },
        React.createElement(ProviderTab, {
          content,
          sources,
          providers: [],
          form,
          setForm,
          createOpen: true,
          busy: null,
          errors: {},
          onOpenCreate: mock(() => {}),
          onCloseCreate,
          onVerifyDraft: mock(() => {}),
          onSave: mock(() => {}),
          onEdit: mock(() => {}),
          onVerifySaved: mock(() => {}),
          onSendTest: mock(() => {}),
          onRequestDelete: mock(() => {}),
        }),
      );
    }
    render(React.createElement(CreateHarness));
    await act(async () => {});
    const close = [...document.querySelectorAll("[data-slot='dialog-content'] button")].find(
      (button) => button.querySelector(".sr-only")?.textContent === "Close",
    );
    expect(close).toBeTruthy();
    await act(async () => {
      (close as HTMLElement).click();
    });
    expect(onCloseCreate).toHaveBeenCalledTimes(1);
    document.body.innerHTML = "";
  });

  it("sheet close button dismisses through onOpenChange", async () => {
    const onCloseEdit = mock(() => {});
    render(
      React.createElement(DialogHarness, {
        onDelete: mock(async () => true),
        editTarget: provider,
        onCloseEdit,
      }),
    );
    await act(async () => {});
    const close = [...document.querySelectorAll("[data-slot='sheet-content'] button")].find(
      (button) => button.querySelector(".sr-only")?.textContent === "Close",
    );
    expect(close).toBeTruthy();
    await act(async () => {
      (close as HTMLElement).click();
    });
    expect(onCloseEdit).toHaveBeenCalledTimes(1);
    document.body.innerHTML = "";
  });
});
