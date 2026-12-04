/**
 * cn 兼容出口（shadcn 生态基础）。
 *
 * cn 迁移（issue #63 / 技术栈更新 § 十八）：class 合并能力由 npm 包 `cn`
 * 提供（clsx + tailwind-merge 的官方 drop-in 替代）；本文件保留为一行转发，
 * 供既有相对路径引用与测试加载校验使用。
 */

export { cn } from "cn";
