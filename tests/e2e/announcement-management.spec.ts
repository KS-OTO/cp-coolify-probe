/**
 * E2E：公示公告管理（管理员 CRUD）与公共消费（公开接口 / 公告列表页 / 详情页）+ DB 对照。
 *
 * 覆盖矩阵（管理视角 × 用户视角）：
 * - 管理/创建：创建 2 条（rich 公开条 + alert 草稿条：不同渠道 / 可见性 / 有效期）
 * - 管理/读取：管理端分页列表含消费范围与派生状态、**不含正文**；管理端详情（编辑回填）
 *   对未展示中（未开始）公告亦可达（#122）
 * - 管理/编辑：PATCH 只更新第 2 条（标题 / 渠道 / 可见性 / 有效期 / 变体 / 置顶），断言变更
 * - 管理/删除：删除刚编辑的第 2 条，第 1 条保留为对照（公开列表 / 详情 / DB 仍可达）
 * - 用户/消费（匿名）：公告列表与详情可达；rich 正文入库 + 读时双层净化（script /
 *   onerror / javascript: 均不出现）；不可见（渠道 / 角色 / 未开始）与过期公告
 *   列表不返回、详情 404
 * - 权限：普通用户调用公告管理端点 → 401/403（模糊）且无副作用
 * - DB：announcements 行数与字段（content_type / content 净化结果 / alert_variant /
 *   is_pinned / channels / visible_to_roles / 时间窗）
 *
 * 数据铁律（A-53/E2E 约定）：每种实体创建 **2 条**，仅删除被编辑的 1 条，另 1 条
 * 保留为对照并断言仍可见；标题一律 `E2E-<runId>-` 前缀；数据默认保留（E2E_KEEP_DATA）。
 *
 * 前置：E2E_BASE_URL 指向已启动服务（迁移已应用）；种子管理员；E2E_DATABASE_URL 白名单库。
 *
 * @remarks 管理写入走 oRPC OpenAPI 通道：PATCH 入参形状为 contract 的扁平对象
 * `{ id, ...fields }`（id 为路径参数，见 src/server/contracts/content.ts:214-232）；
 * 公开端点按 api 渠道 + 匿名角色消费。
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
const TITLE_RICH_CONTROL = `${RUN_TITLE_PREFIX}announcement-rich-control`;
const TITLE_ALERT_DRAFT = `${RUN_TITLE_PREFIX}announcement-alert-draft`;
const TITLE_ALERT_EDITED = `${RUN_TITLE_PREFIX}announcement-alert-edited`;
const CONTENT_ALERT_DRAFT = "E2E 公告草稿正文";
const CONTENT_ALERT_EDITED = "E2E 编辑后的公告正文";
/** 富文本正文（含存储型 XSS 载荷：入库与读时均须净化） */
const CONTENT_RICH = [
  `<p>E2E 正文 ${E2E_RUN_ID}</p>`,
  `<script>alert("xss")</script>`,
  `<img src="http://evil.example/x.png" onerror="alert(1)">`,
  `<a href="javascript:alert(1)">bad</a>`,
].join("");
/** 时间窗安全边距 */
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** 公开公告列表项（不含正文） */
interface AnnouncementPublicItem {
  id: string;
  title: string;
  contentType: "alert" | "rich";
  alertVariant: "info" | "warning" | "error" | "success" | null;
  isPinned: boolean;
  createdAt: string;
  /** 列表项契约不含正文（输出裁剪）；存在即契约漂移 */
  content?: string;
}

/** 公开公告详情 */
interface AnnouncementDetail extends AnnouncementPublicItem {
  content: string;
}

/** 管理端公告列表项（含消费范围与派生状态，仍不含正文） */
interface AnnouncementAdminItem extends AnnouncementPublicItem {
  channels: string[];
  visibleToRoles: string[] | null;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: "inactive" | "upcoming" | "active" | "expired";
}

/** 分页响应 */
interface PageOf<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** announcements 表行（DB 对照用） */
interface AnnouncementRow {
  id: string;
  title: string;
  content_type: string;
  content: string;
  alert_variant: string | null;
  is_pinned: boolean;
  channels: unknown;
  visible_to_roles: unknown;
  is_active: boolean;
  starts_at: Date | null;
  ends_at: Date | null;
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
async function adminAnnouncementList(cookie: string, search: string): Promise<PageOf<AnnouncementAdminItem>> {
  const res = await apiCall(
    `/api/rpc/admin/announcements?page=1&pageSize=100&search=${encodeURIComponent(search)}`,
    "GET",
    cookie,
  );
  const page = (await expectOkJson(res, "管理端公告列表")) as PageOf<AnnouncementAdminItem>;
  expect(Array.isArray(page.items)).toBe(true);
  return page;
}

/** 公开公告分页列表（匿名，api 渠道） */
async function publicAnnouncementList(): Promise<{ status: number; page: PageOf<AnnouncementPublicItem> }> {
  const res = await apiCall("/api/rpc/announcements?page=1&pageSize=100", "GET");
  const body = await readJson(res);
  const page = body as PageOf<AnnouncementPublicItem>;
  return { status: res.status, page: { items: page?.items ?? [], total: page?.total ?? 0, page: 1, pageSize: 100 } };
}

/** 创建公告（断言 200 并返回 DTO） */
async function createAnnouncement(cookie: string, body: Record<string, unknown>): Promise<AnnouncementAdminItem> {
  const res = await apiCall("/api/rpc/admin/announcements", "POST", cookie, body);
  const dto = (await expectOkJson(res, "创建公告")) as AnnouncementAdminItem;
  expect(typeof dto.id).toBe("string");
  expect(dto.id.length).toBeGreaterThan(0);
  return dto;
}

/** 读取 announcements 行（不存在 → null） */
async function loadAnnouncementRow(id: string): Promise<AnnouncementRow | null> {
  const rows = await withE2ESql(
    (sql) => sql<AnnouncementRow[]>`
      select id, title, content_type, content, alert_variant, is_pinned, channels, visible_to_roles,
             is_active, starts_at, ends_at
      from announcements where id = ${id} limit 1
    `,
  );
  return rows[0] ?? null;
}

/** 本次用例辖下 announcements 行数（按固定标题精确统计，不受同 run 其它用例干扰） */
async function countRunAnnouncements(): Promise<number> {
  const rows = await withE2ESql(
    (sql) => sql<{ count: number }[]>`
      select count(*)::int as count from announcements
      where title in (${TITLE_RICH_CONTROL}, ${TITLE_ALERT_DRAFT}, ${TITLE_ALERT_EDITED})
    `,
  );
  return rows[0]?.count ?? 0;
}

/** 富文本净化断言（三层载荷均不得存活） */
function expectSanitizedRich(content: string, label: string): void {
  expect(content, `${label}：正文缺失`).toContain(`E2E 正文 ${E2E_RUN_ID}`);
  expect(content, `${label}：script 未净化`).not.toContain("<script");
  expect(content, `${label}：onerror 未净化`).not.toContain("onerror");
  expect(content, `${label}：javascript: 未净化`).not.toContain("javascript:");
}

let adminCookie = "";
let user: { id: string; email: string; cookie: string } | null = null;
let control: AnnouncementAdminItem;
let editable: AnnouncementAdminItem;

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);

  adminCookie = await adminSignIn();
  user = await provisionUser("announcement-mgmt");

  // 对照条：rich 正文（含 XSS 载荷）、双渠道、全部角色可见、置顶、展示中
  control = await createAnnouncement(adminCookie, {
    title: TITLE_RICH_CONTROL,
    contentType: "rich",
    content: CONTENT_RICH,
    isPinned: true,
    channels: ["web", "api"],
    visibleToRoles: null,
    isActive: true,
  });

  // 被编辑条：alert、仅 web 渠道 + 仅 admin 可见 + 未来时间窗（未开始）→ 公开端不可见
  editable = await createAnnouncement(adminCookie, {
    title: TITLE_ALERT_DRAFT,
    contentType: "alert",
    content: CONTENT_ALERT_DRAFT,
    alertVariant: "info",
    isPinned: false,
    channels: ["web"],
    visibleToRoles: ["admin"],
    isActive: true,
    startsAt: iso(HOUR_MS),
  });
});

afterAll(async () => {
  if (!E.ready) return;
  if (user !== null) await deleteE2EUser(user.id).catch(() => {});
  // 默认保留数据（E2E_KEEP_DATA=true）；仅显式清理模式删本 run 前缀（含对照条）
  if (!E2E_KEEP_DATA) {
    await withE2ESql((sql) => sql`delete from announcements where title like ${`${RUN_TITLE_PREFIX}%`}`);
  }
});

describeE2E("E2E 公告管理：创建 2 条（不同渠道/可见性/有效期）", () => {
  it("管理端创建的 2 条字段正确，列表可见且**不含正文**，DB 对照命中", async () => {
    expect(control.title).toBe(TITLE_RICH_CONTROL);
    expect(control.contentType).toBe("rich");
    expect(control.channels).toEqual(["web", "api"]);
    expect(control.visibleToRoles).toBeNull();
    expect(control.isPinned).toBe(true);
    expect(control.status).toBe("active");

    expect(editable.title).toBe(TITLE_ALERT_DRAFT);
    expect(editable.contentType).toBe("alert");
    expect(editable.alertVariant).toBe("info");
    expect(editable.channels).toEqual(["web"]);
    expect(editable.visibleToRoles).toEqual(["admin"]);
    expect(editable.status).toBe("upcoming");

    const page = await adminAnnouncementList(adminCookie, RUN_TITLE_PREFIX);
    const titles = page.items.map((item) => item.title);
    expect(titles).toContain(TITLE_RICH_CONTROL);
    expect(titles).toContain(TITLE_ALERT_DRAFT);
    expect(page.total).toBeGreaterThanOrEqual(2);
    // 契约：管理端列表项不含正文（正文走详情端点）
    for (const item of page.items) expect(item.content).toBeUndefined();

    const controlRow = await loadAnnouncementRow(control.id);
    if (controlRow === null) throw new Error(`对照公告未落库：${control.id}`);
    expect(controlRow.content_type).toBe("rich");
    expect(controlRow.is_pinned).toBe(true);
    expect(controlRow.channels).toEqual(["web", "api"]);
    expect(controlRow.visible_to_roles).toBeNull();
    expect(controlRow.is_active).toBe(true);
    // 入库前净化：DB 正文不得含 XSS 载荷
    expectSanitizedRich(controlRow.content, "DB 对照公告正文");

    const editableRow = await loadAnnouncementRow(editable.id);
    if (editableRow === null) throw new Error(`被编辑公告未落库：${editable.id}`);
    expect(editableRow.channels).toEqual(["web"]);
    expect(editableRow.visible_to_roles).toEqual(["admin"]);
    expect(editableRow.alert_variant).toBe("info");
    if (editableRow.starts_at === null) throw new Error("被编辑公告 starts_at 为空");
    expect(editableRow.starts_at.getTime()).toBeGreaterThan(Date.now());

    expect(await countRunAnnouncements()).toBe(2);
  });
});

describeE2E("E2E 公告公共消费（匿名）：公开接口与页面", () => {
  it("公开列表返回对照条，未开始 + 渠道/角色受限条目不可见；详情 404 语义正确", async () => {
    const { status, page } = await publicAnnouncementList();
    expect(status).toBe(200);
    const ids = page.items.map((item) => item.id);
    expect(ids).toContain(control.id);
    expect(ids).not.toContain(editable.id);
    expect(page.items.some((item) => item.title === TITLE_ALERT_DRAFT)).toBe(false);
    for (const item of page.items) expect(item.content).toBeUndefined();

    // 未展示中（未开始 + 仅 web 渠道 + 仅 admin 角色）→ 详情 404（不泄露草稿）
    const hidden = await apiCall(`/api/rpc/announcements/${editable.id}`, "GET");
    expect(hidden.status).toBe(404);
  });

  it("rich 详情可达且正文双层净化；管理端详情（编辑回填）对未展示中公告仍可达", async () => {
    const res = await apiCall(`/api/rpc/announcements/${control.id}`, "GET");
    const detail = (await expectOkJson(res, "公开公告详情（rich）")) as AnnouncementDetail;
    expect(detail.id).toBe(control.id);
    expect(detail.title).toBe(TITLE_RICH_CONTROL);
    expect(detail.contentType).toBe("rich");
    expectSanitizedRich(detail.content, "公开详情正文");

    // #122：管理端详情含正文，覆盖公开端点不可达的未展示中记录
    const adminRes = await apiCall(`/api/rpc/admin/announcements/${editable.id}`, "GET", adminCookie);
    const draftDetail = (await expectOkJson(adminRes, "管理端公告详情（未展示中）")) as AnnouncementDetail & {
      status: string;
    };
    expect(draftDetail.id).toBe(editable.id);
    expect(draftDetail.status).toBe("upcoming");
    expect(draftDetail.content).toBe(CONTENT_ALERT_DRAFT);
  });

  it("公开公告列表页与详情页 SSR 可达（web 渠道消费）", async () => {
    const listRes = await e2eFetch("/zh-CN/announcements", { headers: { accept: "text/html" } });
    expect(listRes.status).toBe(200);
    expect(await listRes.text()).toContain(TITLE_RICH_CONTROL);

    const detailRes = await e2eFetch(`/zh-CN/announcements/${control.id}`, {
      headers: { accept: "text/html" },
    });
    expect(detailRes.status).toBe(200);
    expect(await detailRes.text()).toContain(TITLE_RICH_CONTROL);
  });
});

describeE2E("E2E 公告编辑 → 消费 → 过期", () => {
  it("PATCH 第 2 条的渠道/可见性/有效期/变体后，公开列表与详情立即生效", async () => {
    const res = await apiCall(`/api/rpc/admin/announcements/${editable.id}`, "PATCH", adminCookie, {
      title: TITLE_ALERT_EDITED,
      content: CONTENT_ALERT_EDITED,
      alertVariant: "warning",
      isPinned: true,
      channels: ["web", "api"],
      visibleToRoles: null,
      startsAt: iso(-HOUR_MS),
      endsAt: iso(DAY_MS),
    });
    const dto = (await expectOkJson(res, "PATCH 公告（渠道/可见性/有效期/变体）")) as AnnouncementAdminItem;
    expect(dto.title).toBe(TITLE_ALERT_EDITED);
    expect(dto.channels).toEqual(["web", "api"]);
    expect(dto.visibleToRoles).toBeNull();
    expect(dto.alertVariant).toBe("warning");
    expect(dto.isPinned).toBe(true);
    expect(dto.status).toBe("active");

    // 管理端列表可检索到变更后的标题
    const page = await adminAnnouncementList(adminCookie, TITLE_ALERT_EDITED);
    expect(page.items.map((item) => item.id)).toContain(editable.id);

    // 公开列表：编辑后立即可见（以编辑后的标题）
    const pub = await publicAnnouncementList();
    expect(pub.status).toBe(200);
    expect(pub.page.items.map((item) => item.title)).toContain(TITLE_ALERT_EDITED);

    // 公开详情：正文同步（alert 纯文本）
    const detailRes = await apiCall(`/api/rpc/announcements/${editable.id}`, "GET");
    const detail = (await expectOkJson(detailRes, "公开公告详情（编辑后）")) as AnnouncementDetail;
    expect(detail.title).toBe(TITLE_ALERT_EDITED);
    expect(detail.content).toBe(CONTENT_ALERT_EDITED);
    expect(detail.alertVariant).toBe("warning");

    // 详情页 SSR（alert 形态为服务端渲染）
    const htmlRes = await e2eFetch(`/zh-CN/announcements/${editable.id}`, {
      headers: { accept: "text/html" },
    });
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain(TITLE_ALERT_EDITED);
    expect(html).toContain(CONTENT_ALERT_EDITED);

    // DB 对照
    const row = await loadAnnouncementRow(editable.id);
    if (row === null) throw new Error("PATCH 后 DB 行丢失");
    expect(row.title).toBe(TITLE_ALERT_EDITED);
    expect(row.content).toBe(CONTENT_ALERT_EDITED);
    expect(row.alert_variant).toBe("warning");
    expect(row.channels).toEqual(["web", "api"]);
    expect(row.visible_to_roles).toBeNull();
    expect(row.is_pinned).toBe(true);
    if (row.ends_at === null) throw new Error("PATCH 后 ends_at 为空");
    expect(row.ends_at.getTime()).toBeGreaterThan(Date.now());
    if (row.starts_at === null) throw new Error("PATCH 后 starts_at 为空");
    expect(row.starts_at.getTime()).toBeLessThan(Date.now());
  });

  it("时间窗过期（ends_at ≤ now）后列表不返回、详情 404，管理端状态为 expired", async () => {
    const res = await apiCall(`/api/rpc/admin/announcements/${editable.id}`, "PATCH", adminCookie, {
      endsAt: iso(-60_000),
    });
    const dto = (await expectOkJson(res, "PATCH 公告（过期时间窗）")) as AnnouncementAdminItem;
    expect(dto.status).toBe("expired");

    const pub = await publicAnnouncementList();
    expect(pub.page.items.map((item) => item.id)).not.toContain(editable.id);

    const detailRes = await apiCall(`/api/rpc/announcements/${editable.id}`, "GET");
    expect(detailRes.status).toBe(404);

    const row = await loadAnnouncementRow(editable.id);
    if (row === null || row.ends_at === null) throw new Error("过期 PATCH 后 ends_at 未落库");
    expect(row.ends_at.getTime()).toBeLessThan(Date.now());
  });
});

describeE2E("E2E 公告删除：仅删被编辑条，对照条保留", () => {
  it("删除刚编辑的公告：管理端/公开列表/详情/DB 均消失，对照条仍可达", async () => {
    const res = await apiCall(`/api/rpc/admin/announcements/${editable.id}`, "DELETE", adminCookie);
    expect(res.status, "删除公告应返回 204").toBe(204);

    const page = await adminAnnouncementList(adminCookie, TITLE_ALERT_EDITED);
    expect(page.total).toBe(0);

    const pub = await publicAnnouncementList();
    expect(pub.page.items.map((item) => item.id)).not.toContain(editable.id);

    const goneDetail = await apiCall(`/api/rpc/announcements/${editable.id}`, "GET");
    expect(goneDetail.status).toBe(404);

    if ((await loadAnnouncementRow(editable.id)) !== null) {
      throw new Error("已删除的公告仍存在于 DB");
    }

    // 对照条：DB 未受影响，公开列表与详情仍可达
    const controlRow = await loadAnnouncementRow(control.id);
    if (controlRow === null) throw new Error("对照公告被误删（数据铁律：仅删 1 条）");
    expect(controlRow.title).toBe(TITLE_RICH_CONTROL);
    expect(controlRow.is_active).toBe(true);
    expect(controlRow.channels).toEqual(["web", "api"]);
    expectSanitizedRich(controlRow.content, "对照公告 DB 正文");

    const controlPub = await publicAnnouncementList();
    expect(controlPub.page.items.map((item) => item.id)).toContain(control.id);

    const controlDetail = await apiCall(`/api/rpc/announcements/${control.id}`, "GET");
    const controlDetailBody = (await expectOkJson(controlDetail, "对照公告公开详情")) as AnnouncementDetail;
    expect(controlDetailBody.title).toBe(TITLE_RICH_CONTROL);
    expectSanitizedRich(controlDetailBody.content, "对照公告公开详情");

    expect(await countRunAnnouncements()).toBe(1);
  });
});

describeE2E("E2E 公告权限：普通用户不可调用管理端点", () => {
  it("普通用户 / 匿名调用创建、编辑、删除、读取 → 401/403，且无副作用", async () => {
    if (user === null) throw new Error("普通用户未制备");

    const deniedCreate = await apiCall("/api/rpc/admin/announcements", "POST", user.cookie, {
      title: `${RUN_TITLE_PREFIX}announcement-hijacked`,
      contentType: "alert",
      content: "E2E 越权正文",
      alertVariant: "info",
      isPinned: false,
      channels: ["web", "api"],
      visibleToRoles: null,
      isActive: true,
    });
    expect([401, 403]).toContain(deniedCreate.status);

    const deniedUpdate = await apiCall(`/api/rpc/admin/announcements/${control.id}`, "PATCH", user.cookie, {
      title: `${RUN_TITLE_PREFIX}announcement-tampered`,
    });
    expect([401, 403]).toContain(deniedUpdate.status);

    const deniedDelete = await apiCall(`/api/rpc/admin/announcements/${control.id}`, "DELETE", user.cookie);
    expect([401, 403]).toContain(deniedDelete.status);

    const deniedList = await apiCall("/api/rpc/admin/announcements?page=1&pageSize=10", "GET", user.cookie);
    expect([401, 403]).toContain(deniedList.status);

    const anonymousCreate = await apiCall("/api/rpc/admin/announcements", "POST", undefined, {
      title: `${RUN_TITLE_PREFIX}announcement-anonymous`,
      contentType: "alert",
      content: "E2E 匿名正文",
      alertVariant: "info",
      isPinned: false,
      channels: ["web", "api"],
      visibleToRoles: null,
      isActive: true,
    });
    expect([401, 403]).toContain(anonymousCreate.status);

    // 无副作用：对照条未被改写/删除，且没有越权新增行
    const controlRow = await loadAnnouncementRow(control.id);
    if (controlRow === null) throw new Error("越权 DELETE 生效（对照公告被删除）");
    expect(controlRow.title).toBe(TITLE_RICH_CONTROL);
    expect(await countRunAnnouncements()).toBe(1);
  });
});
