/**
 * 富文本 HTML sanitize 单例（服务端唯一实现，S1-08 三级断言）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §6.4 / §7.2
 *
 * - 入库前 sanitize（Server Action 写路径）与渲染前 sanitize（公告详情页读管道）
 *   共用本单例——客户端禁止重复实现（§6.9）
 * - 基于 sanitize-html（htmlparser2 纯 Node 解析，无 DOM/jsdom 依赖，
 *   规避 Turbopack 打包 jsdom 的构建问题）
 * - 三级白名单：标签（ALLOWED_TAGS）+ 属性（ALLOWED_ATTR）+ URI（https-only）
 * - 拒绝 style 属性（防存储型 CSS 注入 / 钓鱼遮盖）
 *
 * @remarks
 * https-only 在 transformTags 节点级执行（a 的 href / img 的 src 非 https 即删除）：
 * - 相对路径/协议相对在 allowedSchemes 语义之外（sanitize-html 对无 scheme 值保留），
 *   必须节点级剥离；
 * - 不用整串正则后校验——会误删正文/代码块中的字面 `href="..."` 文本（OCR 审查发现）。
 * target 打开方式：`_blank`（大小写不敏感，HTML 规范关键字）强制 rel=noopener noreferrer；
 * 其他非 `_self/_parent/_top` 目标值同样强制（任意非上下文关键字都会开新上下文）。
 */
import "server-only";
import sanitizeHtml from "sanitize-html";

/** 允许的标签（与 Tiptap StarterKit 输出对齐；编辑器 heading 限制 1-3） */
const ALLOWED_TAGS = [
  "p",
  "br",
  "strong",
  "em",
  "u",
  "s",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "hr",
  "a",
  "img",
  "blockquote",
  "code",
  "pre",
];

/** 允许的属性（a 保留 href/target/rel 供 _blank + noopener 行为；class 供 code/pre 样式） */
const ALLOWED_ATTR: Record<string, string[]> = {
  a: ["href", "target", "rel"],
  img: ["src", "alt"],
  code: ["class"],
  pre: ["class"],
};

/** https URI 前缀（大小写不敏感） */
const HTTPS_PREFIX = /^https:\/\//i;

/** 同上下文打开关键字（不会新建浏览上下文） */
const SAME_CONTEXT_TARGETS = new Set(["_self", "_parent", "_top", ""]);

/**
 * a 标签净化：https-only href + target=_blank（任意大小写）强制 rel。
 *
 * @param _tagName - 标签名（a）
 * @param attribs - 净化后属性
 * @returns 处理后的 a 标签
 */
function transformAnchor(_tagName: string, attribs: Record<string, string>) {
  const next = { ...attribs };
  if (next.href !== undefined && !HTTPS_PREFIX.test(next.href)) {
    delete next.href;
  }
  const target = (next.target ?? "").toLowerCase();
  if (target === "_blank" || !SAME_CONTEXT_TARGETS.has(target)) {
    // _blank 或任意非同上下文目标值 → 强制 noopener（防反向 tabnabbing）
    next.rel = "noopener noreferrer";
  }
  // 同上下文目标（_self/_top/_parent）无需干预：保留原 rel 或缺省
  return { tagName: "a", attribs: next };
}

/**
 * img 标签净化：https-only src。
 *
 * @param _tagName - 标签名（img）
 * @param attribs - 净化后属性
 * @returns 处理后的 img 标签
 */
function transformImage(_tagName: string, attribs: Record<string, string>) {
  const next = { ...attribs };
  if (next.src !== undefined && !HTTPS_PREFIX.test(next.src)) {
    delete next.src;
  }
  return { tagName: "img", attribs: next };
}

/**
 * 净化富文本 HTML（白名单标签/属性 + https URI + 拒 style）。
 *
 * @param html - 待净化 HTML（Tiptap editor.getHTML() 输出或存储值）
 * @returns 净化后 HTML（空输入返回空串）
 */
export function sanitizeRichHtml(html: string): string {
  if (!html?.trim()) return "";
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTR,
    allowedSchemes: ["https"],
    allowedSchemesByTag: { img: ["https"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: transformAnchor,
      img: transformImage,
    },
  });
}
