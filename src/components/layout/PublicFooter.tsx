"use client";

import { useIntlayer } from "next-intlayer";

import { currentYear } from "@/lib/current-year";

/**
 * 公共页面底部版权信息栏（shadcn 体系）。
 *
 * 文案由 intlayer 布局字典驱动（layout.footer.copyright，含 {year} 占位符），
 * 语言切换后实时生效；MIT License 为法律性标注，随字典三语保持。
 *
 * @returns 底部栏组件
 */
export default function PublicFooter() {
  const layout = useIntlayer("layout");
  // 版权年份：每次渲染/请求求值（模块级常量会在服务端进程内冻结）
  const copyrightYear = currentYear();

  return (
    <footer className="border-t py-6 text-center">
      <p className="text-sm text-muted-foreground">
        {layout["layout.footer.copyright"].replace("{year}", String(copyrightYear))}
      </p>
    </footer>
  );
}
