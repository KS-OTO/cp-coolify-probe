/**
 * 外部 API 文档域装载（多项目文档聚合，`/api/rpc/docs` 侧栏切换器）。
 *
 * 数据来源是**仓库目录** `api-docs/sources/<slug>.json`：各项目按
 * `docs/API文档聚合接入规范.md` 提 PR 进来，合并即入库。本模块只负责在运行时
 * 把它们读成 `{ slug, title, spec }` 列表：
 *
 * - 目录读取用字符串路径（standalone 产物 nft 追踪不覆盖），容器运行时须显式携带
 *   `api-docs/`（Dockerfile runtime 阶段 COPY，与 openapi 生成物同款硬门槛）。
 * - 校验的分工：写入侧以 `bun run api-docs:validate`（CI 门禁）为权威；本模块是
 *   读取侧，只做「能不能安全渲染」的最小判定，坏文件跳过并告警，绝不让一个坏
 *   spec 拖垮整个文档站。
 * - 生产缓存进程级；dev 每次重读，避免改完文件要重启。
 *
 * 访问边界不变：所有消费方（Scarar 切换器与 spec 端点）都走 `resolveApiDocsAccess`
 * 的 admin-only 判定（issue #9 红线：契约不出管理边界）。
 */
import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

/** 投递目录（相对进程工作目录，容器内为 /app/api-docs/sources） */
export const EXTERNAL_SOURCES_DIR = join(process.cwd(), "api-docs", "sources");

/** 文件名即 slug，与 scripts/lib/api-docs-sources.ts 的 SOURCE_FILE_PATTERN 对齐 */
const SOURCE_FILE_PATTERN = /^([a-z][a-z0-9-]{2,31})\.json$/;

/** 单文件体积上限（与写入侧一致：2 MB） */
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

/**
 * 渲染所需的最小结构：`openapi` 版本、展示名、服务地址、至少一个路径。
 *
 * 放宽为 looseObject：spec 的其余部分原样透传给 Scalar，不做二次校验。
 */
const sourceMetaSchema = z.looseObject({
  openapi: z.string().regex(/^3\.(?:0|1)\.\d+$/),
  info: z.looseObject({ title: z.string().trim().min(1) }),
  servers: z.array(z.looseObject({ url: z.string().min(1) })).min(1),
  paths: z
    .record(z.string(), z.unknown())
    .refine((paths) => Object.keys(paths).length > 0, { message: "paths 为空" }),
});

/** 一个外部文档域 */
export interface ExternalApiDocSource {
  /** URL 片段，等于文件名去后缀 */
  slug: string;
  /** 侧栏展示名，取 `info.title` */
  title: string;
  /** 原样透传给文档渲染器的 spec 对象 */
  spec: Record<string, unknown>;
}

/** 一个文档切换器条目（Scalar `sources[]`） */
export interface DocsSource {
  /** URL 片段：深链接 `#<slug>`，同时用于切换器内部定位 */
  slug: string;
  /** 切换器与页面标题 */
  title: string;
  /** 同域 spec 地址（CSP `connect-src 'self'`：不指向外部站点） */
  url: string;
}

/** 本项目自身（管理面契约）在切换器中的固定 slug */
export const SELF_DOCS_SLUG = "cp-admin";

/**
 * 组装文档切换器条目列表。
 *
 * 本项目永远排第一（`#cp-admin`），外部域按 `title` 拼音序跟随。
 *
 * @param ownTitle - 本项目 spec 的 `info.title`（唯一来源：`buildSpecBase()`）
 * @param external - {@link loadExternalApiDocSources} 的结果
 * @returns 无外部域时 `null`——保持单文档 UI，不渲染切换器
 */
export function buildDocsSources(
  ownTitle: string,
  external: readonly ExternalApiDocSource[],
): DocsSource[] | null {
  if (external.length === 0) return null;
  return [
    { slug: SELF_DOCS_SLUG, title: ownTitle, url: "/api/rpc/docs/spec.json" },
    ...external.map((source) => ({
      slug: source.slug,
      title: source.title,
      url: `/api/rpc/docs/sources/${source.slug}`,
    })),
  ];
}

/** 生产环境进程级缓存（dev 不缓存，改动即时可见） */
const cache = new Map<string, ExternalApiDocSource[]>();

/**
 * 读取投递目录下的全部文档域。
 *
 * @param dir - 覆盖目录（测试注入）；默认 {@link EXTERNAL_SOURCES_DIR}
 * @returns 按 `title` 升序排列的文档域列表；目录不存在时为空数组
 */
export function loadExternalApiDocSources(
  dir: string = EXTERNAL_SOURCES_DIR,
): ExternalApiDocSource[] {
  const cached = cache.get(dir);
  if (cached && process.env.NODE_ENV === "production") return cached;

  const sources = readSources(dir).toSorted((a, b) => a.title.localeCompare(b.title, "zh-CN"));
  cache.set(dir, sources);
  return sources;
}

function readSources(dir: string): ExternalApiDocSource[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    // 目录不存在 = 尚无外部项目接入，属正常状态
    return [];
  }

  const sources: ExternalApiDocSource[] = [];
  for (const name of names.toSorted()) {
    const slug = SOURCE_FILE_PATTERN.exec(name)?.[1];
    if (slug === undefined) {
      if (!name.startsWith(".") && !name.toLowerCase().endsWith(".md")) {
        console.warn(`[api-docs] 跳过 ${name}：文件名必须是 <slug>.json`);
      }
      continue;
    }

    if (slug === SELF_DOCS_SLUG) {
      console.warn(`[api-docs] 跳过 ${name}：slug 由平台保留（本项目管理面契约）`);
      continue;
    }

    const source = readSource(join(dir, name), slug);
    if (source) sources.push(source);
  }
  return sources;
}

function readSource(path: string, slug: string): ExternalApiDocSource | null {
  let raw: string;
  try {
    const bytes = readFileSync(path);
    if (bytes.byteLength > MAX_SOURCE_BYTES) {
      console.warn(`[api-docs] 跳过 ${slug}：超过 2 MB 上限`);
      return null;
    }
    raw = bytes.toString("utf8");
  } catch (error) {
    console.warn(`[api-docs] 跳过 ${slug}：读取失败`, error);
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    console.warn(`[api-docs] 跳过 ${slug}：不是合法 JSON`);
    return null;
  }

  const meta = sourceMetaSchema.safeParse(parsed);
  if (!meta.success) {
    console.warn(
      `[api-docs] 跳过 ${slug}：${meta.error.issues[0]?.message ?? "结构不符合 OpenAPI 3.x"}`,
    );
    return null;
  }

  return { slug, title: meta.data.info.title, spec: meta.data };
}
