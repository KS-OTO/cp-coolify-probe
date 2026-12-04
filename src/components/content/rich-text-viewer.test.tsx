/// <reference lib="dom" />

/**
 * 用户故事：
 * US-12（富文本公告详情）——访客打开 rich 形态公告时，正文以只读 Tiptap 渲染：
 * 与编辑器同一扩展集（heading 限 1-3、拒绝 base64 图片、链接不劫持点击），
 * `content` prop 变化时同步编辑器内容；编辑器未就绪（SSR 首帧）时不渲染内容。
 * RichTextViewer 接收**服务端已净化** HTML，客户端不重复实现 sanitize（§6.9 第二道防线）。
 * 设计文档：docs/requirements/banner-announcement-management.md §5.3 / §6.9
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

/** 编辑器替身（null = 模拟 SSR 首帧未就绪）；见 createEditor */
interface EditorStub {
  /** setContent 收到的参数序列（内容同步断言用） */
  contents: string[];
  commands: { setContent: (content: string) => void };
}

const editorState: { current: EditorStub | null } = { current: null };

/** useEditor 收到的配置（断言只读装配与扩展集） */
interface EditorOptions {
  extensions: Array<{ options: Record<string, unknown> }>;
  content?: string;
  editable?: boolean;
  immediatelyRender?: boolean;
  editorProps?: { attributes?: { class?: string } };
}

let capturedOptions: EditorOptions | null = null;

mock.module("server-only", () => ({}));

// @tiptap/react 真实实现依赖 ProseMirror 的 contenteditable 渲染（happy-dom 无法模拟），
// 替换为可控替身：useEditor 暴露组件传入的配置，EditorContent 渲染占位节点。
mock.module("@tiptap/react", () => ({
  useEditor: (options: EditorOptions) => {
    capturedOptions = options;
    return editorState.current;
  },
  EditorContent: ({ editor }: { editor: unknown }) => (
    <div data-testid="viewer-content" data-ready={editor ? "1" : "0"} />
  ),
}));

// 动态导入：mock.module 必须在被测模块加载前注册，静态 import 会被 ESM 提升而失效
const { RichTextViewer } = await import("./rich-text-viewer");

/** 编辑器替身：记录 setContent 调用序列 */
function createEditor(): EditorStub {
  const contents: string[] = [];
  return {
    contents,
    commands: {
      setContent: (content: string) => {
        contents.push(content);
      },
    },
  };
}

/** 渲染只读查看器并返回容器 + 重新渲染辅助 */
function renderViewer(initialContent = "<p>公告正文</p>") {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(<RichTextViewer content={initialContent} />);
  });
  return {
    container,
    /** 以新 content 重新渲染同一实例（断言 prop 变化同步） */
    rerender: (content: string) => {
      React.act(() => {
        root.render(<RichTextViewer content={content} />);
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
  editorState.current = createEditor();
  capturedOptions = null;
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("RichTextViewer（US-12 富文本公告只读渲染）", () => {
  it("渲染只读内容节点，并把初始 content 同步进编辑器", () => {
    const editor = editorState.current as EditorStub;
    const { container, unmount } = renderViewer("<p>初始正文</p>");

    const node = container.querySelector('[data-testid="viewer-content"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-ready")).toBe("1");
    // 创建后 effect 以初始 content 同步一次
    expect(editor.contents).toEqual(["<p>初始正文</p>"]);
    unmount();
  });

  it("content prop 变化时重新同步编辑器内容（useEditor 仅在创建时消费 content）", () => {
    const editor = editorState.current as EditorStub;
    const { rerender, unmount } = renderViewer("<p>第一版</p>");

    rerender("<p>第二版</p>");

    expect(editor.contents).toEqual(["<p>第一版</p>", "<p>第二版</p>"]);
    // 内容相同不产生额外同步（依赖数组含 content，相等则 effect 不重跑）
    rerender("<p>第二版</p>");
    expect(editor.contents).toEqual(["<p>第一版</p>", "<p>第二版</p>"]);
    unmount();
  });

  it("编辑器未就绪（SSR 首帧）时不渲染内容节点，且同步调用不抛错", () => {
    editorState.current = null;
    const { container, unmount } = renderViewer();

    expect(container.innerHTML).toBe("");
    expect(container.querySelector('[data-testid="viewer-content"]')).toBeNull();
    unmount();
  });

  it("扩展装配：heading 限 1-3（对齐 sanitize 白名单）、拒绝 base64 图片、只读且 SSR 首帧不渲染", () => {
    const { unmount } = renderViewer();

    const options = capturedOptions;
    expect(options).not.toBeNull();
    expect(options?.editable).toBe(false);
    expect(options?.immediatelyRender).toBe(false);
    expect(options?.extensions[0].options.heading).toEqual({ levels: [1, 2, 3] });
    expect(options?.extensions[1].options.allowBase64).toBe(false);
    expect(options?.extensions[2].options.openOnClick).toBe(false);
    expect(options?.extensions[2].options.autolink).toBe(true);
    expect(options?.editorProps?.attributes?.class).toContain("prose");
    // #132 回归：渲染链必须有溢出约束——长 URL/代码块折行、图片不超容器
    expect(options?.editorProps?.attributes?.class).toContain("break-words");
    expect(options?.editorProps?.attributes?.class).toContain("max-w-full");
    expect(options?.editorProps?.attributes?.class).toContain("[&_pre]:overflow-x-auto");
    unmount();
  });

  it("编辑器由 null 变为就绪时补同步当前 content（首帧不丢内容）", () => {
    editorState.current = null;
    const { container, rerender, unmount } = renderViewer("<p>迟到正文</p>");

    expect(container.innerHTML).toBe("");

    // 编辑器就绪后重渲染：effect 依赖数组命中新 editor，重新同步
    const editor = createEditor();
    editorState.current = editor;
    rerender("<p>迟到正文</p>");

    expect(container.querySelector('[data-testid="viewer-content"]')).not.toBeNull();
    expect(editor.contents).toEqual(["<p>迟到正文</p>"]);
    unmount();
  });
});
