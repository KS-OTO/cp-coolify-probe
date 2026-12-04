/**
 * oRPC contract 一致性 + 文档质量门禁（W2 升级，原仅域存在性检查）。
 *
 * 用户故事：作为 CP 面板开发者，我新增端点时如果漏写文档要素，CI 直接失败，
 * 以便文档质量靠机器而非自觉维持（US-API-07）。
 *
 * 断言清单：
 * 1. 生成成功 + 域端点齐全（原有职责，F-05 前身）
 * 2. securitySchemes 存在且含双通道（F-02）
 * 3. 每个操作必须携带 security 声明（缺失 = 未声明认证，直接失败）
 * 4. 公开端点白名单断言：spec 中 security: [] 的路径集合 ≡ PUBLIC_OPERATION_PATHS
 *    （把"哪些端点公开"从代码注释升格为 CI 契约，与 procedure 中间件链防漂移）
 * 5. 每个操作必须携带非空 summary 与 description（≥ 20 字符，F-01）
 *
 * @remarks
 * 重新读取 openapi.json 并验证——生成由 openapi:generate 负责（CI 步骤 8 先行）。
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { AUTHENTICATED_PERMISSION, isContractPermission } from "@/lib/auth/permission-catalog";
import { contractInput } from "@/lib/contract/input";
import { jsonObject } from "@/lib/json";
import { getAppOpenApiSpec, getOpenApiSpec } from "@/lib/openapi/spec";
import { displayText } from "@/lib/text";
import {
  PUBLIC_OPERATION_PATHS,
  SECURITY_API_KEY,
  SECURITY_COOKIE,
} from "@/server/contracts/security";

/** 契约要求暴露的顶级域（与 router.ts 聚合一致）→ 该域的 REST 路径前缀 */
const EXPECTED_DOMAIN_PREFIXES: Record<string, readonly string[]> = {
  users: ["/users"],
  roles: ["/roles"],
  organizations: ["/organizations"],
  oauth: ["/oauth"],
  audit: ["/audit"],
  "api-keys": ["/api-keys"],
  profile: ["/profile"],
  notifications: ["/notifications"],
  system: ["/system"],
  // content 域为语义化路径（banner/announcement/placement），REST 路径无字面 content 前缀
  content: ["/banners", "/announcements", "/admin/placements"],
  // 内部层扩展域（issue #110 Part 2）：契约化后随主 spec 出文档（标签 rule-data）
  "rule-data": ["/rule-data"],
};

/** HTTP operation 方法键（OpenAPI paths 下的操作键，排除非操作字段） */
const HTTP_METHODS: Readonly<Record<string, true>> = {
  get: true,
  post: true,
  put: true,
  patch: true,
  delete: true,
  head: true,
  options: true,
  trace: true,
  query: true,
};

interface SpecOperation {
  summary?: unknown;
  description?: unknown;
  security?: unknown;
  "x-permission"?: unknown;
  "x-auth"?: unknown;
  responses?: Record<
    string,
    { content?: Record<string, unknown>; headers?: Record<string, unknown> }
  >;
}

/** 门禁失败收集器（一次性报告全部问题，便于批量修复） */
const failures: string[] = [];

function fail(message: string): void {
  failures.push(message);
}

/** 断言 1：域端点齐全（精确前缀匹配，避免子路径交叉误报） */
function assertDomains(pathKeys: string[]): void {
  const missingDomains: string[] = [];
  for (const [domain, prefixes] of Object.entries(EXPECTED_DOMAIN_PREFIXES)) {
    const covered = prefixes.some((prefix) =>
      pathKeys.some((p) => p === prefix || p.startsWith(`${prefix}/`)),
    );
    if (!covered) missingDomains.push(domain);
  }
  if (missingDomains.length > 0) {
    fail(`契约缺失域端点：${missingDomains.join(", ")}（当前路径数：${pathKeys.length}）`);
  }
}

/** 断言 2：securitySchemes 存在且含双通道（F-02） */
function assertSecuritySchemes(spec: {
  components?: { securitySchemes?: Record<string, unknown> };
}): void {
  const schemes = spec.components?.securitySchemes ?? {};
  if (!(SECURITY_COOKIE in schemes))
    fail(`securitySchemes 缺失 ${SECURITY_COOKIE}（cookie 会话通道）`);
  if (!(SECURITY_API_KEY in schemes))
    fail(`securitySchemes 缺失 ${SECURITY_API_KEY}（API Key 通道）`);
}

/** 断言 3：操作 security 必须显式声明；返回是否为公开端点（security: []） */
function assertOperationSecurity(label: string, operation: SpecOperation): boolean {
  if (!Array.isArray(operation.security)) {
    fail(
      `${label}：缺失 security 声明——受保护端点用 spec: protectedSpec，公开端点用 spec: publicSpec`,
    );
    return false;
  }
  if (operation.security.length === 0) return true;
  return false;
}

/** 断言 6：受保护操作必须有 x-permission；公开操作不得携带（issue #114）。 */
function assertOperationPermission(
  label: string,
  operation: SpecOperation,
  isPublic: boolean,
): void {
  if (isPublic) {
    if (operation["x-permission"] !== undefined || operation["x-auth"] !== undefined) {
      fail(`${label}：公开端点不得携带 x-permission / x-auth`);
    }
    return;
  }
  const declared = operation["x-permission"];
  const authLevel = operation["x-auth"];
  if (declared !== undefined) {
    if (!isContractPermission(declared) || declared === AUTHENTICATED_PERMISSION) {
      fail(`${label}：x-permission=${displayText(declared)} 不在权限目录（issue #114）`);
    }
    return;
  }
  if (authLevel === AUTHENTICATED_PERMISSION) return;
  fail(`${label}：受保护端点缺失 x-permission 或 x-auth（issue #114）`);
}

/** 断言 5：summary / description（F-01；description ≥ 20 字符） */
function assertOperationDocs(label: string, operation: SpecOperation): void {
  if (typeof operation.summary !== "string" || operation.summary.trim().length === 0) {
    fail(`${label}：缺失 summary`);
  }
  const description = typeof operation.description === "string" ? operation.description.trim() : "";
  if (description.length < 20) {
    fail(
      `${label}：description 缺失或不足 20 字符（当前 ${description.length}）——` +
        "权限点、副作用、审计行为等业务规则须写入 description",
    );
  }
}

/** 断言 7：204 不得声明响应体（RFC 9110 §8.6；oRPC 不自动剥离 body）。 */
function assertNoContentResponse(label: string, operation: SpecOperation): void {
  const response = operation.responses?.["204"];
  if (!response) return;
  const media = response.content;
  if (media && Object.keys(media).length > 0) {
    fail(`${label}：204 响应不得声明 content（删除契约不要写 .output）`);
  }
}

const RATE_LIMIT_CONTRACT_HEADERS = [
  "retry-after",
  "ratelimit-limit",
  "ratelimit-remaining",
  "ratelimit-reset",
] as const;

function assertRateLimitContractHeaders(
  label: string,
  status: string,
  headers: Record<string, unknown>,
): void {
  if (status !== "429") return;
  for (const header of RATE_LIMIT_CONTRACT_HEADERS) {
    if (!headers[header]) fail(`${label}：429 响应缺失 ${header}`);
  }
}

/** 断言 8：所有响应必须声明 x-request-id；429 必须声明标准限流头。 */
function assertResponseHeaders(label: string, operation: SpecOperation): void {
  for (const [status, response] of Object.entries(operation.responses ?? {})) {
    if (!response || typeof response !== "object") continue;
    const headers = response.headers ?? {};
    if (!headers["x-request-id"]) {
      fail(`${label}：${status} 响应缺失 x-request-id 契约头`);
    }
    assertRateLimitContractHeaders(label, status, headers);
  }
}

/** 断言 3/5 逐操作检查：返回公开路径集合 */
function assertOperations(paths: Record<string, Record<string, SpecOperation>>): string[] {
  const publicPathsInSpec: string[] = [];

  for (const [path, pathItem] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!(method in HTTP_METHODS) || typeof operation !== "object" || operation === null)
        continue;
      const label = `${method.toUpperCase()} ${path}`;
      const isPublic = assertOperationSecurity(label, operation);
      if (isPublic) publicPathsInSpec.push(path);
      assertOperationPermission(label, operation, isPublic);
      assertOperationDocs(label, operation);
      assertNoContentResponse(label, operation);
      assertResponseHeaders(label, operation);
    }
  }
  return publicPathsInSpec;
}

/** 断言 4：公开端点白名单（双向比对：spec 多报 / 白名单漏报都失败） */
function assertPublicWhitelist(specPublic: string[]): void {
  const specSet = new Set(specPublic);
  const extra = specPublic.filter((p) => !(p in PUBLIC_OPERATION_PATHS));
  const missing = Object.keys(PUBLIC_OPERATION_PATHS).filter((p) => !specSet.has(p));
  if (extra.length > 0) {
    fail(`spec 公开端点超出白名单：${extra.join(", ")}——新增公开端点须同步 contracts/security.ts`);
  }
  if (missing.length > 0) {
    fail(
      `白名单公开端点未在 spec 声明为公开：${missing.join(", ")}——检查对应 contract 是否用 publicSpec`,
    );
  }
}

interface SpecShape {
  paths?: Record<string, Record<string, SpecOperation>> | undefined;
  components?: { securitySchemes?: Record<string, unknown> };
}

/**
 * 对 spec 执行全部断言（纯函数：进程内可测；main 仅做 IO 与退出码）。
 *
 * @param spec - 解析后的 OpenAPI 文档
 * @param options.scope - `main`（默认，全量管理面断言）或 `app`（/api/v1 子集）
 * @returns 失败清单（空数组 = 通过）
 */
export function checkSpec(spec: SpecShape, options: { scope?: "main" | "app" } = {}): string[] {
  const paths = spec.paths ?? {};
  if (Object.keys(paths).length === 0) {
    return ["openapi.json 无 paths——契约未生成任何端点"];
  }

  if (options.scope !== "app") {
    assertDomains(Object.keys(paths));
    assertSecuritySchemes(spec);
  }
  const specPublic = assertOperations(paths).toSorted();
  if (options.scope !== "app") assertPublicWhitelist(specPublic);

  return failures.splice(0, failures.length);
}

async function main() {
  const specPath = join(process.cwd(), "src", "lib", "openapi", "generated", "openapi.json");

  let spec: SpecShape;
  try {
    const parsed = jsonObject(JSON.parse(await readFile(specPath, "utf8")));
    if (!parsed) throw new Error("openapi.json 不是对象");
    spec = contractInput<SpecShape>(parsed);
  } catch (error) {
    console.error("❌ openapi.json 缺失或不可读——请先执行 bun run openapi:generate");
    if (error instanceof Error) console.error(error.message);
    process.exit(1);
  }

  failures.splice(0, failures.length, ...checkSpec(spec));

  // D2：构建期生成物必须与运行时文档完全一致（单一 build 实现）。
  const runtimeSpec = await getOpenApiSpec();
  if (JSON.stringify(spec) !== JSON.stringify(runtimeSpec)) {
    failures.push(
      "构建期 openapi.json 与运行时 getOpenApiSpec() 不一致——请执行 bun run openapi:generate 并排查 spec 单一来源",
    );
  }

  // App spec 无构建物（纯运行时）；复用同一套 operation 断言（204/文档/权限/security）。
  const appSpec = await getAppOpenApiSpec();
  failures.push(...checkSpec(contractInput<SpecShape>(appSpec), { scope: "app" }));

  if (failures.length > 0) {
    console.error(`❌ oRPC 契约/文档质量门禁失败（${failures.length} 项）：`);
    for (const message of failures) console.error(`  - ${message}`);
    console.error(
      "\n📖 API 文档撰写规范：docs/API文档撰写规范.md（含字段模板/示例/反模式，按此修正后重提）",
    );
    process.exit(1);
  }

  console.log(
    `✅ oRPC 契约一致 + 文档质量门禁通过：${Object.keys(spec.paths ?? {}).length} 路径，` +
      `10 域齐全，security 全声明，securitySchemes 双通道，description 全量达标`,
  );
}

if (import.meta.main) await main();
