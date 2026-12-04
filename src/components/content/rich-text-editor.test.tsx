/// <reference lib="dom" />

/**
 * 用户故事：
 * US-07（运营者新建/编辑 rich 形态公告）——工具栏驱动 Tiptap 命令编辑正文，
 * 正文 HTML 经 onChange 回传父表单，卸载时销毁编辑器实例；编辑器不承担净化
 * （§6.9），仅对链接/图片插入做 https-only 前置约束，XSS payload 交服务端
 * sanitize 剥离（§6.4 存储型 XSS 三级防线）。
 * 设计文档：docs/requirements/banner-announcement-management.md §5.3 / §6.4 / §7.2
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { createRoot } from "react-dom/client";

/** 提示框输入答案（用例逐条改写，驱动提示框替身返回值） */
let promptAnswer: string | null = null;

/** 提示框/警告框替身：记录调用参数，替代 happy-dom 默认（原生对话框在测试中不可交互） */
const promptMock = mock((_title?: string, _defaultValue?: string): string | null => promptAnswer);
const alertMock = mock((_message?: string): void => {});

/** admin-announcements 字典替身（用例内可变：覆盖字符串键/rich 节点/键缺失） */
const dictState: { current: Record<string, unknown> } = { current: {} };

/** 可断言的调用替身（仅用到调用记录，避免耦合 bun mock 泛型） */
type Called = (() => void) & { mock: { calls: unknown[][] } };

/** 编辑器替身（null = 模拟 SSR 首帧未就绪）；见 createEditor */
interface EditorStub {
  /** 命令链调用序列，形如 `toggleHeading({"level":2})` */
  calls: string[];
  chain: () => Record<string, unknown>;
  isActive: (name: string, attrs?: { level?: number }) => boolean;
  getAttributes: (name: string) => { href?: string };
  getHTML: () => string;
  /** #122：外部 value 同步（setContent）调用记录（独立于 chain calls，防位置断言漂移） */
  setContents: string[];
  commands: { setContent: (content: string) => void };
  destroy: Called;
}

const editorState: { current: EditorStub | null } = { current: null };

/** useEditor 收到的配置（断言扩展装配与 onUpdate 回传） */
interface EditorOptions {
  extensions: Array<{ options: Record<string, unknown> }>;
  immediatelyRender?: boolean;
  content?: string;
  onUpdate: (payload: { editor: unknown }) => void;
}

let capturedOptions: EditorOptions | null = null;

mock.module("server-only", () => ({}));

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: () => dictState.current,
}));

mock.module("intlayer", () => ({
  getLocalizedUrl: (p: string, l: string) => `/${l}${p}`,
}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mock(() => {}) }),
}));

// @tiptap/react 真实实现依赖 ProseMirror 的 contenteditable 编辑行为（happy-dom 无法模拟），
// 替换为可控替身：useEditor 暴露组件传入的配置，EditorContent 渲染占位节点。
mock.module("@tiptap/react", () => ({
  useEditor: (options: EditorOptions) => {
    capturedOptions = options;
    return editorState.current;
  },
  EditorContent: ({ editor }: { editor: unknown }) => (
    <div data-testid="editor-content" data-ready={editor ? "1" : "0"} />
  ),
}));

// 动态导入：mock.module 必须在被测模块加载前注册，静态 import 会被 ESM 提升而失效
const { RichTextEditor } = await import("./rich-text-editor");

/** 命令链方法全集（编辑器替身按调用顺序记录，用于断言工具栏 → Tiptap 命令映射） */
const CHAIN_METHODS = [
  "focus",
  "toggleBold",
  "toggleItalic",
  "toggleStrike",
  "toggleHeading",
  "toggleBulletList",
  "toggleOrderedList",
  "toggleBlockquote",
  "toggleCodeBlock",
  "extendMarkRange",
  "unsetLink",
  "setLink",
  "setImage",
  "undo",
  "redo",
  "run",
] as const;

/** 编辑器替身：记录命令链调用序列，返回固定 HTML / 属性 / 激活态 */
function createEditor(init: { html?: string; activeHref?: string; active?: string[] } = {}): EditorStub {
  const calls: string[] = [];
  const active = init.active ?? [];
  const chainNode: Record<string, unknown> = {};
  for (const name of CHAIN_METHODS) {
    chainNode[name] = (...args: unknown[]) => {
      calls.push(args.length === 0 ? name : `${name}(${JSON.stringify(args[0])})`);
      return chainNode;
    };
  }
  const setContents: string[] = [];
  return {
    calls,
    chain: () => chainNode,
    isActive: (name: string, attrs?: { level?: number }) =>
      active.includes(attrs?.level === undefined ? name : `${name}${attrs.level}`),
    getAttributes: (name: string) => (name === "link" ? { href: init.activeHref } : {}),
    getHTML: () => init.html ?? "<p>正文</p>",
    setContents,
    commands: {
      setContent: (content: string) => {
        setContents.push(content);
      },
    },
    destroy: mock(() => {}),
  };
}

/** 渲染编辑器并返回容器 + 按钮查找/点击/rerender 辅助 */
function renderEditor(props: { value?: string; onChange?: (html: string) => void } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onChange = props.onChange ?? mock(() => {});
  const render = (value: string) => {
    React.act(() => {
      root.render(<RichTextEditor value={value} onChange={onChange} />);
    });
  };
  render(props.value ?? "");
  const find = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  return {
    container,
    onChange,
    find,
    /** 受控重渲染（#122：模拟父级 value 回填/回写） */
    rerender: (value: string) => render(value),
    click: (label: string) => {
      const button = find(label);
      if (!button) throw new Error(`未找到按钮：${label}`);
      React.act(() => {
        button.click();
      });
    },
    unmount: () => {
      React.act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

beforeEach(() => {
  dictState.current = {};
  editorState.current = createEditor();
  capturedOptions = null;
  promptAnswer = null;
  promptMock.mockClear();
  alertMock.mockClear();
  window.prompt = promptMock;
  window.alert = alertMock;
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

/** 工具栏按钮 → 期望的 Tiptap 命令链（标签取字典缺失时的默认文案） */
const TOOLBAR_COMMANDS: Array<[string, string[]]> = [
  ["加粗", ["focus", "toggleBold", "run"]],
  ["斜体", ["focus", "toggleItalic", "run"]],
  ["删除线", ["focus", "toggleStrike", "run"]],
  ["二级标题", ["focus", 'toggleHeading({"level":2})', "run"]],
  ["三级标题", ["focus", 'toggleHeading({"level":3})', "run"]],
  ["无序列表", ["focus", "toggleBulletList", "run"]],
  ["有序列表", ["focus", "toggleOrderedList", "run"]],
  ["引用", ["focus", "toggleBlockquote", "run"]],
  ["代码块", ["focus", "toggleCodeBlock", "run"]],
  ["撤销", ["focus", "undo", "run"]],
  ["重做", ["focus", "redo", "run"]],
];

describe("RichTextEditor（US-07 富文本公告编辑）", () => {
  it("#122：外部 value 变化 → setContent 同步（编辑回填链路）", () => {
    const h = renderEditor({ value: "" });
    const editor = editorState.current;
    expect(editor).not.toBeNull();

    h.rerender("<p>回填的正文</p>");
    expect(editor?.setContents).toContain("<p>回填的正文</p>");
    h.unmount();
  });

  it("#122：value 与编辑器内容一致时不重复 setContent（打字回环防抖动）", () => {
    // stub getHTML 默认 "<p>正文</p>"——以相同值重渲染应跳过 setContent
    const h = renderEditor({ value: "<p>正文</p>" });
    const editor = editorState.current;
    const before = editor?.setContents.length ?? 0;

    h.rerender("<p>正文</p>");
    expect(editor?.setContents.length).toBe(before);
    h.unmount();
  });

  it("工具栏按钮文案取自 admin-announcements 字典（字符串键/rich 节点/缺失回退）", () => {
    dictState.current = {
      bold: "粗体",
      italic: { value: "斜体富节点" },
    };
    const { container, find, unmount } = renderEditor();

    expect(container.querySelectorAll("button")).toHaveLength(13);
    expect(find("粗体")).not.toBeNull();
    expect(find("斜体富节点")).not.toBeNull();
    // 字典未提供的键回退默认文案
    expect(find("删除线")).not.toBeNull();
    expect(find("链接")).not.toBeNull();
    expect(find("图片")).not.toBeNull();
    expect(container.querySelector('[data-testid="editor-content"]')).not.toBeNull();
    unmount();
  });

  it("字典空串保留（不用默认文案回退）", () => {
    dictState.current = { code: "" };
    const { container, unmount } = renderEditor();

    expect(container.querySelectorAll('button[aria-label=""]')).toHaveLength(1);
    expect(container.querySelectorAll("button")).toHaveLength(13);
    unmount();
  });

  it("编辑器未就绪时不渲染工具栏（immediatelyRender=false 首帧）", () => {
    editorState.current = null;
    const { container, unmount } = renderEditor();

    expect(container.innerHTML).toBe("");
    unmount();
  });

  it("点击工具栏按钮驱动对应 Tiptap 命令（命令链顺序钉死）", () => {
    for (const [label, expected] of TOOLBAR_COMMANDS) {
      const editor = createEditor();
      editorState.current = editor;
      const { click, unmount } = renderEditor();

      click(label);
      expect(editor.calls).toEqual(expected);
      unmount();
    }
  });

  it("选中态按钮高亮（isActive → secondary variant）", () => {
    editorState.current = createEditor({ active: ["bold", "heading2"] });
    const { find, unmount } = renderEditor();

    expect(find("加粗")?.dataset.variant).toBe("secondary");
    expect(find("二级标题")?.dataset.variant).toBe("secondary");
    expect(find("斜体")?.dataset.variant).toBe("ghost");
    unmount();
  });

  it("链接按钮：https 输入写入链接，prompt 默认值取当前 href，rel/target 钉死", () => {
    const editor = createEditor({ activeHref: "https://old.example.com" });
    editorState.current = editor;
    promptAnswer = "https://example.com/doc";
    const { click, unmount } = renderEditor();

    click("链接");

    expect(promptMock.mock.calls[0]).toEqual(["链接地址（https://）", "https://old.example.com"]);
    expect(editor.calls).toEqual([
      "focus",
      'extendMarkRange("link")',
      'setLink({"href":"https://example.com/doc","target":"_blank","rel":"noopener noreferrer"})',
      "run",
    ]);
    unmount();
  });

  it("链接按钮：空串解除链接，取消（null）不产生命令", () => {
    const editor = createEditor();
    editorState.current = editor;
    promptAnswer = "";
    const { click, unmount } = renderEditor();

    click("链接");

    expect(editor.calls).toEqual(["focus", 'extendMarkRange("link")', "unsetLink", "run"]);
    unmount();

    const cancelled = createEditor();
    editorState.current = cancelled;
    promptAnswer = null;
    const second = renderEditor();
    second.click("链接");
    expect(cancelled.calls).toEqual([]);
    second.unmount();
  });

  it("链接按钮：非 https 输入被拒绝并提示（XSS 负向：javascript: URI 不写入）", () => {
    for (const url of ["http://insecure.example.com", "javascript:alert(1)", "/relative/path"]) {
      const editor = createEditor();
      editorState.current = editor;
      promptAnswer = url;
      const { click, unmount } = renderEditor();

      click("链接");

      expect(editor.calls).toEqual([]);
      expect(alertMock.mock.calls.at(-1)).toEqual(["仅支持 https 链接"]);
      unmount();
    }
  });

  it("图片按钮：https 输入插入图片", () => {
    const editor = createEditor();
    editorState.current = editor;
    promptAnswer = "https://cdn.example.com/a.png";
    const { click, unmount } = renderEditor();

    click("图片");

    expect(editor.calls).toEqual(["focus", 'setImage({"src":"https://cdn.example.com/a.png"})', "run"]);
    unmount();
  });

  it("图片按钮：空串/取消不插入", () => {
    for (const url of ["", null]) {
      const editor = createEditor();
      editorState.current = editor;
      promptAnswer = url;
      const { click, unmount } = renderEditor();

      click("图片");

      expect(editor.calls).toEqual([]);
      expect(alertMock).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("图片按钮：非 https 输入被拒绝并提示（XSS 负向：javascript: 图片源不写入）", () => {
    for (const url of ["http://insecure.example.com/a.png", "javascript:alert(1)"]) {
      const editor = createEditor();
      editorState.current = editor;
      promptAnswer = url;
      const { click, unmount } = renderEditor();

      click("图片");

      expect(editor.calls).toEqual([]);
      expect(alertMock.mock.calls.at(-1)).toEqual(["仅支持 https 图片地址"]);
      unmount();
    }
  });

  it("内容变更时通过 onChange 回传编辑器 HTML", () => {
    const editor = createEditor({ html: "<p>公告正文</p>" });
    editorState.current = editor;
    const onChange = mock((_html: string) => {});
    renderEditor({ onChange });

    React.act(() => {
      capturedOptions?.onUpdate({ editor });
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("<p>公告正文</p>");
  });

  it("卸载时销毁编辑器实例", () => {
    const editor = createEditor();
    editorState.current = editor;
    const { unmount } = renderEditor();

    expect(editor.destroy).not.toHaveBeenCalled();
    unmount();
    expect(editor.destroy).toHaveBeenCalledTimes(1);
  });

  it("扩展装配：heading 限 1-3（对齐 sanitize 白名单）、拒绝 base64 图片、SSR 首帧不渲染", () => {
    renderEditor();

    const options = capturedOptions;
    expect(options).not.toBeNull();
    expect(options?.immediatelyRender).toBe(false);
    expect(options?.extensions[0].options.heading).toEqual({ levels: [1, 2, 3] });
    expect(options?.extensions[1].options.allowBase64).toBe(false);
  });

  it("编辑器输出原始 HTML（不承担净化），服务端 sanitize 后 XSS payload 被剥离", async () => {
    const payload = '<p>正文</p><script>alert(1)</script><img src="https://cdn.example.com/a.png" onerror="alert(2)">';
    const editor = createEditor({ html: payload });
    editorState.current = editor;
    const onChange = mock((_html: string) => {});
    renderEditor({ onChange });

    React.act(() => {
      capturedOptions?.onUpdate({ editor });
    });

    // 编辑器透传原始 HTML（§6.9 客户端禁止重复实现 sanitize）
    const emitted = onChange.mock.calls[0][0];
    expect(emitted).toBe(payload);

    // 服务端 sanitize（入库前第一道防线）剥离 payload
    const { sanitizeRichHtml } = await import("@/lib/sanitize");
    const stored = sanitizeRichHtml(emitted);
    expect(stored).not.toContain("<script");
    expect(stored).not.toContain("onerror");
    expect(stored).toContain("正文");
    expect(stored).toContain("https://cdn.example.com/a.png");
  });
});
