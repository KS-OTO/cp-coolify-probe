"use client";

/**
 * Banner 表单 Sheet（新增 / 编辑共用）。
 *
 * 用户故事：US-02/18（运营位 / 双媒体 / 跳转四型 / 消费范围）。
 *
 * Sheet 外壳、标题字段、消费范围 / 消费窗口 / 启停字段组复用内容公共层
 * `@/components/content/admin-content-atoms`；本文件只保留 Banner 专属差异：
 * 运营位选择与提示、双媒体、跳转类型与跳转值、排序权重。
 */

import { useState } from "react";

import { useIntlayer } from "next-intlayer";

import {
  EMPTY_BANNER_FORM,
  bannerItemToForm,
  defaultEndsAtValue,
  type BannerForm,
} from "@/app/[locale]/admin/content/banners/banner-form-model";
import {
  ContentFormSheet,
  ContentTitleField,
  ContentVisibilityFields,
  useContentFormSave,
  type RoleOption,
} from "@/components/content/admin-content-atoms";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { asEnum } from "@/db/rows";

import { saveBannerForm } from "./banner-form-actions";
import { checkBannerImageUrl } from "./image-url";

/** Banner 列表行（与服务端 DTO 对齐） */
export interface BannerItem {
  id: string;
  title: string;
  imageUrl: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  linkType: "none" | "url" | "internal" | "announcement";
  linkValue: string | null;
  linkTarget: "_self" | "_blank";
  placement: { code: string; width: number; height: number; mediaModes: "image" | "image_video" };
  placementId: string;
  channels: string[];
  visibleToRoles: string[] | null;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: "inactive" | "upcoming" | "active" | "expired";
  createdAt: string;
}

/** 运营位下拉项 */
export interface PlacementOption {
  id: string;
  code: string;
  name: string;
  channel: string;
  width: number;
  height: number;
  mediaModes: "image" | "image_video";
  isActive: boolean;
}

/** 公告下拉项 */
export interface AnnouncementOption {
  id: string;
  title: string;
}

/** 运营位展示名（字典 key 取 code） */
function placementLabel(item: PlacementOption | undefined): string {
  if (!item) return "";
  return `${item.code} (${item.width}×${item.height})`;
}

/** Banner 表单字段区块共用属性 */
interface BannerFormFields {
  form: BannerForm;
  /** 表单回写（字段变更后整体替换） */
  setForm: (next: BannerForm) => void;
}

/** 含运营位的字段区块属性 */
interface BannerPlacementFields extends BannerFormFields {
  placements: PlacementOption[];
}

/** 含公告选项的字段区块属性 */
interface BannerLinkFields extends BannerFormFields {
  announcementOptions: AnnouncementOption[];
}

/** 含可消费角色的字段区块属性 */
interface BannerScopeFields extends BannerFormFields {
  roleOptions: RoleOption[];
}

/** 标题 / 运营位 / 静态图区块 */
function BannerFieldsBasic({ form, setForm, placements }: BannerPlacementFields) {
  const content = useIntlayer("admin-banners");
  return (
    <>
      <ContentTitleField
        id="banner-title"
        label={content.formTitle}
        value={form.title}
        onValueChange={(title) => setForm({ ...form, title })}
      />
      <BannerFieldsPlacement form={form} setForm={setForm} placements={placements} />
      <BannerImageUrlField form={form} setForm={setForm} />
    </>
  );
}

/** 静态图地址输入：格式校验 + 预览可达性提示（P2-14） */
function BannerImageUrlField({ form, setForm }: BannerFormFields) {
  const content = useIntlayer("admin-banners");
  const [previewBroken, setPreviewBroken] = useState(false);
  const state = checkBannerImageUrl(form.imageUrl);
  return (
    <div className="space-y-1.5">
      <Label htmlFor="banner-image">{content.formImageUrl} *</Label>
      <Input
        id="banner-image"
        value={form.imageUrl}
        aria-invalid={state === "invalid"}
        aria-describedby="banner-image-hint"
        onChange={(e) => {
          setPreviewBroken(false);
          setForm({ ...form, imageUrl: e.target.value });
        }}
        placeholder="https://"
      />
      <p id="banner-image-hint" className="text-xs text-muted-foreground">
        {content.formImageUrlHint}
      </p>
      {state === "invalid" && (
        <p role="alert" className="text-xs text-destructive">
          {content.formImageUrlInvalid}
        </p>
      )}
      {state === "ok" && previewBroken && (
        <p role="alert" className="text-xs text-destructive">
          {content.formImageUrlLoadFailed}
        </p>
      )}
      {state === "ok" && !previewBroken && (
        // eslint-disable-next-line @next/next/no-img-element -- 预览图为用户运行时输入的任意外部 https 主机，next/image 需静态 remotePatterns 白名单，无法覆盖任意域名（CSP img-src https: 已放行）
        <img
          src={form.imageUrl}
          alt=""
          width={320}
          height={80}
          onError={() => setPreviewBroken(true)}
          className="mt-1 h-20 w-auto rounded object-cover"
        />
      )}
    </div>
  );
}

/** 运营位尺寸与媒体模式提示 */
function BannerPlacementHint({ placement }: { placement: PlacementOption }) {
  const placementsContent = useIntlayer("placements");
  return (
    <p className="text-xs text-muted-foreground">
      {(placementsContent.sizeHint?.value ?? "")
        .replace("{width}", String(placement.width))
        .replace("{height}", String(placement.height))}
      {" · "}
      {(placementsContent.mediaHint?.value ?? "").replace(
        "{mode}",
        placement.mediaModes === "image"
          ? (placementsContent.mediaImage?.value ?? "")
          : (placementsContent.mediaImageVideo?.value ?? ""),
      )}
    </p>
  );
}

/** 选择运营位后渠道自动收敛为运营位渠道（可手动扩展） */
function applyPlacementSelection(
  form: BannerForm,
  placementId: string,
  placements: PlacementOption[],
): BannerForm {
  const selected = placements.find((p) => p.id === placementId);
  const nextChannels = selected
    ? [asEnum(selected.channel, ["web", "api"] as const, "web")]
    : form.scope.channels;
  return { ...form, placementId, scope: { ...form.scope, channels: nextChannels } };
}

/** 运营位选择器区块（含尺寸与媒体模式提示） */
function BannerFieldsPlacement({ form, setForm, placements }: BannerPlacementFields) {
  const content = useIntlayer("admin-banners");
  const placement = placements.find((p) => p.id === form.placementId);

  return (
    <div className="space-y-1.5">
      <Label>{content.formPlacement} *</Label>
      <Select
        value={form.placementId}
        onValueChange={(v) => setForm(applyPlacementSelection(form, v, placements))}
      >
        <SelectTrigger>
          <SelectValue placeholder={String(content.formPlacement)} />
        </SelectTrigger>
        <SelectContent>
          {placements.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              {placementLabel(placements.find((p) => p.id === item.id))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {placement && <BannerPlacementHint placement={placement} />}
    </div>
  );
}

/** 动态媒体区块 */
function BannerFieldsMedia({ form, setForm }: BannerFormFields) {
  const content = useIntlayer("admin-banners");
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="space-y-1.5">
        <Label htmlFor="banner-media">{content.formMediaUrl}</Label>
        <Input
          id="banner-media"
          value={form.mediaUrl}
          onChange={(e) => setForm({ ...form, mediaUrl: e.target.value })}
          placeholder="https://"
        />
      </div>
      <div className="space-y-1.5">
        <Label>{content.formMediaType}</Label>
        <Select
          value={form.mediaType}
          onValueChange={(v) =>
            setForm({ ...form, mediaType: asEnum(v, ["image", "video", ""] as const, "") })
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="—" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="image">{content.mediaTypeImage}</SelectItem>
            <SelectItem value="video">{content.mediaTypeVideo}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

/** 跳转区块（类型 / 打开方式） */
function BannerFieldsLink({ form, setForm, announcementOptions }: BannerLinkFields) {
  const content = useIntlayer("admin-banners");
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>{content.formLinkType}</Label>
          <Select
            value={form.linkType}
            onValueChange={(v) =>
              setForm({
                ...form,
                linkType: asEnum(v, ["none", "url", "internal", "announcement"] as const, "none"),
              })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{content.linkTypeNone}</SelectItem>
              <SelectItem value="url">{content.linkTypeUrl}</SelectItem>
              <SelectItem value="internal">{content.linkTypeInternal}</SelectItem>
              <SelectItem value="announcement">{content.linkTypeAnnouncement}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {form.linkType === "url" && (
          <div className="space-y-1.5">
            <Label>{content.formLinkTarget}</Label>
            <Select
              value={form.linkTarget}
              onValueChange={(v) =>
                setForm({ ...form, linkTarget: asEnum(v, ["_self", "_blank"] as const, "_self") })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_self">{content.linkTargetSelf}</SelectItem>
                <SelectItem value="_blank">{content.linkTargetBlank}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {form.linkType !== "none" && (
        <BannerFieldsLinkValue
          form={form}
          setForm={setForm}
          announcementOptions={announcementOptions}
        />
      )}
    </>
  );
}

/** 跳转值区块（URL/路径/公告选择） */
function BannerFieldsLinkValue({ form, setForm, announcementOptions }: BannerLinkFields) {
  const content = useIntlayer("admin-banners");
  return (
    <div className="space-y-1.5">
      <Label htmlFor="banner-link">{content.formLinkValue}</Label>
      {form.linkType === "announcement" ? (
        <Select value={form.linkValue} onValueChange={(v) => setForm({ ...form, linkValue: v })}>
          <SelectTrigger>
            <SelectValue placeholder={String(content.selectAnnouncement)} />
          </SelectTrigger>
          <SelectContent>
            {announcementOptions.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          id="banner-link"
          value={form.linkValue}
          onChange={(e) => setForm({ ...form, linkValue: e.target.value })}
          placeholder={form.linkType === "internal" ? "/announcements" : "https://"}
        />
      )}
    </div>
  );
}

/** 排序 / 消费范围 / 时间窗 / 启停区块 */
function BannerFieldsScope({ form, setForm, roleOptions }: BannerScopeFields) {
  const content = useIntlayer("admin-banners");
  return (
    <>
      <div className="space-y-1.5">
        <Label>{content.formSortOrder}</Label>
        <Input
          type="number"
          value={form.sortOrder}
          min={0}
          max={9999}
          onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })}
        />
      </div>
      <ContentVisibilityFields
        idPrefix="banner"
        value={form}
        onValueChange={(patch) => setForm({ ...form, ...patch })}
        roleOptions={roleOptions}
        scopeLabels={content}
        windowLabels={{
          start: content.formStartsAt,
          end: content.formEndsAt,
          hint: content.formWindowHint,
        }}
        activeLabel={content.formIsActive}
      />
    </>
  );
}

/** Banner 表单 Sheet 属性 */
interface BannerFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: BannerItem | null;
  placements: PlacementOption[];
  announcementOptions: AnnouncementOption[];
  roleOptions: RoleOption[];
  onSaved: () => void;
}

/**
 * Banner 表单 Sheet（新增 / 编辑共用）。用户故事：US-02/18（运营位 / 双媒体 / 跳转四型 / 消费范围）。
 */
export function BannerFormSheet({
  open,
  onOpenChange,
  editing,
  placements,
  announcementOptions,
  roleOptions,
  onSaved,
}: BannerFormSheetProps) {
  const content = useIntlayer("admin-banners");
  const { saving, save } = useContentFormSave();
  const [form, setForm] = useState<BannerForm>(() =>
    editing
      ? bannerItemToForm(editing)
      : // #2 体验审查：新增默认结束时间为未来 14 天 00:00（本地）
        { ...EMPTY_BANNER_FORM, endsAt: defaultEndsAtValue() },
  );

  return (
    <ContentFormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? content.edit : content.add}
      description={content.description}
      saving={saving}
      contentClassName="w-full sm:max-w-xl"
      onSave={() => void save(() => saveBannerForm(form, editing, onSaved, onOpenChange, content))}
    >
      <BannerFieldsBasic form={form} setForm={setForm} placements={placements} />
      <BannerFieldsMedia form={form} setForm={setForm} />
      <BannerFieldsLink form={form} setForm={setForm} announcementOptions={announcementOptions} />
      <BannerFieldsScope form={form} setForm={setForm} roleOptions={roleOptions} />
    </ContentFormSheet>
  );
}
