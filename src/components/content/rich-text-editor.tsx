"use client";

import { useEffect } from "react";

import { Image as TiptapImage } from "@tiptap/extension-image";
import { Link as TiptapLink } from "@tiptap/extension-link";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";

import {
  Bold,
  Code,
  Heading2,
  Heading3,
  ImageIcon,
  Italic,
  LinkIcon,
  List,
  ListOrdered,
  Quote,
  Redo,
  Strikethrough,
  Undo,
} from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { ToolbarButton } from "@/components/content/rich-text-toolbar";
import { jsonObject } from "@/lib/json";

/** admin-announcements 字典类型（编辑器文案） */
type RichTextDictionary = ReturnType<typeof useIntlayer<"admin-announcements">>;

/** 字典文本取值：字符串键直接取，rich 节点取 `.value`；键缺失回退默认文案（保留空串） */
function dictLabel(
  dict: RichTextDictionary,
  key: Extract<keyof RichTextDictionary, string>,
  fallback: string,
): string {
  const raw = dict[key];
  const value = typeof raw === "string" ? raw : jsonObject(raw)?.value;
  return typeof value === "string" ? value : fallback;
}

/** 链接按钮：提示输入 https URL；空串取消链接，非 https 提示后中止 */
function promptSetLink(editor: Editor, content: RichTextDictionary): void {
  const href = jsonObject(editor.getAttributes("link"))?.href;
  const previousUrl = typeof href === "string" ? href : undefined;
  const url = window.prompt(
    dictLabel(content, "linkPrompt", "链接地址（https://）"),
    previousUrl ?? "",
  );
  if (url === null) return;
  if (url === "") {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    return;
  }
  if (!/^https:\/\//i.test(url)) {
    window.alert(dictLabel(content, "linkHttpsOnly", "仅支持 https 链接"));
    return;
  }
  editor
    .chain()
    .focus()
    .extendMarkRange("link")
    .setLink({ href: url, target: "_blank", rel: "noopener noreferrer" })
    .run();
}

/** 图片按钮：提示输入 https URL；非 https 提示后中止 */
function promptSetImage(editor: Editor, content: RichTextDictionary): void {
  const url = window.prompt(dictLabel(content, "imagePrompt", "图片地址（https://）"));
  if (!url) return;
  if (!/^https:\/\//i.test(url)) {
    window.alert(dictLabel(content, "imageHttpOnly", "仅支持 https 图片地址"));
    return;
  }
  editor.chain().focus().setImage({ src: url }).run();
}

/** 工具栏：行内格式按钮组（加粗/斜体/删除线/标题/列表/引用/代码块） */
function renderFormatButtons(editor: Editor, content: RichTextDictionary) {
  return (
    <>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleBold().run();
        }}
        active={editor.isActive("bold")}
        label={dictLabel(content, "bold", "加粗")}
      >
        <Bold className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleItalic().run();
        }}
        active={editor.isActive("italic")}
        label={dictLabel(content, "italic", "斜体")}
      >
        <Italic className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleStrike().run();
        }}
        active={editor.isActive("strike")}
        label={dictLabel(content, "strikethrough", "删除线")}
      >
        <Strikethrough className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleHeading({ level: 2 }).run();
        }}
        active={editor.isActive("heading", { level: 2 })}
        label={dictLabel(content, "heading2", "二级标题")}
      >
        <Heading2 className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleHeading({ level: 3 }).run();
        }}
        active={editor.isActive("heading", { level: 3 })}
        label={dictLabel(content, "heading3", "三级标题")}
      >
        <Heading3 className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleBulletList().run();
        }}
        active={editor.isActive("bulletList")}
        label={dictLabel(content, "bulletList", "无序列表")}
      >
        <List className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleOrderedList().run();
        }}
        active={editor.isActive("orderedList")}
        label={dictLabel(content, "orderedList", "有序列表")}
      >
        <ListOrdered className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleBlockquote().run();
        }}
        active={editor.isActive("blockquote")}
        label={dictLabel(content, "quote", "引用")}
      >
        <Quote className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().toggleCodeBlock().run();
        }}
        active={editor.isActive("codeBlock")}
        label={dictLabel(content, "code", "代码块")}
      >
        <Code className="size-4" aria-hidden="true" />
      </ToolbarButton>
    </>
  );
}

/** 工具栏：插入/历史按钮组（链接/图片 + 撤销/重做，右对齐） */
function renderInsertButtons(
  editor: Editor,
  content: RichTextDictionary,
  onSetLink: () => void,
  onSetImage: () => void,
) {
  return (
    <div className="ml-auto flex items-center gap-0.5">
      <ToolbarButton
        onClick={onSetLink}
        active={editor.isActive("link")}
        label={dictLabel(content, "link", "链接")}
      >
        <LinkIcon className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton onClick={onSetImage} label={dictLabel(content, "image", "图片")}>
        <ImageIcon className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().undo().run();
        }}
        label={dictLabel(content, "undo", "撤销")}
      >
        <Undo className="size-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          editor.chain().focus().redo().run();
        }}
        label={dictLabel(content, "redo", "重做")}
      >
        <Redo className="size-4" aria-hidden="true" />
      </ToolbarButton>
    </div>
  );
}

/**
 * Tiptap V3 富文本编辑器（公告 rich 形态编辑）。
 *
 * 用户故事：US-07（富文本公告编辑）。
 *
 * - SSR 必需 `immediatelyRender: false`（ADR v0.5.0）
 * - heading 限制 1-3（与 sanitize 白名单一致，防 h4-h6 静默剥离）
 * - 输出原始 HTML 交服务端 sanitize（编辑器不承担净化，§6.9）
 * - 图片仅支持 https URL 插入（MVP 无上传）
 */
export function RichTextEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (html: string) => void;
}) {
  const content = useIntlayer("admin-announcements");

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      TiptapImage.configure({ allowBase64: false }),
      TiptapLink.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
      }),
    ],
    content: value,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class:
          // #132：与 viewer 同源约束——break-words 折行、pre 横向滚动、媒体不超容器
          "prose prose-sm max-w-none break-words min-h-[200px] px-3 py-2 [&_img]:max-w-full [&_video]:max-w-full [&_pre]:overflow-x-auto focus:outline-none dark:prose-invert",
      },
    },
    onUpdate: ({ editor: current }) => {
      onChange(current.getHTML());
    },
  });

  // #122：外部 value 变化（编辑回填）同步进编辑器——useEditor 仅创建时消费 content。
  // 以 getHTML 比对防回环：用户打字触发的 onChange 回写与编辑器内容一致时跳过。
  useEffect(() => {
    if (!editor || typeof value !== "string") return;
    if (value !== editor.getHTML()) {
      editor.commands.setContent(value);
    }
  }, [editor, value]);

  useEffect(() => {
    return () => {
      editor?.destroy();
    };
  }, [editor]);

  if (!editor) return null;

  const setLink = () => promptSetLink(editor, content);
  const setImage = () => promptSetImage(editor, content);

  return (
    <div className="rounded-md border">
      <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/40 p-1">
        {renderFormatButtons(editor, content)}
        {renderInsertButtons(editor, content, setLink, setImage)}
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
