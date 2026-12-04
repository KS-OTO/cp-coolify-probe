"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";

import {
  authQueryKeys,
  isReauthenticationRequiredError,
  validateStringLength,
} from "@better-auth-ui/core";
import {
  useAuth,
  useAuthPlugin,
  useDeleteUser,
  useListAccounts,
  useSession,
} from "@better-auth-ui/react";
import { cn } from "cn";
import { Eye, EyeOff, TriangleAlert } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { deleteUserPlugin } from "@/lib/auth/delete-user-plugin";

import { isAuthFormFieldInvalid, useAuthForm } from "../auth-form";
import { ReauthenticationAction } from "../reauthentication";

export type DeleteAccountProps = {
  className?: string | undefined;
};

/**
 * Danger-zone card to delete the authenticated account, with a confirmation dialog and toasts.
 */
export function DeleteAccount({ className }: DeleteAccountProps) {
  const { authClient, basePaths, capabilities, localization, viewPaths, navigate } = useAuth();
  const copy = useIntlayer("auth-flows");
  const { locale } = useLocale();

  const { localization: deleteUserLocalization, sendDeleteAccountVerification } =
    useAuthPlugin(deleteUserPlugin);

  const { data: accounts } = useListAccounts(authClient);
  const { data: session } = useSession(authClient);

  const queryClient = useQueryClient();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const hasCredentialAccount = accounts?.some((account) => account.providerId === "credential");
  // 管理员自删服务端恒拒绝；不要在设置页展示注定失败的入口。
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === "admin";
  const needsPassword = !sendDeleteAccountVerification && hasCredentialAccount;
  // A-35/A-71：无邮件确认能力又没有密码账号 → 自助删除必然失败，提交前就说明
  const deletionUnavailable = !sendDeleteAccountVerification && !hasCredentialAccount;

  const deleteUser = useDeleteUser(authClient, {
    meta: { errorPresentation: "inline" },
  });
  const needsReauthentication = isReauthenticationRequiredError(deleteUser.error);

  const form = useAuthForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) => {
      await deleteUser.mutateAsync(
        {
          ...(needsPassword ? { password: value.password } : {}),
          // A-35：官方默认 callbackURL="/"（无 locale、无确认页）——删除完成后
          // 用户落到站点首页，既不知道是否成功，也看不到跨设备说明
          callbackURL: `/${locale}/auth/account-deleted`,
        },
        {
          onSuccess: () => {
            setConfirmOpen(false);
            form.reset();

            if (sendDeleteAccountVerification) {
              toast.success(deleteUserLocalization.deleteUserVerificationSent);
            } else {
              toast.success(deleteUserLocalization.deleteUserSuccess);
              queryClient.removeQueries({ queryKey: authQueryKeys.all });
              navigate({
                to: `${basePaths.auth}/${viewPaths.auth.signIn}`,
                replace: true,
              });
            }
          },
        },
      );
    },
  });

  const handleDialogOpenChange = (open: boolean) => {
    setConfirmOpen(open);
    deleteUser.reset();
    form.reset();
    setIsPasswordVisible(false);
  };

  if (isAdmin) return null;

  return (
    <Card className={cn("border-destructive", className)}>
      <CardContent className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium leading-tight">
            {deleteUserLocalization.deleteAccount}
          </p>

          <p className="text-muted-foreground text-xs mt-0.5">
            {deleteUserLocalization.deleteAccountDescription}
          </p>
        </div>

        <AlertDialog open={confirmOpen} onOpenChange={handleDialogOpenChange}>
          <AlertDialogTrigger
            className={cn(buttonVariants({ variant: "destructive", size: "sm" }))}
            disabled={!accounts}
          >
            {deleteUserLocalization.deleteAccount}
          </AlertDialogTrigger>

          <AlertDialogContent>
            {needsReauthentication ? (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle>{localization.settings.reauthenticationTitle}</AlertDialogTitle>
                </AlertDialogHeader>
                <ReauthenticationAction className="p-0" showTitle={false} />
              </>
            ) : (
              <form.AppForm>
                <form.AuthFormRoot
                  className="flex flex-col gap-6"
                  serverErrorMessage={localization.errors.generic}
                >
                  <AlertDialogHeader>
                    <AlertDialogMedia className="bg-destructive/10 text-destructive dark:bg-destructive/20 dark:text-destructive">
                      <TriangleAlert />
                    </AlertDialogMedia>

                    <AlertDialogTitle>{deleteUserLocalization.deleteAccount}</AlertDialogTitle>

                    <AlertDialogDescription>
                      {deleteUserLocalization.deleteAccountDescription}
                    </AlertDialogDescription>

                    {/* A-34/A-35：说清「下一步发生什么」——确认邮件发往当前邮箱、
                        必须在发起删除的浏览器完成；无确认能力又无密码时直接说明不可自助删除 */}
                    {deletionUnavailable ? (
                      <AlertDialogDescription>
                        {copy["deleteAccount.oauthOnly"]}
                      </AlertDialogDescription>
                    ) : sendDeleteAccountVerification ? (
                      <>
                        <AlertDialogDescription>
                          {copy["deleteAccount.emailHint"].replace(
                            "{{email}}",
                            session?.user.email ?? "",
                          )}
                        </AlertDialogDescription>
                        {!capabilities?.emailDeliveryReady && (
                          <AlertDialogDescription role="status">
                            {copy["verifyEmail.deliveryUnavailable"]}
                          </AlertDialogDescription>
                        )}
                      </>
                    ) : (
                      <AlertDialogDescription>
                        {copy["deleteAccount.passwordRequired"]}
                      </AlertDialogDescription>
                    )}
                  </AlertDialogHeader>

                  {needsPassword && (
                    <form.AppField
                      name="password"
                      validators={{
                        onChange: ({ value }) =>
                          validateStringLength(value, {
                            requiredMessage: localization.auth.fieldRequired,
                          }),
                      }}
                    >
                      {(field) => {
                        const isInvalid = isAuthFormFieldInvalid(field.state.meta);
                        return (
                          <Field data-invalid={isInvalid}>
                            <FieldLabel htmlFor="delete-password">
                              {localization.auth.password}
                            </FieldLabel>

                            <InputGroup>
                              <InputGroupInput
                                id="delete-password"
                                name={field.name}
                                type={isPasswordVisible ? "text" : "password"}
                                autoComplete="current-password"
                                placeholder={localization.auth.passwordPlaceholder}
                                value={field.state.value}
                                onBlur={field.handleBlur}
                                onChange={(event) => field.handleChange(event.target.value)}
                                disabled={deleteUser.isPending}
                                required
                              />

                              <InputGroupAddon align="inline-end">
                                <InputGroupButton
                                  size="icon-xs"
                                  aria-label={
                                    isPasswordVisible
                                      ? localization.auth.hidePassword
                                      : localization.auth.showPassword
                                  }
                                  title={
                                    isPasswordVisible
                                      ? localization.auth.hidePassword
                                      : localization.auth.showPassword
                                  }
                                  onClick={() => {
                                    setIsPasswordVisible((visible) => !visible);
                                  }}
                                >
                                  {isPasswordVisible ? <EyeOff /> : <Eye />}
                                </InputGroupButton>
                              </InputGroupAddon>
                            </InputGroup>

                            <field.AuthFormFieldError />
                          </Field>
                        );
                      }}
                    </form.AppField>
                  )}

                  <form.AuthFormServerError />

                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={deleteUser.isPending}>
                      {localization.settings.cancel}
                    </AlertDialogCancel>

                    <form.AuthFormSubmitButton
                      isPending={deleteUser.isPending}
                      variant="destructive"
                      disabled={deleteUser.isPending}
                    >
                      {deleteUserLocalization.deleteAccount}
                    </form.AuthFormSubmitButton>
                  </AlertDialogFooter>
                </form.AuthFormRoot>
              </form.AppForm>
            )}
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
