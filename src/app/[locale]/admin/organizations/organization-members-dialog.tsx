"use client";

import { Loader2 } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import type { OrganizationInvitationItem, OrganizationMemberItem } from "@/actions/organizations";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { OrganizationAdminInvitationsSection } from "./organization-admin-invitations-section";
import { OrganizationAdminMembersSection } from "./organization-admin-members-section";

/** 面板数据（由父页面在「成员」按钮点击事件中取数并下发） */
export type OrganizationPanelData = {
  orgId: string;
  members: OrganizationMemberItem[];
  invitations: OrganizationInvitationItem[];
};

/**
 * 成员 / 邀请分面（Tabs）：两区各自承载表格与表单，切换时才挂载。
 *
 * @param props - 组织 ID、面板数据与变更后回读回调
 * @returns Tabs 元素
 */
function OrganizationPanelTabs({
  organizationId,
  data,
  onChanged,
}: {
  organizationId: string;
  data: OrganizationPanelData;
  onChanged: () => void;
}) {
  const content = useIntlayer("admin-organizations");
  return (
    <Tabs defaultValue="members" className="gap-4">
      <TabsList className="w-full max-w-sm">
        <TabsTrigger value="members" className="gap-2">
          {content.tabMembers}
          <Badge variant="secondary">{data.members.length}</Badge>
        </TabsTrigger>
        <TabsTrigger value="invitations" className="gap-2">
          {content.tabInvitations}
          <Badge variant="secondary">{data.invitations.length}</Badge>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="members">
        <OrganizationAdminMembersSection
          organizationId={organizationId}
          members={data.members}
          onChanged={onChanged}
        />
      </TabsContent>
      <TabsContent value="invitations">
        <OrganizationAdminInvitationsSection
          organizationId={organizationId}
          invitations={data.invitations}
          onChanged={onChanged}
        />
      </TabsContent>
    </Tabs>
  );
}

/**
 * 管理端「组织详情」面板外壳（A-19 / A-31）。
 *
 * 纯展示壳：数据由父页面在事件（点击「成员」）中取好下发，写成功后经
 * `onChanged` 让父页面重新取数——本组件不含 effect、不含数据访问，也不做本地
 * 乐观改。所有写经 oRPC `organizations.*` 落到 better-auth 官方 organization
 * 端点，管理端跨租户身份经 DAL 的一次性 impersonation 桥
 * （`src/data/organizations-official-api.ts`）。
 *
 * 布局：`sm:max-w-4xl` 宽面板 + 「成员 / 邀请」Tabs 分面；成员区与邀请区各自
 * 承载表格、空态与表单，避免两套表单在同一垂直流里互相挤压。
 *
 * @param props - 开关、目标组织、面板数据与回调
 * @returns 组织详情对话框
 */
export function OrganizationMembersDialog({
  open,
  organization,
  data,
  loading,
  onOpenChange,
  onChanged,
}: {
  open: boolean;
  organization: { id: string; name: string } | null;
  /** 已取到的成员/邀请（未取到时为 null，显示加载态） */
  data: OrganizationPanelData | null;
  loading: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const content = useIntlayer("admin-organizations");
  const organizationId = data?.orgId ?? organization?.id ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{content.membersTitle}</DialogTitle>
          <DialogDescription>
            {organization?.name ?? null}
            {organization ? " · " : null}
            {content.membersSubtitle}
          </DialogDescription>
        </DialogHeader>

        {loading || !data ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
            {content.loading}
          </p>
        ) : (
          <OrganizationPanelTabs
            organizationId={organizationId}
            data={data}
            onChanged={onChanged}
          />
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {content.close}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
