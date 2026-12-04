"use client";

import { useEffect } from "react";

import { Image as TiptapImage } from "@tiptap/extension-image";
import { Link as TiptapLink } from "@tiptap/extension-link";
import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";

/**
 * 富文本只读渲染（公告 rich 形态展示）。
 *
 * 用户故事：US-12（富文本公告详情）。
 *
 * - 接收服务端已净化 HTML（双保险第一道在入库前，本组件不再 sanitize，§6.9）
 * - Tiptap 只读（editable=false）+ 与编辑器同一扩展集，样式一致
 */
export function RichTextViewer({ content }: { content: string }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      TiptapImage.configure({ allowBase64: false }),
      TiptapLink.configure({ openOnClick: false, autolink: true }),
    ],
    content,
    editable: false,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class:
          // #132：break-words 折行长 URL/单词，pre 横向滚动，img/video 不超容器
          "prose prose-sm max-w-none break-words [&_img]:max-w-full [&_video]:max-w-full [&_pre]:overflow-x-auto focus:outline-none dark:prose-invert",
      },
    },
  });

  // content prop 变化时同步编辑器内容（OCR medium：useEditor 仅在创建时消费 content）
  useEffect(() => {
    editor?.commands.setContent(content);
  }, [editor, content]);

  if (!editor) return null;
  return <EditorContent editor={editor} />;
}
