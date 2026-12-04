/// <reference lib="dom" />

/**
 * Banner 管理页取数模型（`banners-page-model.ts`）：
 * - 跳转展示：公告类型带前缀，缺失值回落 `-`；
 * - 运营位展示：字典名称 + 尺寸，字典缺失回落 code，运营位已下线回落 id；
 * - 列表取数：筛选映射为服务端参数（`all` 不下发），筛选变更回第 1 页；
 * - 翻页夹取到 `[1, totalPages]`。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockListBanners = mock(async () => ({
  ok: true,
  data: { items: [], total: 45 },
}));

mock.module("@/actions/content", () => ({
  adminListBanners: mockListBanners,
  adminListPlacements: mock(async () => ({ ok: true, data: [] })),
  adminListAnnouncementOptions: mock(async () => ({ ok: true, data: [] })),
}));
mock.module("@/actions/roles", () => ({
  adminListRoles: mock(async () => ({ ok: true, data: { items: [], total: 0 } })),
  adminListRoleOptions: mock(async () => ({ ok: true, data: [] })),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, prefetch: () => {} }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("intlayer", () => ({ getLocalizedUrl: (path: string) => path }));
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: () => ({ "admin-pages.queryFailed": "查询失败" }),
}));

const { linkLabel, placementLabel, useBannersList } = await import("./banners-page-model");

beforeEach(() => {
  mockListBanners.mockClear();
});

describe("linkLabel", () => {
  it("公告类型带前缀", () => {
    expect(linkLabel({ linkType: "announcement", linkValue: "ann_1" } as never)).toBe("公告:ann_1");
  });

  it("外链直接展示，缺失回落 -", () => {
    expect(linkLabel({ linkType: "url", linkValue: "https://x.dev" } as never)).toBe("https://x.dev");
    expect(linkLabel({ linkType: "url", linkValue: null } as never)).toBe("-");
  });
});

describe("placementLabel", () => {
  const placements = [{ id: "pl_1", code: "home_hero", width: 750, height: 360 }] as never[];

  it("字典命中：名称 + 尺寸", () => {
    expect(placementLabel(placements, { home_hero: { value: "首页头图" } }, "pl_1")).toBe("首页头图 (750×360)");
  });

  it("字典缺失回落 code", () => {
    expect(placementLabel(placements, {}, "pl_1")).toBe("home_hero (750×360)");
  });

  it("运营位已下线回落 id", () => {
    expect(placementLabel(placements, {}, "pl_x")).toBe("pl_x");
  });
});

describe("useBannersList", () => {
  /** 渲染 hook 并暴露最新状态 */
  function renderList() {
    const ref: { value: ReturnType<typeof useBannersList> | null } = { value: null };
    function Probe() {
      const state = useBannersList();
      React.useEffect(() => {
        ref.value = state;
      });
      return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(Probe));
    });
    return {
      get: () => {
        if (!ref.value) throw new Error("hook not rendered");
        return ref.value;
      },
      unmount: () => {
        act(() => {
          root.unmount();
        });
        container.remove();
      },
    };
  }

  it("首屏：all 筛选不下发 channel/placementId，totalPages 按每页 20 计算", async () => {
    const { get, unmount } = renderList();
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockListBanners).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, channel: undefined, placementId: undefined }),
    );
    expect(get().totalPages).toBe(3);
    expect(get().loading).toBe(false);
    unmount();
  });

  it("渠道筛选变更：回第 1 页并按枚举下发", async () => {
    const { get, unmount } = renderList();
    await act(async () => {
      await Promise.resolve();
    });
    mockListBanners.mockClear();

    await act(async () => {
      get().onChannelChange("web");
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(get().channel).toBe("web");
    expect(get().page).toBe(1);
    expect(mockListBanners).toHaveBeenLastCalledWith(expect.objectContaining({ channel: "web", page: 1 }));
    unmount();
  });

  it("翻页夹取到有效范围", async () => {
    const { get, unmount } = renderList();
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      get().onPageChange(99);
    });
    expect(get().page).toBe(3);

    await act(async () => {
      get().onPageChange(-5);
    });
    expect(get().page).toBe(1);
    unmount();
  });

  it("重置：清空全部筛选并回第 1 页", async () => {
    const { get, unmount } = renderList();
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      get().onSubmitSearch("banner");
      get().onPlacementChange("pl_1");
    });
    await act(async () => {
      get().onReset();
    });

    expect(get().searchDraft).toBe("");
    expect(get().placementFilter).toBe("all");
    expect(get().page).toBe(1);
    unmount();
  });
});
