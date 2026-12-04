/**
 * OpenAPI 生成器默认英文响应描述的本地化（管理面与 App 面共用）。
 *
 * 从 `app-response-headers.ts` 拆出：响应头/错误信封策略与文案本地化是两类
 * 独立职责，分离后单文件复杂度保持在门禁内，也便于分别测试。
 */

import { asRecord, jsonObject } from "@/lib/json";

/** 生成器默认的英文成功描述（命中后才本地化） */
const DEFAULT_SUCCESS_DESCRIPTIONS: Readonly<Record<string, true>> = {
  OK: true,
  Created: true,
  "No Content": true,
};

/**
 * 本地化单个操作的 `responses`：仅 2xx/3xx 且描述命中默认英文集合时改写。
 *
 * @param responses - `operation.responses`（任意形态，非对象直接跳过）
 */
function localizeResponses(responses: unknown): void {
  const responseMap = jsonObject(responses);
  if (!responseMap) return;
  for (const [status, response] of Object.entries(responseMap)) {
    if (!/^[23]\d\d$/.test(status)) continue;
    if (!response || typeof response !== "object") continue;
    const raw = jsonObject(response);
    if (!raw) return;
    if (
      typeof raw.description === "string" &&
      Object.hasOwn(DEFAULT_SUCCESS_DESCRIPTIONS, raw.description)
    ) {
      raw.description = "成功";
    }
  }
}

/**
 * 把生成器默认的英文响应描述（`OK` 等）本地化为中文。
 *
 * @param operation - 操作对象（任意形态，非对象直接跳过）
 */
export function localizeSuccessDescriptions(operation: unknown): void {
  if (!operation || typeof operation !== "object") return;
  localizeResponses(asRecord(operation).responses);
}

/**
 * 对整份文档的所有操作本地化成功响应描述（管理面与 App 面共用）。
 *
 * @param doc - OpenAPI 文档（原地修改）
 */
export function localizeSpecSuccessDescriptions(doc: unknown): void {
  if (!doc || typeof doc !== "object") return;
  const paths = jsonObject(jsonObject(doc)?.paths) ?? {};
  for (const pathItem of Object.values(paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;
    const operations = jsonObject(pathItem);
    if (!operations) continue;
    for (const operation of Object.values(operations)) {
      localizeSuccessDescriptions(operation);
    }
  }
}
