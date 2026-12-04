/**
 * sanitize 单例测试（S1 接缝，S1-08 三级断言）。
 *
 * 用户故事：US-07（富文本公告 sanitize 后入库/渲染）。
 *
 * 覆盖：标签级（script/iframe 剥离、白名单保留）、属性级（style 剥离、
 * a/img 属性白名单）、URI 级（javascript:/data:/相对路径拒绝、https-only）。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const { sanitizeRichHtml } = await import("./sanitize");

describe("sanitizeRichHtml（S1-08）", () => {
  it("剥离 script / iframe / form / style 标签", () => {
    const dirty = '<script>alert(1)</script><iframe src="https://evil.com"></iframe><p>正文</p>';
    const clean = sanitizeRichHtml(dirty);
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<iframe");
    expect(clean).toContain("<p>正文</p>");
  });

  it("剥离事件属性与 style 属性", () => {
    const dirty = '<img src="https://cdn.example.com/a.png" onerror="alert(1)" style="position:fixed">';
    const clean = sanitizeRichHtml(dirty);
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("style");
    expect(clean).toContain("https://cdn.example.com/a.png");
  });

  it("URI 协议白名单：javascript:/data:/相对路径/协议相对拒绝", () => {
    expect(sanitizeRichHtml('<a href="javascript:alert(1)">x</a>')).not.toContain("javascript:");
    expect(sanitizeRichHtml('<a href="data:text/html,hi">x</a>')).not.toContain("data:");
    expect(sanitizeRichHtml('<a href="/relative/path">x</a>')).not.toContain("/relative/path");
    expect(sanitizeRichHtml('<a href="//evil.com">x</a>')).not.toContain("//evil.com");
    expect(sanitizeRichHtml('<a href="https://example.com">x</a>')).toContain("https://example.com");
  });

  it("白名单标签保留：h1-h3/hr/a/img/blockquote/code/pre/列表", () => {
    const html = "<h2>标题</h2><hr><ul><li>项</li></ul><blockquote>引用</blockquote><pre><code>code</code></pre>";
    const clean = sanitizeRichHtml(html);
    expect(clean).toContain("<h2>");
    expect(clean).toContain("<hr");
    expect(clean).toContain("<li>");
    expect(clean).toContain("<blockquote>");
    expect(clean).toContain("<pre>");
    expect(clean).toContain("<code>");
  });

  it("白名单外标签剥离：h4/table/div/span 移除但内容保留", () => {
    const clean = sanitizeRichHtml("<div><table><tr><td>内容</td></tr></table><h4>小节</h4></div>");
    expect(clean).not.toContain("<div");
    expect(clean).not.toContain("<table");
    expect(clean).not.toContain("<h4");
    expect(clean).toContain("内容");
  });

  it("a 标签保留 target/rel，img 保留 alt", () => {
    const clean = sanitizeRichHtml(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">链接</a>' +
        '<img src="https://cdn.example.com/a.png" alt="图">',
    );
    expect(clean).toContain('target="_blank"');
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(clean).toContain('alt="图"');
  });

  it("空输入返回空串", () => {
    expect(sanitizeRichHtml("")).toBe("");
    expect(sanitizeRichHtml("   ")).toBe("");
  });

  it("target=_BLANK 大小写变体强制 rel=noopener noreferrer（OCR high）", () => {
    for (const target of ["_BLANK", "_Blank", "_blank"]) {
      const clean = sanitizeRichHtml(`<a href="https://example.com" target="${target}">x</a>`);
      expect(clean).toContain('rel="noopener noreferrer"');
    }
  });

  it("任意非上下文 target 值强制 rel（如 target=newwin，OCR high）", () => {
    const clean = sanitizeRichHtml('<a href="https://example.com" target="newwin">x</a>');
    expect(clean).toContain('rel="noopener noreferrer"');
  });

  it("正文/代码块中的字面 href=/src= 文本原样保留（OCR medium 正文误伤）", () => {
    const html =
      '<p>参见 href="guide" 或 src="asset" 说明</p><pre><code>&lt;a href="/docs"&gt;示例&lt;/a&gt;</code></pre>';
    const clean = sanitizeRichHtml(html);
    expect(clean).toContain('href="guide"');
    expect(clean).toContain('src="asset"');
    // 真实 <a> 标签内的非 https href 仍被剥离（节点级规则不受影响）
    const withRealTag = sanitizeRichHtml('<p>见 <a href="/docs">文档</a></p>');
    expect(withRealTag).not.toContain('href="/docs"');
  });

  it("节点级剥离：a/img 内相对路径与协议相对 href/src 删除（OCR medium）", () => {
    const clean = sanitizeRichHtml(
      '<a href="/docs">d</a><a href="//evil.com">e</a><img src="data:image/png;base64,xx">',
    );
    expect(clean).not.toContain('href="/docs"');
    expect(clean).not.toContain("//evil.com");
    expect(clean).not.toContain("data:image");
    expect(clean).toContain(">d<");
    expect(clean).toContain(">e<");
  });
});
