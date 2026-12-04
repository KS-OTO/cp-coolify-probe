/**
 * E2E：Banner 管理（管理员 CRUD）与公共消费（首页 SSR / 公开 API）+ DB 对照。
 *
 * 覆盖矩阵（管理视角 × 用户视角）：
 * - 管理/创建：创建 2 条（不同运营位 / 可见性 / 有效期组合），管理端列表可见
 * - 管理/读取：管理端分页列表字段（channels / visibleToRoles / 派生状态 / 运营位规格）
 * - 管理/编辑：PATCH 只更新第 2 条（标题 / 可见性 / 有效期 / 跳转），断言变更并即时生效
 * - 管理/删除：删除刚编辑的第 2 条，第 1 条保留为对照（管理端 + DB + 首页仍可见）
 * - 用户/消费（匿名）：web 位 Banner 出现在首页 SSR；api 位 Banner 经公开接口按
 *   运营位返回字段；web 位不经对外接口（404 区域隔离）；未来时间窗 / 角色受限条目
 *   不对外返回；过期（ends_at ≤ now，开区间）后从公开端消失
 * - 权限：普通用户调用 Banner 管理写入/读取端点 → 401/403（模糊）且无副作用
 * - DB：banners 行数与字段（placement_id / channels / visible_to_roles / 时间窗 / link_*）
 *
 * 数据铁律（A-53/E2E 约定）：每种实体创建 **2 条**，仅删除被编辑的 1 条，另 1 条
 * 保留为对照并断言仍可见；标题一律 `E2E-<runId>-` 前缀（E2E_RUN_PREFIX 同口径，
 * 禁止全局模糊删除）；数据默认保留（E2E_KEEP_DATA 默认 true）。
 *
 * 前置：E2E_BASE_URL 指向已启动服务（迁移已应用、placements seed 在位：web_home_top
 * 为 web 渠道位，app_home_banner 为 api 渠道位）；种子管理员；E2E_DATABASE_URL 白名单库。
 *
 * @remarks 管理写入走 oRPC OpenAPI 通道（与对外 API 面同源）：PATCH 入参形状为
 * contract 的扁平对象 `{ id, ...fields }`（compact 结构下 id 为路径参数，其余字段即
 * 请求体，见 src/server/contracts/content.ts:98-115）。
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  BASE_URL,
  E2E_KEEP_DATA,
  E2E_RUN_ID,
  adminSignIn,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  provisionUser,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** runId 命名空间标题前缀（与 tests/shared/e2e-db.ts cleanupE2ERun 的清理口径一致） */
const RUN_TITLE_PREFIX = `E2E-${E2E_RUN_ID}-`;
const TITLE_WEB_CONTROL = `${RUN_TITLE_PREFIX}banner-web-control`;
const TITLE_API_DRAFT = `${RUN_TITLE_PREFIX}banner-api-draft`;
const TITLE_API_EDITED = `${RUN_TITLE_PREFIX}banner-api-edited`;
const IMAGE_WEB = "https://picsum.photos/1920/600?e2e=banner-web-control";
const IMAGE_API = "https://picsum.photos/750/350?e2e=banner-api";
/** 时间窗安全边距（避免与服务器时钟/判定时刻边界碰撞） */
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** 运营位（管理端只读接口输出） */
interface PlacementItem {
  id: string;
  code: string;
  channel: "web" | "api";
  width: number;
  height: number;
  mediaModes: "image" | "image_video";
}

/** 公开 Banner DTO（src/server/contracts/content-schemas.ts） */
interface BannerPublicItem {
  id: string;
  title: string;
  imageUrl: string;
  mediaUrl: string | null;
  mediaType: string | null;
  linkType: string;
  linkValue: string | null;
  linkTarget: string;
  placement: { code: string; width: number; height: number; mediaModes: string };
}

/** 管理端 Banner DTO */
interface BannerAdminItem extends BannerPublicItem {
  placementId: string;
  channels: string[];
  visibleToRoles: string[] | null;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: "inactive" | "upcoming" | "active" | "expired";
  createdAt: string;
}

/** 分页响应 */
interface PageOf<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** banners 表行（DB 对照用，仅取断言字段） */
interface BannerRow {
  id: string;
  title: string;
  placement_id: string;
  channels: unknown;
  visible_to_roles: unknown;
  is_active: boolean;
  starts_at: Date | null;
  ends_at: Date | null;
  link_type: string;
  link_value: string | null;
}

/** 相对当前时刻的 ISO 时间戳（负数为过去） */
function iso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

/** oRPC 通道调用（cookie 会话；body 存在时按 JSON 发送） */
function apiCall(path: string, method: string, cookie?: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { origin: BASE_URL };
  if (cookie !== undefined) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return e2eFetch(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** 响应体 JSON（非 JSON → null，调用方断言形状） */
async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** 断言 2xx 并解析 JSON（创建 = 201，读取 = 200；失败信息附响应体片段） */
async function expectOkJson(res: Response, label: string): Promise<unknown> {
  const text = await res.text();
  expect([200, 201], `${label}：HTTP ${res.status} ${text.slice(0, 300)}`).toContain(res.status);
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** 管理端分页列表（按标题片段检索，减小共享库噪声面） */
async function adminBannerList(cookie: string, search: string): Promise<PageOf<BannerAdminItem>> {
  const res = await apiCall(
    `/api/rpc/admin/banners?page=1&pageSize=100&search=${encodeURIComponent(search)}`,
    "GET",
    cookie,
  );
  const page = (await expectOkJson(res, "管理端 Banner 列表")) as PageOf<BannerAdminItem>;
  expect(Array.isArray(page.items)).toBe(true);
  return page;
}

/** 管理端按标题精确查找单条（未命中 → undefined） */
async function findAdminBanner(cookie: string, title: string): Promise<BannerAdminItem | undefined> {
  const page = await adminBannerList(cookie, title);
  return page.items.find((item) => item.title === title);
}

/** 公开接口按运营位编码取 Banner（匿名） */
async function publicBannerList(placement: string): Promise<{ status: number; items: BannerPublicItem[] }> {
  const res = await apiCall(`/api/rpc/banners?placement=${encodeURIComponent(placement)}`, "GET");
  const body = await readJson(res);
  return { status: res.status, items: Array.isArray(body) ? (body as BannerPublicItem[]) : [] };
}

/** 创建 Banner（断言 200 并返回 DTO） */
async function createBanner(cookie: string, body: Record<string, unknown>): Promise<BannerAdminItem> {
  const res = await apiCall("/api/rpc/admin/banners", "POST", cookie, body);
  const dto = (await expectOkJson(res, "创建 Banner")) as BannerAdminItem;
  expect(typeof dto.id).toBe("string");
  expect(dto.id.length).toBeGreaterThan(0);
  return dto;
}

/** 读取 banners 行（不存在 → null） */
async function loadBannerRow(id: string): Promise<BannerRow | null> {
  const rows = await withE2ESql(
    (sql) => sql<BannerRow[]>`
      select id, title, placement_id, channels, visible_to_roles, is_active, starts_at, ends_at, link_type, link_value
      from banners where id = ${id} limit 1
    `,
  );
  return rows[0] ?? null;
}

/** 本次用例辖下 banners 行数（按固定标题精确统计，不受同 run 其它用例干扰） */
async function countRunBanners(): Promise<number> {
  const rows = await withE2ESql(
    (sql) => sql<{ count: number }[]>`
      select count(*)::int as count from banners
      where title in (${TITLE_WEB_CONTROL}, ${TITLE_API_DRAFT}, ${TITLE_API_EDITED})
    `,
  );
  return rows[0]?.count ?? 0;
}

/** 时间列近似断言（跨时钟容差 5s） */
function expectCloseTime(actual: Date | null, expectedMs: number, label: string): void {
  if (actual === null) throw new Error(`${label} 为空（期望 ${new Date(expectedMs).toISOString()}）`);
  expect(Math.abs(actual.getTime() - expectedMs)).toBeLessThan(5_000);
}

let adminCookie = "";
let user: { id: string; email: string; cookie: string } | null = null;
let webPlacementId = "";
let apiPlacementId = "";
let control: BannerAdminItem;
let editable: BannerAdminItem;
/** 创建时刻基准（时间窗断言用） */
let createdEndsAtMs = 0;

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);

  adminCookie = await adminSignIn();
  user = await provisionUser("banner-mgmt");

  const placementsRes = await apiCall("/api/rpc/admin/placements", "GET", adminCookie);
  const placementBody = await expectOkJson(placementsRes, "运营位列表");
  if (!Array.isArray(placementBody)) throw new Error("admin/placements 未返回数组");
  const placements = placementBody as PlacementItem[];
  const webPlacement = placements.find((item) => item.code === "web_home_top");
  const apiPlacement = placements.find((item) => item.code === "app_home_banner");
  if (!webPlacement || !apiPlacement) {
    throw new Error(
      `placements seed 缺失：需要 web_home_top（web）与 app_home_banner（api），实际 ${placements
        .map((item) => item.code)
        .join(",")}`,
    );
  }
  expect(webPlacement.channel).toBe("web");
  expect(apiPlacement.channel).toBe("api");
  webPlacementId = webPlacement.id;
  apiPlacementId = apiPlacement.id;

  // 对照条：web 位、全部角色可见、展示窗口覆盖当前时刻 → 首页可见
  control = await createBanner(adminCookie, {
    title: TITLE_WEB_CONTROL,
    placementId: webPlacementId,
    imageUrl: IMAGE_WEB,
    linkType: "url",
    linkValue: "https://example.com/e2e/banner-web",
    linkTarget: "_blank",
    channels: ["web"],
    visibleToRoles: null,
    sortOrder: 1,
    isActive: true,
    startsAt: iso(-HOUR_MS),
    endsAt: iso(DAY_MS),
  });
  createdEndsAtMs = Date.now() + DAY_MS;

  // 被编辑条：api 位 + 仅管理员可见 + 未来时间窗（未开始）→ 公开端不可见
  editable = await createBanner(adminCookie, {
    title: TITLE_API_DRAFT,
    placementId: apiPlacementId,
    imageUrl: IMAGE_API,
    linkType: "none",
    channels: ["api"],
    visibleToRoles: ["admin"],
    sortOrder: 5,
    isActive: true,
    startsAt: iso(HOUR_MS),
    endsAt: null,
  });
});

afterAll(async () => {
  if (!E.ready) return;
  if (user !== null) await deleteE2EUser(user.id).catch(() => {});
  // 默认保留数据（E2E_KEEP_DATA=true）；仅显式清理模式删本 run 前缀（含对照条）
  if (!E2E_KEEP_DATA) {
    await withE2ESql((sql) => sql`delete from banners where title like ${`${RUN_TITLE_PREFIX}%`}`);
  }
});

describeE2E("E2E Banner 管理：创建 2 条（不同运营位/可见性/有效期）", () => {
  it("管理端创建的 2 条字段正确，管理端列表与 DB 均可见", async () => {
    // 对照条：web 位、公开可见、展示中
    expect(control.title).toBe(TITLE_WEB_CONTROL);
    expect(control.placementId).toBe(webPlacementId);
    expect(control.placement.code).toBe("web_home_top");
    expect(control.channels).toEqual(["web"]);
    expect(control.visibleToRoles).toBeNull();
    expect(control.isActive).toBe(true);
    expect(control.status).toBe("active");
    expect(control.linkType).toBe("url");
    expect(control.linkTarget).toBe("_blank");

    // 被编辑条：api 位、仅 admin 可见、未开始
    expect(editable.title).toBe(TITLE_API_DRAFT);
    expect(editable.placementId).toBe(apiPlacementId);
    expect(editable.placement.code).toBe("app_home_banner");
    expect(editable.channels).toEqual(["api"]);
    expect(editable.visibleToRoles).toEqual(["admin"]);
    expect(editable.status).toBe("upcoming");
    expect(editable.startsAt).not.toBeNull();
    expect(editable.endsAt).toBeNull();

    const page = await adminBannerList(adminCookie, RUN_TITLE_PREFIX);
    const titles = page.items.map((item) => item.title);
    expect(titles).toContain(TITLE_WEB_CONTROL);
    expect(titles).toContain(TITLE_API_DRAFT);
    expect(page.total).toBeGreaterThanOrEqual(2);

    const controlRow = await loadBannerRow(control.id);
    if (controlRow === null) throw new Error(`对照 Banner 未落库：${control.id}`);
    expect(controlRow.title).toBe(TITLE_WEB_CONTROL);
    expect(controlRow.placement_id).toBe(webPlacementId);
    expect(controlRow.channels).toEqual(["web"]);
    expect(controlRow.visible_to_roles).toBeNull();
    expect(controlRow.is_active).toBe(true);
    expect(controlRow.link_type).toBe("url");
    expect(controlRow.link_value).toBe("https://example.com/e2e/banner-web");
    expectCloseTime(controlRow.ends_at, createdEndsAtMs, "对照 Banner ends_at");

    const editableRow = await loadBannerRow(editable.id);
    if (editableRow === null) throw new Error(`被编辑 Banner 未落库：${editable.id}`);
    expect(editableRow.channels).toEqual(["api"]);
    expect(editableRow.visible_to_roles).toEqual(["admin"]);
    expect(editableRow.ends_at).toBeNull();
    if (editableRow.starts_at === null) throw new Error("被编辑 Banner starts_at 为空");
    expect(editableRow.starts_at.getTime()).toBeGreaterThan(Date.now());

    expect(await countRunBanners()).toBe(2);
  });
});

describeE2E("E2E Banner 公共消费（匿名）：首页 SSR", () => {
  it("web 位展示中 Banner 出现在首页 HTML（按运营位区域渲染）", async () => {
    const res = await e2eFetch("/zh-CN", { headers: { accept: "text/html" } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(TITLE_WEB_CONTROL);
    // 被编辑条为 api 位（不在 web 位渲染）；且此刻未开始 + 仅 admin 可见
    expect(html).not.toContain(TITLE_API_DRAFT);
  });
});

describeE2E("E2E Banner 公共消费（匿名）：公开 API 按运营位", () => {
  it("api 位：未开始 + 角色受限条目不返回；web 位不可通过公开接口消费（404）", async () => {
    const apiPlacement = await publicBannerList("app_home_banner");
    expect(apiPlacement.status).toBe(200);
    expect(apiPlacement.items.map((item) => item.id)).not.toContain(editable.id);

    // 区域隔离：web 渠道运营位不经对外接口（procedure 层 NOT_FOUND）
    const webPlacement = await publicBannerList("web_home_top");
    expect(webPlacement.status).toBe(404);
  });
});

describeE2E("E2E Banner 编辑 → 消费 → 过期", () => {
  it("PATCH 第 2 条的可见性/有效期/跳转后，公开接口立即按字段返回", async () => {
    const res = await apiCall(`/api/rpc/admin/banners/${editable.id}`, "PATCH", adminCookie, {
      title: TITLE_API_EDITED,
      startsAt: iso(-HOUR_MS),
      endsAt: iso(DAY_MS),
      visibleToRoles: null,
      linkType: "internal",
      linkValue: "/zh-CN/announcements",
      sortOrder: 7,
    });
    const dto = (await expectOkJson(res, "PATCH Banner（可见性/有效期/跳转）")) as BannerAdminItem;
    expect(dto.title).toBe(TITLE_API_EDITED);
    expect(dto.status).toBe("active");
    expect(dto.visibleToRoles).toBeNull();
    expect(dto.linkType).toBe("internal");
    expect(dto.linkValue).toBe("/zh-CN/announcements");
    expect(dto.linkTarget).toBe("_self");
    expect(dto.sortOrder).toBe(7);
    expect(dto.channels).toEqual(["api"]);

    // 管理端列表可检索到变更后的标题
    const listed = await findAdminBanner(adminCookie, TITLE_API_EDITED);
    if (!listed) throw new Error("管理端列表未反映 PATCH 后的标题");
    expect(listed.id).toBe(editable.id);
    expect(listed.status).toBe("active");

    // 公开接口：编辑后立即可见，字段与运营位规格一致
    const pub = await publicBannerList("app_home_banner");
    expect(pub.status).toBe(200);
    const item = pub.items.find((entry) => entry.id === editable.id);
    if (!item) throw new Error("PATCH 生效后公开接口仍未返回该 Banner");
    expect(item.title).toBe(TITLE_API_EDITED);
    expect(item.imageUrl).toBe(IMAGE_API);
    expect(item.mediaUrl).toBeNull();
    expect(item.mediaType).toBeNull();
    expect(item.linkType).toBe("internal");
    expect(item.linkValue).toBe("/zh-CN/announcements");
    expect(item.linkTarget).toBe("_self");
    expect(item.placement).toEqual({
      code: "app_home_banner",
      width: 750,
      height: 350,
      mediaModes: "image_video",
    });

    // DB 对照：可见性与时间窗已落库
    const row = await loadBannerRow(editable.id);
    if (row === null) throw new Error("PATCH 后 DB 行丢失");
    expect(row.title).toBe(TITLE_API_EDITED);
    expect(row.visible_to_roles).toBeNull();
    expect(row.link_type).toBe("internal");
    expect(row.link_value).toBe("/zh-CN/announcements");
    if (row.starts_at === null) throw new Error("PATCH 后 starts_at 为空");
    expect(row.starts_at.getTime()).toBeLessThan(Date.now());
    if (row.ends_at === null) throw new Error("PATCH 后 ends_at 为空");
    expect(row.ends_at.getTime()).toBeGreaterThan(Date.now());
  });

  it("时间窗过期（ends_at ≤ now）后公开接口不再返回，管理端派生状态为 expired", async () => {
    const res = await apiCall(`/api/rpc/admin/banners/${editable.id}`, "PATCH", adminCookie, {
      endsAt: iso(-60_000),
    });
    const dto = (await expectOkJson(res, "PATCH Banner（过期时间窗）")) as BannerAdminItem;
    expect(dto.status).toBe("expired");

    const pub = await publicBannerList("app_home_banner");
    expect(pub.status).toBe(200);
    expect(pub.items.map((item) => item.id)).not.toContain(editable.id);

    const row = await loadBannerRow(editable.id);
    if (row === null || row.ends_at === null) throw new Error("过期 PATCH 后 ends_at 未落库");
    expect(row.ends_at.getTime()).toBeLessThan(Date.now());
  });
});

describeE2E("E2E Banner 删除：仅删被编辑条，对照条保留", () => {
  it("删除刚编辑的 Banner：管理端/公开端/DB 均消失，对照条仍在（DB + 首页）", async () => {
    const res = await apiCall(`/api/rpc/admin/banners/${editable.id}`, "DELETE", adminCookie);
    expect(res.status, "删除 Banner 应返回 204").toBe(204);

    const page = await adminBannerList(adminCookie, TITLE_API_EDITED);
    expect(page.total).toBe(0);

    const pub = await publicBannerList("app_home_banner");
    expect(pub.items.map((item) => item.id)).not.toContain(editable.id);

    if ((await loadBannerRow(editable.id)) !== null) throw new Error("已删除的 Banner 仍存在于 DB");

    // 对照条：字段未被误改，首页仍可见
    const controlRow = await loadBannerRow(control.id);
    if (controlRow === null) throw new Error("对照 Banner 被误删（数据铁律：仅删 1 条）");
    expect(controlRow.title).toBe(TITLE_WEB_CONTROL);
    expect(controlRow.placement_id).toBe(webPlacementId);
    expect(controlRow.is_active).toBe(true);
    expect(controlRow.channels).toEqual(["web"]);

    const homeRes = await e2eFetch("/zh-CN", { headers: { accept: "text/html" } });
    expect(homeRes.status).toBe(200);
    expect(await homeRes.text()).toContain(TITLE_WEB_CONTROL);

    expect(await countRunBanners()).toBe(1);
  });
});

describeE2E("E2E Banner 权限：普通用户不可调用管理端点", () => {
  it("普通用户 / 匿名调用创建、编辑、删除、读取 → 401/403，且无副作用", async () => {
    if (user === null) throw new Error("普通用户未制备");

    const deniedCreate = await apiCall("/api/rpc/admin/banners", "POST", user.cookie, {
      title: `${RUN_TITLE_PREFIX}banner-hijacked`,
      placementId: webPlacementId,
      imageUrl: "https://example.com/e2e/hijacked.png",
      linkType: "none",
      channels: ["web"],
      visibleToRoles: null,
      sortOrder: 0,
      isActive: true,
    });
    expect([401, 403]).toContain(deniedCreate.status);

    const deniedUpdate = await apiCall(`/api/rpc/admin/banners/${control.id}`, "PATCH", user.cookie, {
      title: `${RUN_TITLE_PREFIX}banner-tampered`,
    });
    expect([401, 403]).toContain(deniedUpdate.status);

    const deniedDelete = await apiCall(`/api/rpc/admin/banners/${control.id}`, "DELETE", user.cookie);
    expect([401, 403]).toContain(deniedDelete.status);

    const deniedList = await apiCall("/api/rpc/admin/banners?page=1&pageSize=10", "GET", user.cookie);
    expect([401, 403]).toContain(deniedList.status);

    const anonymousCreate = await apiCall("/api/rpc/admin/banners", "POST", undefined, {
      title: `${RUN_TITLE_PREFIX}banner-anonymous`,
      placementId: webPlacementId,
      imageUrl: "https://example.com/e2e/anonymous.png",
      linkType: "none",
      channels: ["web"],
      visibleToRoles: null,
      sortOrder: 0,
      isActive: true,
    });
    expect([401, 403]).toContain(anonymousCreate.status);

    // 无副作用：对照条未被改写/删除，且没有越权新增行
    const controlRow = await loadBannerRow(control.id);
    if (controlRow === null) throw new Error("越权 DELETE 生效（对照 Banner 被删除）");
    expect(controlRow.title).toBe(TITLE_WEB_CONTROL);
    expect(await countRunBanners()).toBe(1);
  });
});
