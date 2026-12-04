import type { ComponentPropsWithoutRef, ComponentType, PropsWithChildren, ReactNode } from "react";

import {
  AuthProvider as AuthProviderPrimitive,
  type AuthProviderProps,
} from "@better-auth-ui/react";

import type { UiAuthCapabilities } from "./auth-capabilities";
import { ErrorToaster } from "./error-toaster";

declare module "@better-auth-ui/core" {
  interface AuthConfig {
    /**
     * React component used to render internal navigation links.
     * Typically TanStack Router's `Link` or Next.js's `Link`.
     */
    Link: ComponentType<
      PropsWithChildren<
        { className?: string | undefined; href: string; to?: string } & Pick<
          ComponentPropsWithoutRef<"a">,
          "aria-disabled" | "tabIndex" | "onClick"
        >
      >
    >;
    /**
     * 服务端能力面的客户端镜像（`AuthDataProvider` 注入，唯一来源
     * `getAuthCapabilities()`）。
     *
     * @remarks A-01/A-33/A-41：官方组件（`SignUp`/`DeleteAccount`/`ChangeEmail`/
     * `TwoFactorChallenge`）据此决定跳转落点、是否要求密码、可渲染的第二因子；
     * 客户端**禁止**再读 `process.env` 或自行推导。缺省 `undefined` = 装配方未注入，
     * 消费方按「未就绪」保守处理（不展示假能力，也不制造死路）。
     */
    capabilities?: UiAuthCapabilities;
  }

  /** Widen `AdditionalField.label` to `ReactNode` in the shadcn package. */
  interface AdditionalFieldRegister {
    label: ReactNode;
  }
}

/**
 * Provides an authentication context by rendering an auth provider with the sonner toast handler injected, forwarding remaining configuration and rendering `children` inside it.
 *
 * @param children - React nodes to render inside the authentication provider
 * @returns A React element that renders an authentication provider configured with the provided props and toast handler
 */
export function AuthProvider({ children, ...config }: AuthProviderProps) {
  return (
    <AuthProviderPrimitive {...config}>
      {children}

      <ErrorToaster />
    </AuthProviderPrimitive>
  );
}
