import type { NextConfig } from "next";

import createNextIntlPlugin from "next-intl/plugin";
import { withIntlayerSync } from "next-intlayer/server";

import { buildApiDocsCsp, buildBaseCsp } from "./src/lib/http/csp";
// A-06/A-85 页面与 API 头规则（纯常量/纯函数，单测见 src/lib/http/json-response.test.ts）
import {
  buildPageCacheRules,
  DYNAMIC_PAGE_CACHE_HEADERS,
  type HeaderRuleEntry,
} from "./src/lib/http/json-response";

// ─── CSP / 安全头 / 页面缓存规则（A-06 / A-85）───────────────────────────────
// CSP 构造归属 src/lib/http/csp.ts（纯函数 + 单测）：Turnstile 等第三方源
// 漏配会让控件静默空白，必须是可断言常量而非内联字符串。
// 缓存头常量与 buildPageCacheRules 归属 src/lib/http/json-response.ts。

/** 页面安全头组（不含 CSP 覆盖差异；/api-docs 用 slice(1) 拼独立 CSP） */
function buildSecurityHeaders(baseCsp: string): HeaderRuleEntry[] {
  return [
    { key: "Content-Security-Policy", value: baseCsp },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  ];
}

/**
 * 全量 header 规则：
 * - A-06（P0）：locale HTML/RSC 与 matcher 遗漏面（`/` 302 协商、`/_not-found`、
 *   `/api-docs`）注入 `Cache-Control: private, no-store` + `Vary: Cookie`
 *   （源站纵深；权威防线为 EdgeOne 缓存例外，见 docs/deploy/edgeone-cache.md）
 * - SEC-5：基础 CSP 绝不命中 /api-docs（Next 对同 key 多条规则是「拼接」而非
 *   覆盖，headers source 不支持 lookahead 排除——重复 directive 首个生效）
 * - A-85：安全头覆盖 `/api/**`
 */
function buildHeaderRules(isProduction: boolean) {
  const baseCsp = buildBaseCsp(isProduction);
  const securityHeaders = buildSecurityHeaders(baseCsp);
  return [
    ...buildPageCacheRules({
      "/:locale(zh-CN|zh-HK|en)/:path*": securityHeaders,
      "/_not-found": securityHeaders,
    }),
    {
      source: "/api-docs",
      headers: [
        { key: "Content-Security-Policy", value: buildApiDocsCsp(isProduction) },
        ...securityHeaders.slice(1),
        // /api-docs 是会话守卫页（admin only）——同样禁止边缘缓存（A-06）
        ...DYNAMIC_PAGE_CACHE_HEADERS,
      ],
    },
    // A-85：安全头覆盖 /api/**（nosniff/CSP/frame 拒绝/Referrer 策略），
    // 认证与 oRPC 挂载点的会话/数据响应获得与页面同级的纵深。
    // 注意：**不含** Cache-Control——`/api/uploads/**` 公共静态对象需要
    // 可缓存（动态 API 的 no-store 由挂载点 `withNoStore` 精确声明），
    // CORP 亦不下发（uploads 公共对象允许站内 <img> 之外的合法消费场景）
    {
      source: "/api/:path*",
      headers: [
        { key: "Content-Security-Policy", value: baseCsp },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ...(isProduction
          ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
          : []),
      ],
    },
  ];
}

const nextConfig: NextConfig = {
  // 探针环境：跳过构建期 tsc，避免小内存机型构建被 OOM 杀掉（生产请保持默认）
  typescript: { ignoreBuildErrors: true },
  reactStrictMode: true,
  poweredByHeader: false,
  // 容器化部署（issue #12）：standalone 产物自包含最小依赖树，
  // 配合 alpine 基底实现镜像瘦身（233MB 实证）；dev 模式不受影响
  output: "standalone",
  // 前端审查 P1：启用 authInterrupts——forbidden() 抛出的 403 中断由
  // [locale]/forbidden.tsx 渲染（此前 redirect 到无路由路径实际 404）
  // globalNotFound（issue #74）：本应用无 app/layout.tsx 根布局，notFound()
  // 汇入 /_not-found 通道时无布局宿主承载 app/not-found 边界（实测输出
  // 404 空壳）。启用 Next 16 global-not-found 文件约定，由
  // src/app/global-not-found.tsx 独立渲染完整品牌化 404 文档。
  experimental: {
    authInterrupts: true,
    globalNotFound: true,
    // #90：头像等图片经 Server Action 传 File（客户端预压缩后 ≤5MB），
    // 默认 1MB 会 413；OpenResty 侧 client_max_body_size 必须 ≥8m，
    // 且 proxy_read_timeout ≥75s（验收基线：docs/deploy/reverse-proxy-body-limits.md）
    serverActions: { bodySizeLimit: "6mb" },
  },

  // CSP 与安全头（v2.1.1 收紧：生产移除 unsafe-eval；unsafe-inline 为 Next 内联
  // RSC 脚本所需，nonce 化列为后续加固项；/api-docs 单独放行 Scalar CDN）
  // A-06/A-85 规则组装见 buildHeaderRules（文件头注释）
  async headers() {
    return buildHeaderRules(process.env.NODE_ENV === "production");
  },

  // 静态资源 CDN（生产环境）
  assetPrefix: process.env.CDN_BASE_URL ?? "",

  // 图片策略：全站仅使用原生 <img> / Radix Avatar.Image，未使用 next/image。
  // 外部 CMS/对象存储域名无法静态枚举 remotePatterns；服务端优化器需要主动拉取
  // 任意远端图片，会引入 SSRF、带宽与缓存污染风险。保留原生 img + CSP `img-src https:`
  // 是当前边界。上传链路已在客户端完成压缩（头像 256px WebP），不依赖服务端 sharp。
  // `unoptimized` 是显式护栏：未来误用 next/image 时退回原图，而不是依赖已被
  // Dockerfile 裁剪的 sharp/@img。若确需服务端图片处理，应改用对象存储
  // （COS/OSS）的 custom loader，而不是重新把 sharp 打回镜像。
  images: { unoptimized: true },

  // standalone 追踪白名单化（issue #12 剩余项）：
  // 运行时存在 process.cwd() + 动态 fs 读取（openapi 生成物 / api-docs / local storage），
  // nft 会保守地把整仓（docs、tests、coverage、data 上传物、src、drizzle）纳入
  // .next/standalone，导致镜像体积与内容随本地工作区漂移。以下目录均由 Dockerfile
  // 显式 COPY 到运行镜像，不依赖 trace；排除后 standalone 只保留 .next + node_modules
  // + server.js + package.json，保证同 sha 同字节。
  outputFileTracingExcludes: {
    "/*": [
      "./docs/**/*",
      "./tests/**/*",
      "./coverage/**/*",
      "./data/**/*",
      "./scripts/**/*",
      "./drizzle/**/*",
      "./tasks/**/*",
      "./test-results/**/*",
      "./playwright-report/**/*",
      "./.agents/**/*",
      "./.trae/**/*",
      "./.github/**/*",
      "./.intlayer/**/*",
      "./public/**/*",
      "./api-docs/**/*",
      "./src/**/*",
      "./*.log",
      "./*.md",
      "./*.tsbuildinfo",
    ],
  },
};

/**
 * i18n 工具链接线（国际化为基础设施，官方 plugin 组合）：
 *
 * 1. `withIntlayerSync`（intlayer 官方）：构建/监视字典、注入环境变量、兼容 Turbopack。
 *    - 字典已由 `bun run intlayer:build` 前置构建，故用同步版即可。
 * 2. `createNextIntlPlugin`（next-intl 官方）：仅提供地域化格式化层的 request 配置
 *    （`src/lib/i18n/request.ts` 中的 locale + timeZone）。
 *    - next-intl 不承担翻译与路由（职责归 intlayer + intlayerProxy），故不启用其 middleware。
 */
const withNextIntl = createNextIntlPlugin("./src/lib/i18n/request.ts");

export default withIntlayerSync(withNextIntl(nextConfig));
