import {
  type AuthPlugin,
  type AuthPluginLocalizationResolver,
  type AuthView,
  createAuthPlugin,
} from "@better-auth-ui/core";
import {
  phoneNumberPlugin as corePhoneNumberPlugin,
  type PhoneNumberPluginOptions,
} from "@better-auth-ui/core/plugins/phone-number";
import { useAuthPlugin } from "@better-auth-ui/react";
import type { AuthPluginFactory, AuthPluginViews } from "@better-auth-ui/react";

import { ChangePhoneNumber } from "@/components/auth/phone-number/change-phone-number";
import { ForgotPhoneNumberPassword } from "@/components/auth/phone-number/forgot-phone-number-password";
import { PhoneNumber } from "@/components/auth/phone-number/phone-number";
import { PhoneNumberButton } from "@/components/auth/phone-number/phone-number-button";
import { ResetPhoneNumberPassword } from "@/components/auth/phone-number/reset-phone-number-password";
import type { AuthViewProps, SettingsViewProps } from "@/lib/auth/auth-plugin";
import { contractInput } from "@/lib/contract/input";

/** 官方 core phoneNumber UI 实例形状（显式声明以避免条件推断退化为约束类型）。 */
type CorePhoneNumberPlugin = ReturnType<typeof corePhoneNumberPlugin>;

/** 本项目 shadcn 版 phoneNumber UI 插件实例。 */
export type PhoneNumberAuthPlugin = CorePhoneNumberPlugin & {
  authButtons?: Array<React.ComponentType<{ view?: AuthView }>>;
  views?: AuthPluginViews<AuthViewProps, SettingsViewProps>;
  accountCards?: Array<React.ComponentType<Record<string, never>>>;
  _localizationResolver?: AuthPluginLocalizationResolver;
};

/**
 * better-auth-ui phone-number 插件（shadcn 适配层）。
 *
 * @param options - 官方选项（登录/密码登录/找回密码/改绑开关等）
 * @returns UI 插件实例
 */
export const phoneNumberPlugin = createAuthPlugin(
  corePhoneNumberPlugin.id,
  (options: PhoneNumberPluginOptions = {}): Omit<AuthPlugin, "id"> & object => {
    const plugin = corePhoneNumberPlugin(options);
    const hasSignIn = plugin.signIn || plugin.passwordSignIn;
    return contractInput<Omit<AuthPlugin, "id"> & object>({
      ...plugin,
      authButtons: hasSignIn ? [PhoneNumberButton] : [],
      views: {
        auth: {
          ...(hasSignIn && { phoneNumber: PhoneNumber }),
          ...(plugin.passwordReset && {
            phoneNumberForgotPassword: ForgotPhoneNumberPassword,
            phoneNumberResetPassword: ResetPhoneNumberPassword,
          }),
        },
      },
      ...(hasSignIn && {
        fallbackViews: { auth: { signIn: PhoneNumber } },
      }),
      accountCards: plugin.changePhoneNumber ? [ChangePhoneNumber] : [],
    });
  },
);

/**
 * 读取 phoneNumber 插件实例（带完整字段类型）。
 *
 * @returns 归一后的插件实例（adapter/countries/localization/开关）
 */
export function usePhoneNumberPlugin(): PhoneNumberAuthPlugin {
  return contractInput<PhoneNumberAuthPlugin>(
    useAuthPlugin(contractInput<AuthPluginFactory>(phoneNumberPlugin)),
  );
}
