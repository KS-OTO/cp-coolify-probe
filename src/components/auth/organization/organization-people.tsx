"use client";

import type { ComponentProps } from "react";

import { cn } from "cn";

import { OrganizationInvitations } from "./organization-invitations";
import { OrganizationMembers } from "./organization-members";

/** Props for the `OrganizationPeople` component. */
export type OrganizationPeopleProps = {
  className?: string | undefined;
};

/**
 * Organization people UI: members table (see `OrganizationMembers`), then org
 * invitations.
 */
export function OrganizationPeople({
  className,
  ...props
}: OrganizationPeopleProps & ComponentProps<"div">) {
  return (
    <div className={cn("flex flex-col gap-4 md:gap-6", className)} {...props}>
      {/* 服务端分页：list-members 默认上限 100，未分页会静默丢失第 101 个成员 */}
      <OrganizationMembers pageSize={20} />
      <OrganizationInvitations />
    </div>
  );
}
