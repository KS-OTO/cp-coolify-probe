import type { NavExtension } from "./contracts";
/**
 * Admin 侧边栏导航扩展注册（边界层真实接线）。
 *
 * 内部仓库：注入「用户规则数据」与防护配置详情隐藏路由；
 * 开源导出面：本文件被占位替换为空注册。
 */
import { policiesNavExtension } from "./internal/policies/nav";
import { ruleDataNavExtension } from "./internal/rule-data/nav";

/** 导航扩展注册点：导出面为空数组（占位替换） */
export const navExtensions: readonly NavExtension[] = [ruleDataNavExtension, policiesNavExtension];
