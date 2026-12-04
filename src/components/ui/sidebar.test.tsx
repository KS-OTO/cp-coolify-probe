/// <reference lib="dom" />

/**
 * Sidebar：结构复杂（SidebarProvider 提供 Context + TooltipProvider），
 * 仅测试可独立渲染的部分（Sidebar/SidebarHeader/SidebarMenu/SidebarMenuButton 等）。
 * 用 collapsible="none" 走纯 div 渲染路径（无 Sheet/Tooltip portal），
 * 依赖 useIsMobile → window.matchMedia，已在顶部补 stub。
 */
import { describe, it, expect, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import Link from "next/link";
import React, { act } from "react";

mock.module("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode } & Record<string, unknown>) =>
    React.createElement("a", { href, ...rest }, children as React.ReactNode),
}));

import { createRoot } from "react-dom/client";

// layout 字典 mock（与 layout.content.ts 中 layout.sidebar.* 默认值一致）
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "layout") {
      return {
        "layout.sidebar.toggle": "Toggle Sidebar",
        "layout.sidebar.title": "Sidebar",
        "layout.sidebar.description": "Displays the mobile sidebar.",
      };
    }
    return {};
  },
}));

// 移动端判定 mock：由 mobileViewport 开关驱动（happy-dom 下 innerWidth 不可写）
let mobileViewport = false;
mock.module("@/hooks/use-mobile", () => ({
  useIsMobile: () => mobileViewport,
}));

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "./sidebar";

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

describe("Sidebar（侧边栏组件）", () => {
  it("SidebarProvider 包裹下渲染完整结构 data-slot", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <Sidebar collapsible="none">
          <SidebarHeader>头部</SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>分组</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive>首页</SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton>设置</SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>底部</SidebarFooter>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar-wrapper']")).not.toBeNull();
    expect(container.querySelector("[data-slot='sidebar']")).not.toBeNull();
    expect(container.querySelector("[data-slot='sidebar-header']")?.textContent).toContain("头部");
    expect(container.querySelector("[data-slot='sidebar-content']")).not.toBeNull();
    expect(container.querySelector("[data-slot='sidebar-group']")).not.toBeNull();
    expect(container.querySelector("[data-slot='sidebar-group-label']")?.textContent).toContain("分组");
    expect(container.querySelector("[data-slot='sidebar-menu']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='sidebar-menu-item']").length).toBe(2);
    const buttons = container.querySelectorAll("[data-slot='sidebar-menu-button']");
    expect(buttons[0]?.textContent).toContain("首页");
    expect(buttons[0]?.getAttribute("data-active")).toBe("true");
    expect(buttons[1]?.getAttribute("data-active")).toBe("false");
    expect(container.querySelector("[data-slot='sidebar-footer']")?.textContent).toContain("底部");
    unmount();
  });

  it("SidebarTrigger 渲染在 Provider 内", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <SidebarTrigger />
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar-trigger']")).not.toBeNull();
    unmount();
  });

  it("SidebarMenuButton 带 tooltip 时包一层 Tooltip 且不崩溃", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <Sidebar collapsible="none">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="首页">首页</SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar-menu-button']")?.textContent).toContain("首页");
    unmount();
  });

  it("SidebarTrigger 无障碍文案读取 layout 字典（Toggle Sidebar）", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <SidebarTrigger />
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar-trigger']")?.textContent).toContain("Toggle Sidebar");
    unmount();
  });

  it("SidebarRail 无障碍 aria-label/title 读取 layout 字典", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <SidebarRail />
      </SidebarProvider>,
    );
    const rail = container.querySelector("[data-slot='sidebar-rail']");
    expect(rail?.getAttribute("aria-label")).toBe("Toggle Sidebar");
    expect(rail?.getAttribute("title")).toBe("Toggle Sidebar");
    unmount();
  });
});

describe("SidebarProvider（状态与快捷键）", () => {
  it("在 Provider 之外调用 useSidebar 抛出明确错误", () => {
    function Probe() {
      useSidebar();
      return null;
    }
    expect(() => renderComponent(<Probe />)).toThrow("useSidebar must be used within a SidebarProvider.");
  });

  it("点击 SidebarTrigger 折叠侧边栏并写入 cookie", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <Sidebar>
          <SidebarTrigger />
        </Sidebar>
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state")).toBe("expanded");
    const trigger = container.querySelector("[data-slot='sidebar-trigger']") as HTMLButtonElement;
    act(() => {
      trigger.click();
    });
    expect(document.cookie).toContain("sidebar_state=false");
    expect(container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state")).toBe("collapsed");
    unmount();
  });

  it("SidebarTrigger 先调用传入的 onClick 再切换", () => {
    const onClick = mock(() => {});
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <SidebarTrigger onClick={onClick} />
      </SidebarProvider>,
    );
    act(() => {
      (container.querySelector("[data-slot='sidebar-trigger']") as HTMLButtonElement).click();
    });
    expect(onClick).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("SidebarRail 点击切换状态", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <Sidebar>
          <SidebarRail />
        </Sidebar>
      </SidebarProvider>,
    );
    act(() => {
      (container.querySelector("[data-slot='sidebar-rail']") as HTMLButtonElement).click();
    });
    expect(container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state")).toBe("collapsed");
    unmount();
  });

  it("Ctrl+B 快捷键切换侧边栏", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <Sidebar />
      </SidebarProvider>,
    );
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true }));
    });
    expect(container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state")).toBe("collapsed");
    unmount();
  });

  it("非快捷键按键不切换侧边栏", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen>
        <Sidebar />
      </SidebarProvider>,
    );
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "b" }));
    });
    expect(container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state")).toBe("expanded");
    unmount();
  });

  it("受控 open 时以外部值为准", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider open={false}>
        <Sidebar />
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state")).toBe("collapsed");
    unmount();
  });

  it("受控模式下切换通过 onOpenChange 回调外传（内部状态不变）", () => {
    const onOpenChange = mock(() => {});
    const { container, unmount } = renderComponent(
      <SidebarProvider open onOpenChange={onOpenChange}>
        <Sidebar>
          <SidebarTrigger />
        </Sidebar>
      </SidebarProvider>,
    );
    act(() => {
      (container.querySelector("[data-slot='sidebar-trigger']") as HTMLButtonElement).click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(container.querySelector("[data-slot='sidebar']")?.getAttribute("data-state")).toBe("expanded");
    unmount();
  });

  it("自定义 style 覆盖默认 CSS 变量", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider style={{ "--sidebar-width": "20rem" } as React.CSSProperties} />,
    );
    const wrapper = container.querySelector("[data-slot='sidebar-wrapper']") as HTMLElement;
    expect(wrapper.style.getPropertyValue("--sidebar-width")).toBe("20rem");
    expect(wrapper.style.getPropertyValue("--sidebar-width-icon")).toBe("3rem");
    unmount();
  });
});

describe("Sidebar（布局变体）", () => {
  it("桌面端 offcanvas 折叠时同步 data-collapsible 与 gap/container 外观", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen={false}>
        <Sidebar side="right" variant="floating">
          <SidebarContent>内容</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );
    const sidebar = container.querySelector("[data-slot='sidebar']");
    expect(sidebar?.getAttribute("data-state")).toBe("collapsed");
    expect(sidebar?.getAttribute("data-collapsible")).toBe("offcanvas");
    expect(sidebar?.getAttribute("data-side")).toBe("right");
    expect(sidebar?.getAttribute("data-variant")).toBe("floating");
    const containerEl = container.querySelector("[data-slot='sidebar-container']");
    expect(containerEl?.className).toContain("right-0");
    expect(container.querySelector("[data-slot='sidebar-gap']")).not.toBeNull();
    expect(container.querySelector("[data-slot='sidebar-inner']")?.textContent).toContain("内容");
    unmount();
  });

  it("variant=inset + collapsible=icon 时使用图标宽度", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen={false}>
        <Sidebar variant="inset" collapsible="icon" side="left" />
      </SidebarProvider>,
    );
    const sidebar = container.querySelector("[data-slot='sidebar']");
    expect(sidebar?.getAttribute("data-collapsible")).toBe("icon");
    const containerEl = container.querySelector("[data-slot='sidebar-container']");
    expect(containerEl?.className).toContain("left-0");
    unmount();
  });

  it("移动端默认折叠抽屉，点击 Trigger 后渲染 Sheet（含无障碍标题）", () => {
    mobileViewport = true;
    try {
      const { container, unmount } = renderComponent(
        <SidebarProvider defaultOpen>
          <SidebarTrigger />
          <Sidebar>
            <SidebarContent>移动内容</SidebarContent>
          </Sidebar>
        </SidebarProvider>,
      );
      // 移动端不渲染桌面结构，抽屉初始关闭
      expect(container.querySelector("[data-slot='sidebar']")).toBeNull();
      expect(document.body.querySelector("[data-slot='sidebar'][data-mobile='true']")).toBeNull();

      act(() => {
        (container.querySelector("[data-slot='sidebar-trigger']") as HTMLButtonElement).click();
      });

      const mobileSidebar = document.body.querySelector("[data-slot='sidebar'][data-mobile='true']");
      expect(mobileSidebar).not.toBeNull();
      expect(document.body.textContent).toContain("Displays the mobile sidebar.");
      expect(document.body.textContent).toContain("移动内容");
      unmount();
    } finally {
      mobileViewport = false;
    }
  });
});

describe("Sidebar（子组件结构）", () => {
  it("SidebarInset / SidebarInput / SidebarSeparator 渲染并合并 className", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider>
        <SidebarInset className="custom-inset">主区</SidebarInset>
        <SidebarInput placeholder="搜索" className="custom-input" />
        <SidebarSeparator className="custom-separator" />
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar-inset']")?.className).toContain("custom-inset");
    const input = container.querySelector("[data-slot='sidebar-input']") as HTMLInputElement;
    expect(input.placeholder).toBe("搜索");
    expect(input.className).toContain("custom-input");
    expect(container.querySelector("[data-slot='sidebar-separator']")?.className).toContain("custom-separator");
    unmount();
  });

  it("SidebarGroupAction / SidebarMenuAction / SidebarMenuBadge 渲染", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider>
        <Sidebar collapsible="none">
          <SidebarGroup>
            <SidebarGroupAction aria-label="添加分组">+</SidebarGroupAction>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton>项目</SidebarMenuButton>
                <SidebarMenuAction showOnHover aria-label="更多">
                  ⋯
                </SidebarMenuAction>
                <SidebarMenuBadge>5</SidebarMenuBadge>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar-group-action']")).not.toBeNull();
    expect(container.querySelector("[data-slot='sidebar-menu-action']")).not.toBeNull();
    expect(container.querySelector("[data-slot='sidebar-menu-badge']")?.textContent).toBe("5");
    unmount();
  });

  it("SidebarMenuSkeleton 控制图标占位", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider>
        <SidebarMenuSkeleton showIcon data-testid="skeleton" />
        <SidebarMenuSkeleton />
      </SidebarProvider>,
    );
    const skeletons = container.querySelectorAll("[data-slot='sidebar-menu-skeleton']");
    expect(skeletons.length).toBe(2);
    expect(container.querySelectorAll("[data-sidebar='menu-skeleton-icon']").length).toBe(1);
    expect(container.querySelector("[data-sidebar='menu-skeleton-text']")?.getAttribute("style")).toContain(
      "--skeleton-width",
    );
    unmount();
  });

  it("SidebarMenuSub / SubItem / SubButton 渲染子菜单层级", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider>
        <Sidebar collapsible="none">
          <SidebarMenuSub>
            <SidebarMenuSubItem>
              <SidebarMenuSubButton size="sm">子项一</SidebarMenuSubButton>
            </SidebarMenuSubItem>
            <SidebarMenuSubItem>
              <SidebarMenuSubButton isActive>子项二</SidebarMenuSubButton>
            </SidebarMenuSubItem>
          </SidebarMenuSub>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-slot='sidebar-menu-sub']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='sidebar-menu-sub-item']").length).toBe(2);
    const buttons = container.querySelectorAll("[data-slot='sidebar-menu-sub-button']");
    expect(buttons[0]?.getAttribute("data-size")).toBe("sm");
    expect(buttons[0]?.className).toContain("text-xs");
    expect(buttons[1]?.getAttribute("data-active")).toBe("true");
    unmount();
  });

  it("asChild 变体渲染为传入元素", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider>
        <Sidebar collapsible="none">
          <SidebarGroupLabel asChild>
            <h3 data-testid="label-link">分组标题</h3>
          </SidebarGroupLabel>
          <SidebarGroupAction asChild>
            <Link href="/new" data-testid="action-link">
              新建
            </Link>
          </SidebarGroupAction>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <Link href="/home" data-testid="button-link">
                  首页
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <SidebarMenuSub>
            <SidebarMenuSubItem>
              <SidebarMenuSubButton asChild>
                <Link href="/sub" data-testid="sub-link">
                  子项
                </Link>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          </SidebarMenuSub>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(container.querySelector("[data-testid='label-link']")).not.toBeNull();
    expect(container.querySelector("[data-testid='action-link']")).not.toBeNull();
    expect(container.querySelector("[data-testid='button-link']")).not.toBeNull();
    expect(container.querySelector("[data-testid='sub-link']")).not.toBeNull();
    // asChild 时不再渲染默认标签名
    expect(container.querySelector("button[data-slot='sidebar-menu-button']")).toBeNull();
    unmount();
  });

  it("SidebarMenuButton 支持 outline 变体与对象式 tooltip", () => {
    const { container, unmount } = renderComponent(
      <SidebarProvider defaultOpen={false}>
        <Sidebar collapsible="none">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton variant="outline" size="lg" tooltip={{ children: "提示" }}>
                导出
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </Sidebar>
      </SidebarProvider>,
    );
    const button = container.querySelector("[data-slot='sidebar-menu-button']");
    expect(button?.getAttribute("data-size")).toBe("lg");
    expect(button?.textContent).toContain("导出");
    unmount();
  });
});
