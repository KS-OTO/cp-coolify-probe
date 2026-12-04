/**
 * CSV 导出工具（管理端列表「导出当前页」用）。
 *
 * - 单元格统一转义（逗号/引号/换行），空值渲染为空串；
 * - 输出带 UTF-8 BOM，Excel 直接双击不乱码；
 * - 纯函数，无浏览器 API（下载动作由调用方负责）。
 */

/** 单个单元格转义（RFC 4180：含 `"`/`,`/换行 时整体加引号，内部引号双写） */
function escapeCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/**
 * 二维数据 → CSV 文本（含 UTF-8 BOM）。
 *
 * @param rows - 首行为表头的二维数据
 * @returns 可直接下载的 CSV 文本
 */
export function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  return `\uFEFF${rows.map((row) => row.map(escapeCell).join(",")).join("\r\n")}\r\n`;
}

/**
 * 触发浏览器下载 CSV 文件。
 *
 * @param filename - 下载文件名（调用方负责 `.csv` 后缀）
 * @param csv - {@link toCsv} 产出的文本
 */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
