/**
 * 外部项目 OpenAPI 源文件校验（`api-docs/sources/*.json`）
 *
 * 接入方式：其它项目把生成的 `openapi.json` 以 `<slug>.json` 命名提交到
 * `api-docs/sources/` 并发起 PR；本模块是**机器可判定的验收清单**，
 * 由 `scripts/check-api-docs-sources.ts`（`bun run api-docs:validate`）在 PR 与
 * 本地 `check:workspace` 中执行。
 *
 * @remarks
 * 校验项与 `docs/API文档聚合接入规范.md` §4 一一对应；文档里改了规则，这里必须同步改，
 * 否则文档与门禁会互相打脸。跨文件检查（title / operationId 重复）只告警不阻断：
 * 两个项目取同名标题是体验问题，不该拦住合并。
 *
 * 结构以 zod 在边界一次解析（`looseObject` 保留未声明的 x- 扩展），之后只消费类型化字段；
 * 全文档字符串扫描（HTML / `$ref`）另走递归，覆盖 `description`、example、schema 任意深度。
 */
import { z } from "zod";

import { asRecord } from "@/lib/json";
import { displayText } from "@/lib/text";

/** 源文件输入（CLI 负责读盘；测试直接构造） */
export interface ApiDocSourceInput {
  /** 文件名（含 `.json`），位于 `api-docs/sources/` 下 */
  name: string;
  /** 原始文本 */
  raw: string;
  /** 文件字节数；缺省按 UTF-8 编码长度计算 */
  bytes?: number;
}

/** 单文件校验报告 */
export interface ApiDocSourceReport {
  /** 文件名 */
  name: string;
  /** 由文件名推出的文档域 slug（文件名非法时为 null） */
  slug: string | null;
  /** `info.title`（缺失为 null） */
  title: string | null;
  /** 文件字节数（未压缩） */
  bytes: number;
  /** 阻断项（非空即拒收） */
  errors: string[];
  /** 提示项（不阻断） */
  warnings: string[];
}

/** 批量校验结果 */
export interface ApiDocSourcesResult {
  /** 参与校验的文件报告（已排除 README/隐藏文件） */
  reports: ApiDocSourceReport[];
  /** 跨文件阻断项（当前无，保留给后续规则） */
  errors: string[];
  /** 跨文件提示项 */
  warnings: string[];
}

/** 文件名即 slug：小写字母开头，仅含 `a-z0-9-`，总长 7–36（3–32 + `.json`） */
export const SOURCE_FILE_PATTERN = /^[a-z][a-z0-9-]{2,31}\.json$/;

/**
 * 平台自身占用、接入方不得使用的 slug。
 *
 * `cp-admin` 是本项目管理面契约在文档切换器中的固定条目（`SELF_DOCS_SLUG`，
 * 见 `src/lib/api-docs/external-sources.ts`）；同名文件会与它撞车。
 */
export const RESERVED_SLUGS: readonly string[] = ["cp-admin"];

/** 单文件体积上限（未压缩 JSON） */
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

/** `info.title` 上限 */
export const MAX_TITLE_LENGTH = 60;

/** `summary` 上限（中文按字符计） */
export const MAX_SUMMARY_LENGTH = 40;

const operationSchema = z.looseObject({
  summary: z.string().optional(),
  operationId: z.string().optional(),
  security: z.array(z.record(z.string(), z.unknown())).optional(),
});

const pathItemSchema = z.looseObject({
  get: operationSchema.optional(),
  post: operationSchema.optional(),
  put: operationSchema.optional(),
  patch: operationSchema.optional(),
  delete: operationSchema.optional(),
  head: operationSchema.optional(),
  options: operationSchema.optional(),
  trace: operationSchema.optional(),
});

/** 源文件结构契约：只声明本模块读取的字段，其余原样保留 */
export const apiDocSourceSchema = z.looseObject({
  openapi: z.string().optional(),
  info: z
    .looseObject({
      title: z.string().optional(),
      version: z.string().optional(),
      description: z.string().optional(),
    })
    .optional(),
  servers: z.array(z.looseObject({ url: z.string().optional() })).optional(),
  components: z
    .looseObject({ securitySchemes: z.record(z.string(), z.unknown()).optional() })
    .optional(),
  paths: z.record(z.string(), pathItemSchema).optional(),
});

/** 可直接执行/引入外部资源的标签：一律拒收 */
const DANGEROUS_HTML =
  /<\s*\/?\s*(?:script|iframe|object|embed|style|link|meta|base|form|input|button|svg|math|html|body)\b/i;

/** 纯排版标签：文档站会剥掉，保留会误导作者，仅告警 */
const LAYOUT_HTML =
  /<\s*\/?\s*(?:div|span|p|a|img|br|hr|table|thead|tbody|tr|td|th|ul|ol|li|b|i|strong|em|code|pre|details|summary|h[1-6])\b/i;

/**
 * 遍历 JSON 中所有字符串叶子，回调 `(. 路径, 值)`。
 *
 * @remarks
 * HTML/`$ref` 检查都需要「全文档扫描」：`description` 可能藏在 schema、example、
 * header 的任何深度，逐字段列举必漏。
 */
function walkStrings(
  value: unknown,
  path: string,
  visit: (path: string, text: string) => void,
): void {
  if (typeof value === "string") {
    visit(path, value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkStrings(item, `${path}[${index}]`, visit));
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(asRecord(value))) {
      walkStrings(item, path === "" ? key : `${path}.${key}`, visit);
    }
  }
}

/** 单文件深度检查结果 */
interface InspectedSource {
  report: ApiDocSourceReport;
  /** 文档内出现的 operationId（跨文件重复检测用） */
  operationIds: string[];
}

/** 检查一个源文件，产出报告 */
function inspectSource(input: ApiDocSourceInput): InspectedSource {
  const errors: string[] = [];
  const warnings: string[] = [];
  const operationIds = new Set<string>();
  let slug: string | null = null;
  let title: string | null = null;

  if (SOURCE_FILE_PATTERN.test(input.name)) {
    slug = input.name.slice(0, -".json".length);
    if (RESERVED_SLUGS.includes(slug)) {
      errors.push(`slug \`${slug}\` 由平台保留，请换一个（如 \`${slug}-service\`）`);
    }
  } else {
    errors.push(
      `文件名必须是 \`<slug>.json\`：slug 小写字母开头、仅含 a-z/0-9/-、长度 3–32（当前：${input.name}）`,
    );
  }

  const bytes = input.bytes ?? new TextEncoder().encode(input.raw).length;
  if (bytes > MAX_SOURCE_BYTES) {
    errors.push(
      `体积 ${(bytes / 1024 / 1024).toFixed(2)} MB 超过 2 MB 上限，请拆分域或精简 schema`,
    );
  }
  if (input.raw.startsWith("\uFEFF")) {
    errors.push("文件含 UTF-8 BOM，请以无 BOM 的 UTF-8 重新保存");
  }

  const emptyReport: ApiDocSourceReport = {
    name: input.name,
    slug,
    title,
    bytes,
    errors,
    warnings,
  };

  let rawDoc: unknown;
  try {
    rawDoc = JSON.parse(input.raw.replace(/^\uFEFF/, ""));
  } catch (error) {
    errors.push(`JSON 解析失败：${error instanceof Error ? error.message : String(error)}`);
    return { report: emptyReport, operationIds: [...operationIds] };
  }

  const parsed = apiDocSourceSchema.safeParse(rawDoc);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first === undefined ? "根节点" : first.path.join(".") || "根节点";
    errors.push(`结构不符合 OpenAPI 3.0/3.1：${where} ${first?.message ?? "类型不匹配"}`);
    return { report: emptyReport, operationIds: [...operationIds] };
  }
  const doc = parsed.data;

  if (typeof rawDoc === "object" && rawDoc !== null && "swagger" in rawDoc) {
    errors.push("检测到 Swagger 2.0（`swagger` 字段），请升级为 OpenAPI 3.0/3.1");
  }
  if (doc.openapi === undefined || !/^3\.(?:0|1)\.\d+$/.test(doc.openapi)) {
    errors.push(`顶层 \`openapi\` 必须是 3.0.x 或 3.1.x（当前：${JSON.stringify(doc.openapi)}）`);
  }

  const info = doc.info ?? {};
  title = typeof info.title === "string" && info.title.trim() !== "" ? info.title : null;
  if (title === null) {
    errors.push("缺少 `info.title`（文档域展示名）");
  } else if (title.length > MAX_TITLE_LENGTH) {
    errors.push(`\`info.title\` 超过 ${MAX_TITLE_LENGTH} 字符（当前 ${title.length}）`);
  }
  if (typeof info.version !== "string" || info.version.trim() === "") {
    errors.push("缺少 `info.version`");
  }
  if (typeof info.description !== "string" || info.description.trim() === "") {
    warnings.push("缺少 `info.description`：请在开头写清概述与「如何获取凭证」");
  }

  const serverUrl = doc.servers?.[0]?.url;
  if (typeof serverUrl !== "string" || serverUrl.trim() === "") {
    errors.push("缺少 `servers[0].url`（绝对 URL 或明确的前缀路径）");
  }

  const schemes = new Set(Object.keys(doc.components?.securitySchemes ?? {}));
  const paths = doc.paths ?? {};
  let operationCount = 0;
  for (const [pathKey, pathItem] of Object.entries(paths)) {
    for (const method of [
      "get",
      "post",
      "put",
      "patch",
      "delete",
      "head",
      "options",
      "trace",
    ] as const) {
      const operation = pathItem[method];
      if (operation === undefined) continue;
      operationCount += 1;
      const label = `${method.toUpperCase()} ${pathKey}`;

      const summary = operation.summary?.trim() ?? "";
      if (summary === "") {
        errors.push(`${label} 缺少 \`summary\``);
      } else if (summary.length > MAX_SUMMARY_LENGTH) {
        errors.push(
          `${label} 的 \`summary\` 超过 ${MAX_SUMMARY_LENGTH} 字符（当前 ${summary.length}）`,
        );
      }

      const operationId = operation.operationId?.trim();
      if (operationId === undefined || operationId === "") {
        errors.push(`${label} 缺少 \`operationId\``);
      } else if (operationIds.has(operationId)) {
        errors.push(`${label} 的 \`operationId\` 重复：${operationId}`);
      } else {
        operationIds.add(operationId);
      }

      if (operation.security === undefined) {
        warnings.push(`${label} 未声明 \`security\`：公开接口请显式写 \`"security": []\``);
      } else {
        for (const requirement of operation.security) {
          for (const scheme of Object.keys(requirement)) {
            if (!schemes.has(scheme)) {
              errors.push(`${label} 的 \`security\` 引用了未声明的 scheme：${scheme}`);
            }
          }
        }
      }
    }
  }
  if (operationCount === 0) {
    errors.push("`paths` 中没有任何操作（get/post/put/patch/delete…）");
  }

  const externalRefs: string[] = [];
  let dangerousHtmlPath: string | null = null;
  let layoutHtmlPath: string | null = null;
  walkStrings(doc, "", (path, text) => {
    if (path.endsWith("$ref") && !text.startsWith("#/")) externalRefs.push(text);
    if (dangerousHtmlPath === null && DANGEROUS_HTML.test(text)) dangerousHtmlPath = path;
    if (layoutHtmlPath === null && LAYOUT_HTML.test(text)) layoutHtmlPath = path;
  });
  if (externalRefs.length > 0) {
    errors.push(
      `禁止外链 \`$ref\`（只允许文内 \`#/components/…\`）：${externalRefs.slice(0, 3).join("、")}`,
    );
  }
  if (dangerousHtmlPath !== null) {
    errors.push(
      `字段 \`${displayText(dangerousHtmlPath)}\` 含可执行 HTML 标签（script/iframe/style…），一律拒收`,
    );
  }
  if (layoutHtmlPath !== null) {
    warnings.push(
      `字段 \`${displayText(layoutHtmlPath)}\` 含 HTML 排版标签（br/div/span…）：文档站按 Markdown 渲染会剥掉，请改用 Markdown`,
    );
  }

  return {
    report: { name: input.name, slug, title, bytes, errors, warnings },
    operationIds: [...operationIds],
  };
}

/** 目录内的说明性文件：不参与校验 */
function isIgnoredFile(name: string): boolean {
  return name.startsWith(".") || /\.md$/i.test(name);
}

/** 参与校验的文件：`*.json` */
function isSourceFile(name: string): boolean {
  return name.endsWith(".json");
}

/**
 * 校验一批源文件。
 *
 * @param inputs - 目录内的全部文件内容（CLI 从 `api-docs/sources/` 读取）
 */
function inspectInputs(inputs: ApiDocSourceInput[]): {
  inspected: InspectedSource[];
  unsupported: string[];
} {
  const inspected: InspectedSource[] = [];
  const unsupported: string[] = [];
  for (const input of inputs) {
    if (isIgnoredFile(input.name)) continue;
    if (isSourceFile(input.name)) inspected.push(inspectSource(input));
    else unsupported.push(input.name);
  }
  return { inspected, unsupported };
}

/** 汇总 title / operationId 跨文档重复警告。 */
function collectDuplicateWarnings(inspected: InspectedSource[]): string[] {
  const warnings: string[] = [];
  const byTitle = new Map<string, string[]>();
  const byOperationId = new Map<string, string[]>();
  for (const { report, operationIds } of inspected) {
    if (report.title !== null) {
      byTitle.set(report.title, [...(byTitle.get(report.title) ?? []), report.name]);
    }
    for (const operationId of operationIds) {
      byOperationId.set(operationId, [...(byOperationId.get(operationId) ?? []), report.name]);
    }
  }
  for (const [title, names] of byTitle) {
    if (names.length > 1) {
      warnings.push(`title 重复：「${title}」被 ${names.join("、")} 同时使用，侧栏将无法区分`);
    }
  }
  for (const [operationId, names] of byOperationId) {
    if (names.length > 1) {
      warnings.push(`operationId 跨文档重复：${operationId}（${names.join("、")}），锚点会串台`);
    }
  }
  return warnings;
}

/**
 * 校验一批源文件。
 *
 * @param inputs - 目录内的全部文件内容（CLI 从 `api-docs/sources/` 读取）
 */
export function validateApiDocSources(inputs: ApiDocSourceInput[]): ApiDocSourcesResult {
  const { inspected, unsupported } = inspectInputs(inputs);
  const errors =
    unsupported.length > 0 ? [`只接受 \`.json\`（文件名即 slug）：${unsupported.join("、")}`] : [];
  return {
    reports: inspected.map((item) => item.report),
    errors,
    warnings: collectDuplicateWarnings(inspected),
  };
}
