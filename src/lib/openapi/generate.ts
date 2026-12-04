/**
 * OpenAPI 3.1 规范生成脚本（oRPC 自动生成）。
 *
 * @remarks
 * 生成逻辑统一在 `src/lib/openapi/spec.ts`（D2：构建期与运行时同一实现）；
 * 本脚本只负责写出 `src/lib/openapi/generated/openapi.json`。
 * **安全约束**：生成物禁止落入 public/（issue #9）；消费方为受保护路由。
 * 运行时机：CI 每次 push 必跑（bun run openapi:generate）。
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { getAppOpenApiSpec, getOpenApiSpec } from "@/lib/openapi/spec";

const outputDir = join(process.cwd(), "src", "lib", "openapi", "generated");

await mkdir(outputDir, { recursive: true });

const adminPath = join(outputDir, "openapi.json");
await writeFile(adminPath, JSON.stringify(await getOpenApiSpec(), null, 2), "utf-8");

const appPath = join(outputDir, "app-v1.json");
await writeFile(appPath, JSON.stringify(await getAppOpenApiSpec(), null, 2), "utf-8");

console.log(`✅ OpenAPI 已生成：${adminPath}（后台/CP）、${appPath}（/api/v1 对外面）`);
