---
name: business-layering
description: 业务代码分层与导出面编写规则 — 内部强业务代码放哪、模板层代码放哪、两者如何安全集成（页面注入/路由/权限/API/数据）、如何避免写错位置
when_to_use: 编写任何新功能/新页面/新组件/新 API 之前；判断代码该放模板层还是内部层时；需要扩展既有模板页面（如加 tab）时；PR 提交前自检时
---

# 业务代码分层与导出面编写规则

> 本项目同时是**内部业务系统**和**对外开源模板**。同一仓库里有两类代码：
>
> - **模板层**：通用能力，任何模板用户都有价值 → 会同步到开源仓库 `open-template-base`
> - **内部层**：内部强业务（自托管 Casdoor 桥、付费分档、运营数值等）→ **绝不外流**
>
> 你写的每一行代码默认会进入开源仓库。本规则告诉你：**放哪、怎么接线、怎么不踩线**。
> 完整架构依据见 `docs/后端全栈规划/内部开源双仓库治理方案.md` §4.4-§4.6（v1.1）。

---

## 1. 三层目录契约（目录即标记）

| 层                       | 位置                                                       | 谁住在里面                                   | 去向                           |
| ------------------------ | ---------------------------------------------------------- | -------------------------------------------- | ------------------------------ |
| **模板层（默认）**       | 其余一切位置                                               | 通用能力：无标记 = 模板层                    | 导出                           |
| **内部层**               | `src/extensions/internal/**`<br>`src/app/**/(internal)/**` | 内部强业务实现、内部配置、运营数值、内部页面 | **黑名单，不导出**             |
| **边界层（唯一接线点）** | `src/extensions/*.ts`（internal 子目录之外）               | 扩展契约类型 + 内外接线文件                  | 契约导出；接线文件被"占位替换" |

三条铁律：

1. **默认即模板层**。不要指望"声明这是内部代码"——没有放进内部目录就是可导出的。
2. **接线唯一出口**。全仓库只有 `src/extensions/` 允许 import `extensions/internal/**`。其它任何位置的 import 都是 lint error。
3. **内部路由进 route group**。`src/app/[locale]/admin/users/[id]/(internal)/stats-logs/page.tsx` 的 URL 是正常的 `/admin/users/[id]/stats-logs`（route group 不进 URL），但整组导出时被移除且路由树不受损。

---

## 2. 30 秒判定：这段代码放哪？

逐问，任一答"是" → **内部层**：

1. 是否依赖**自托管基础设施事实**？（自建 Casdoor 实例、内部域名、内部 IdP 配置、1Panel/服务器）
2. 是否是**运营决策参数**？（配额数值、付费分档、白名单、价格口径）
3. 删掉它之后，模板还能构建、测试全绿吗？（不能 → 内部层）
4. 是否涉及**商业敏感**？（计费策略、客户数据结构、运营口径）

全"否" → 模板层。参数类需求（如"free=5 台/paid=10 台"）的拆法：**引擎进模板层、数值从内部层注入**。

拿不准时：先放内部层，评审时再晋升到模板层（反向迁移要过脱敏审查）。

---

## 3. 硬规则（lint 强制，违反即 CI 失败）

```text
✗ 任何文件 import "@/extensions/internal/..."        # 仅 src/extensions/ 内豁免
✗ 模板层文件 import "(internal)/..." 路由下的模块
✗ 在 src/extensions/ 之外创建"接线"文件
✗ 硬编码内部域名/IP/账号/内部 URL 到任何将被导出的文件
✗ 在模板层组件里直接写内部业务分支（if (isPaidTier) …）
```

**关键认知：目录错位 ≠ 泄漏。** 安全边界是 import 不可达：

- 写进模板层目录的代码若 import 了内部模块 → lint 挡下；
- 若没 import → 它内容上就是模板代码，由 PR 导出预演 + 泄漏演练审计内容。
- 所以写错位置的代价是一次 review 意见，不是安全事故——**但别依赖它**。

---

## 4. 五种集成场景的标准做法

> 核心机制：**契约在模板层、注册在边界层、实现在任意层；导出管道用"占位替换"保证导出面编译完整、行为完整**（内部扩展自然消失，无死代码）。

### 4.1 页面内扩展（往模板页面加 tab / 区块）

模板页面不认识你的业务组件，只认识注册表。

**① 契约**（`src/extensions/contracts.ts`，模板层）：

```ts
export interface UserDetailTab {
  /** TabsTrigger value（唯一） */
  value: string;
  /** tab 名称的 intlayer 字典 key */
  labelKey: string;
  /** 面板组件：接收用户 id，自行取数 */
  component: ComponentType<{ userId: string }>;
}
```

**② 占位接线**（`src/extensions/admin-user-tabs.ts`，边界层；**开源版本就是这个内容**）：

```ts
import type { UserDetailTab } from "./contracts";
/** 内部扩展注册点：开源版本为空注册 */
export const userDetailExtraTabs: UserDetailTab[] = [];
```

**③ 真实接线**（`src/extensions/internal/admin-user-tabs.tsx`，内部层）：

```tsx
import type { UserDetailTab } from "../contracts";
import { UserStatsLogsPanel } from "./user-stats-logs-panel"; // 内部组件 + 内部 .content.ts 字典

export const userDetailExtraTabs: UserDetailTab[] = [
  { value: "stats-logs", labelKey: "admin.userDetail.statsLogsTab", component: UserStatsLogsPanel },
];
```

**④ 消费**（模板层页面，如 `admin/users/[id]/page.tsx`）：内置 tabs 之后追加注册表渲染：

```tsx
import { userDetailExtraTabs } from "@/extensions/admin-user-tabs";

{
  userDetailExtraTabs.map((t) => (
    <TabsTrigger key={t.value} value={t.value}>
      {fmt(t.labelKey)}
    </TabsTrigger>
  ));
}
{
  userDetailExtraTabs.map((t) => (
    <TabsContent key={t.value} value={t.value}>
      <t.component userId={userId} />
    </TabsContent>
  ));
}
```

**⑤ 占位替换**（导出管道自动完成，你不需要做）：真实接线文件被排除，`extensions/internal/placeholders/` 下的占位文件移动到同名路径。同一 commit 在内外两仓库行为各自完整。

### 4.2 独立内部页面

- 页面文件放 `src/app/[locale]/.../(internal)/<segment>/page.tsx`。
- 页面的 `.content.ts` 字典、`page.test.tsx`、子组件全部放同组内（一起被排除，intlayer 无悬空 key）。
- 模板层页面**不要**出现指向内部路由的 `<Link>`——跳转入口也经接线注入（见 4.3）。

### 4.3 导航菜单注入

侧边栏数据源 `src/config/admin-routes.tsx`（`RouteConfig`）是模板层，**不要直接改它加内部菜单**。

- 契约：`NavExtension { parentPath: string; items: RouteConfig[] }`（`contracts.ts`）。
- 内部菜单在 `extensions/internal/nav.ts` 注册，侧边栏渲染处 `mergeNav(adminRouteConfig, navExtensions)`。
- `requiresAdmin` / 服务端权限过滤对 merge 后的树同样生效，不要绕过。

### 4.4 权限

- 内部权限点使用**保留命名空间**：`internal:<域>:<动作>`，如 `internal:stats-logs:read`。
- 模板层 `can()`（RBAC 单一事实源 `src/lib/auth/role-guard.ts`）对 `internal:*` **fail-closed**：未注册即拒绝。导出面注册表为空 → 内部权限天然全拒绝（与路由排除双保险）。
- 内部 policy 在 `extensions/internal/policies.ts` 注册（`registerPolicy(...)`）。**不要**把内部角色/权限写进 `src/config/roles.ts` 或 role-guard。

### 4.5 服务端 API（oRPC）

- 内部 procedure 挂 `src/extensions/internal/router.ts`，模板层根 router（`src/server/router.ts`）经接线 merge；导出面占位 = 空路由表。
- 内部 procedure 的 zod schema 放 internal 目录内；**不要**把内部契约写进 `src/server/contracts/`（那是导出面）。
- 内部 API 必须挂 `internal:*` 权限点（见 4.4）。

### 4.6 数据层（drizzle）

- 内部表 schema 放 `src/db/schema/internal/`；聚合入口 `src/db/schema/index.ts` 对 internal 的 re-export 行走占位替换。
- 迁移 SQL 走共享线性链（`drizzle/0001..00NN`），内部表的 DDL 会随导出面流出——**字段/枚举命名不要含商业敏感词**（计费、运营口径）；敏感时先升级架构评审（v2 双迁移链）。

---

## 5. 完整示例：新增"用户统计日志" tab 的标准步骤

1. 判定（§2）：面板组件依赖内部统计 API 与运营口径 → **内部层**。
2. 契约确认：`UserDetailTab` 已存在于 `extensions/contracts.ts` → 复用；没有 → 先在模板层 PR 中补契约。
3. 写面板组件：`src/extensions/internal/user-stats-logs-panel.tsx` + `user-stats-logs-panel.content.ts`（intlayer key 用 `admin.userDetail.statsLogsTab` 等）+ 同目录 `.test.tsx`。
4. 写内部 API：`extensions/internal/router.ts` 挂 `internal:stats-logs:read` 保护的 procedure；schema 入 `src/db/schema/internal/`（如需新表）。
5. 接线：`extensions/internal/admin-user-tabs.tsx` 注册 `{ value: "stats-logs", ... }`。
6. 自检（§6）→ 走 13 工序提交。

## 6. PR 前自检清单

- [ ] 新文件都在正确的层？（§2 四问过一遍）
- [ ] 没有任何模板层文件 import `extensions/internal/**` 或 `(internal)/**`？
- [ ] 内部接线只发生在 `src/extensions/`？
- [ ] 没有硬编码内部域名/IP/账号/站点名？（PR 的"导出预演"增量清单里不该出现可疑文件）
- [ ] 内部权限点都是 `internal:*` 且走注册表？
- [ ] 内部 intlayer key 只被内部文件引用？（`bun run check:dict-keys` / `i18n:validate` 过）
- [ ] 导出面仍可构建？（触及模板层时 CI 会跑导出树编译冒烟）

## 7. 反例（全部禁止）

```tsx
// ✗ 反例 1：直接在模板层页面里写内部业务 tab
// src/app/[locale]/admin/users/[id]/page.tsx
<TabsTrigger value="stats-logs">{fmt("admin.userDetail.statsLogsTab")}</TabsTrigger>
<TabsContent value="stats-logs"><UserStatsLogsPanel userId={userId} /></TabsContent>  // import 内部组件

// ✗ 反例 2：把内部数值硬编码进模板层引擎
// src/lib/session-quota/engine.ts
const DEFAULT_QUOTA = { "role-app-normal-user": 5, "role-app-paid-user": 10 };  // 内部角色名进导出面

// ✗ 反例 3：在模板层权限文件里加内部角色/权限
// src/lib/auth/role-guard.ts
export const INTERNAL_PERMISSIONS = ["internal:stats-logs:read"];  // 注册表属于接线层

// ✗ 反例 4：绕过 extensions/ 直接从 actions 里 import 内部服务
// src/data/users.ts
import { casdoorBridge } from "@/extensions/internal/casdoor-bridge";

// ✗ 反例 5：内部字典 key 留在模板层 content 文件里
// src/app/[locale]/admin/users/[id]/page.content.ts（模板层）
statsLogsTab: "统计日志",  // 导出面出现无消费方的内部 key
```

正确写法对照 §4.1-§4.6。

## 8. 与项目既有约束的关系

- 本规则**不替代** AGENTS.md 的强制约束（TDD、13 工序、zod 验证、intlayer 构建、oRPC、单文件 ≤500 行）——分层是它们的正交维度。
- 例外与权衡（如迁移链 DDL 导出）以《内部开源双仓库治理方案》§4.5.4/§4.6 为准，不要自行发明逃生通道；确需绕过 → 找导出管道维护者评审。
- 治理决策（黑名单变更、占位替换机制变更）由 `scripts/export/` 维护者管理；你只负责把代码放对层。
