"use client";

/**
 * 向导文案装配：把 Intlayer 字典收敛成校验消息与步骤标题。
 *
 * Intlayer 节点是 String 对象，zod 只认字符串字面量，需显式转原始字符串。
 */
import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import type { WizardStepMessages } from "./oauth-provider-form";

export interface WizardCopy {
  /** 各步校验错误文案 */
  messages: WizardStepMessages;
  /** 四步标题 */
  stepTitles: ReactNode[];
}

/** 读取向导所需的本地化文案。 */
export function useWizardCopy(): WizardCopy {
  const content = useIntlayer("admin-oauth-providers");
  const shared = useIntlayer("admin-pages");
  return {
    messages: {
      providerIdRequired: String(shared["admin-pages.providerIdRequired"]),
      providerNameRequired: String(shared["admin-pages.providerNameRequired"]),
      clientIdRequired: String(shared["admin-pages.clientIdRequired"]),
      discoveryUrlRequired: String(shared["admin-pages.discoveryUrlRequired"]),
      authorizationUrlRequired: String(shared["admin-pages.authorizationUrlRequired"]),
      tokenUrlRequired: String(shared["admin-pages.tokenUrlRequired"]),
      urlSchemeInvalid: String(shared["admin-pages.urlSchemeInvalid"]),
      defaultLocalRoleRequired: String(content.formDefaultLocalRoleRequired),
      uniqueFieldsRequired: String(content.formUniqueFieldsRequired),
    },
    stepTitles: [
      content.stepBasic,
      content.stepCredentials,
      content.stepMapping,
      content.stepReview,
    ],
  };
}
