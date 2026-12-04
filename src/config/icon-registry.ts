/**
 * lucide-react 图标注册表（侧边栏菜单专用）。
 *
 * 路由配置的 `icon` 字段存字符串名，经本注册表映射为组件——
 * 白名单机制防动态组件注入（同 OAuth 图标映射纪律）。
 */
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Bell,
  Database,
  FileText,
  Mail,
  IdCard,
  ImageIcon,
  KeyRound,
  KeySquare,
  LayoutDashboard,
  Link,
  Lock,
  LogIn,
  Megaphone,
  Network,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
} from "lucide-react";

/** 图标名 → lucide 组件 映射表 */
export const iconRegistry: Record<string, LucideIcon> = {
  "layout-dashboard": LayoutDashboard,
  database: Database,
  shield: Shield,
  megaphone: Megaphone,
  image: ImageIcon,
  users: Users,
  "id-card": IdCard,
  "shield-check": ShieldCheck,
  network: Network,
  "scroll-text": ScrollText,
  "log-in": LogIn,
  "file-text": FileText,
  "key-round": KeyRound,
  "key-square": KeySquare,
  mail: Mail,
  bell: Bell,
  settings: Settings,
  activity: Activity,
  "user-round": UserRound,
  "sliders-horizontal": SlidersHorizontal,
  link: Link,
  lock: Lock,
};

/**
 * 按名称解析图标组件。
 *
 * 未知图标名回退 null（菜单项不渲染图标，不阻塞导航）。
 *
 * @param name - lucide 图标名
 * @returns 图标组件或 null
 */
export function resolveIcon(name: string | undefined): LucideIcon | null {
  if (!name) return null;
  return iconRegistry[name] ?? null;
}
