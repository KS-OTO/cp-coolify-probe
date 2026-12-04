"use client";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TabsContent } from "@/components/ui/tabs";
import {
  emailScenarioTriggerState,
  requiredEmailTemplateVariables,
  type EmailScenarioKey,
  type EmailScenarioTriggerState,
} from "@/lib/email/domain";

import { LogPanel, type LogRow, type LogStatusFilter } from "./log-panel";
import type { EmailContent } from "./smtp-fields";

export type { LogRow, LogStatusFilter };

export interface TemplateRow {
  id: string;
  scenario: EmailScenarioKey;
  name: string;
  component: string;
  subjectZhCn: string;
  subjectZhHk: string;
  subjectEn: string;
}

export interface ScenarioRow {
  scenario: {
    scenarioKey: EmailScenarioKey;
    name: string;
    enabled: boolean;
    activeTemplateId: string;
  };
  activeTemplate: TemplateRow;
}

interface CatalogTabsProps {
  content: EmailContent;
  scenarios: ScenarioRow[];
  templates: TemplateRow[];
  logs: LogRow[];
  logsTotal: number;
  providers: Array<{ id: string; name: string }>;
  logsStatus: LogStatusFilter;
  busy: string | null;
  /** 默认邮件语言（收件人偏好缺失时的模板语言） */
  defaultLocale: string;
  /** 失败日志的引导入口：跳转 SMTP 服务页 */
  onGoToProviders: () => void;
  onUpdateScenario: (
    row: ScenarioRow,
    update: { enabled?: boolean; activeTemplateId?: string },
  ) => void;
  onUpdateDefaultLocale: (locale: string) => void;
}

interface ScenarioRowViewProps {
  props: CatalogTabsProps;
  row: ScenarioRow;
}

/** 徽标样式：ready 实心、pending-server 次要、no-trigger 描边。 */
function triggerBadgeVariant(
  state: EmailScenarioTriggerState,
): "default" | "secondary" | "outline" {
  if (state === "ready") return "default";
  return state === "pending-server" ? "secondary" : "outline";
}

/** 触发源可用性说明（三语文案取自 admin-email 字典）。 */
function triggerDescription(content: EmailContent, state: EmailScenarioTriggerState): string {
  if (state === "ready") return content.triggerAutoDescription;
  return state === "pending-server"
    ? content.triggerPendingServerDescription
    : content.triggerNoTriggerDescription;
}

function ScenarioTableRow({ props, row }: ScenarioRowViewProps) {
  const { content, templates, busy, onUpdateScenario } = props;
  const state = emailScenarioTriggerState[row.scenario.scenarioKey];
  const candidates = templates.filter((template) => template.scenario === row.scenario.scenarioKey);
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{row.scenario.name}</div>
        <div className="text-xs text-muted-foreground">{row.scenario.scenarioKey}</div>
      </TableCell>
      <TableCell>
        <Select
          value={row.scenario.activeTemplateId}
          disabled={busy !== null || state !== "ready"}
          onValueChange={(value) => onUpdateScenario(row, { activeTemplateId: value })}
        >
          <SelectTrigger aria-label={content.activeTemplate.value}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {candidates.map((template) => (
                <SelectItem key={template.id} value={template.id}>
                  {template.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <div className="mt-1 text-xs text-muted-foreground">{row.activeTemplate.subjectZhCn}</div>
      </TableCell>
      <TableCell>
        <div className="flex flex-col items-start gap-1">
          <Badge variant={triggerBadgeVariant(state)}>
            {state === "ready"
              ? content.supported
              : state === "pending-server"
                ? content.triggerPendingServer
                : content.triggerNoTrigger}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {triggerDescription(content, state)}
          </span>
        </div>
      </TableCell>
      <TableCell>
        <Switch
          aria-label={content.status.value}
          checked={row.scenario.enabled}
          disabled={busy !== null || state !== "ready"}
          onCheckedChange={(enabled) => onUpdateScenario(row, { enabled })}
        />
      </TableCell>
    </TableRow>
  );
}

function ScenarioTab(props: CatalogTabsProps) {
  const { content, scenarios } = props;
  return (
    <TabsContent value="scenarios">
      <Card>
        <CardHeader>
          <CardTitle>{content.scenarios}</CardTitle>
          <CardDescription>{content.scenariosDescription}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{content.scenario}</TableHead>
                <TableHead>{content.activeTemplate}</TableHead>
                <TableHead>{content.trigger}</TableHead>
                <TableHead>{content.status}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scenarios.map((row) => (
                <ScenarioTableRow key={row.scenario.scenarioKey} props={props} row={row} />
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </TabsContent>
  );
}

function DefaultLocaleField({
  content,
  defaultLocale,
  busy,
  onUpdateDefaultLocale,
}: Pick<CatalogTabsProps, "content" | "defaultLocale" | "busy" | "onUpdateDefaultLocale">) {
  const labels: Record<string, string> = {
    "zh-CN": content.emailLocaleZhCn,
    "zh-HK": content.emailLocaleZhHk,
    en: content.emailLocaleEn,
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.defaultEmailLocaleTitle}</CardTitle>
        <CardDescription>{content.defaultEmailLocaleDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <Select
          value={defaultLocale}
          disabled={busy !== null}
          onValueChange={onUpdateDefaultLocale}
        >
          <SelectTrigger aria-label={content.defaultEmailLocaleTitle.value} className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {Object.entries(labels).map(([locale, label]) => (
                <SelectItem key={locale} value={locale}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

function TemplateTab(props: CatalogTabsProps) {
  const { content, templates } = props;
  return (
    <TabsContent value="templates" className="flex flex-col gap-4">
      <DefaultLocaleField {...props} />
      <Card>
        <CardHeader>
          <CardTitle>{content.templates}</CardTitle>
          <CardDescription>{content.templatesDescription}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {templates.map((template) => (
            <Card key={template.id}>
              <CardHeader>
                <CardTitle>{template.name}</CardTitle>
                <CardDescription>{template.component}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-1 text-sm">
                <Badge variant="outline" className="mb-1 w-fit">
                  {template.scenario}
                </Badge>
                <span>{template.subjectZhCn}</span>
                <span>{template.subjectZhHk}</span>
                <span>{template.subjectEn}</span>
                <span className="text-xs text-muted-foreground">
                  {requiredEmailTemplateVariables[template.scenario].join(", ")}
                </span>
              </CardContent>
            </Card>
          ))}
        </CardContent>
      </Card>
    </TabsContent>
  );
}

function LogTab(
  props: Pick<
    CatalogTabsProps,
    "content" | "logs" | "logsTotal" | "providers" | "scenarios" | "logsStatus" | "onGoToProviders"
  >,
) {
  return (
    <TabsContent value="logs">
      <LogPanel
        key={props.logsStatus}
        content={props.content}
        initialLogs={props.logs}
        initialTotal={props.logsTotal}
        initialStatus={props.logsStatus}
        scenarios={props.scenarios}
        providers={props.providers}
        onGoToProviders={props.onGoToProviders}
      />
    </TabsContent>
  );
}

/** 场景、模板与脱敏投递日志视图。 */
export function CatalogTabs(props: CatalogTabsProps) {
  return (
    <>
      <ScenarioTab {...props} />
      <TemplateTab {...props} />
      <LogTab
        content={props.content}
        logs={props.logs}
        logsTotal={props.logsTotal}
        providers={props.providers}
        logsStatus={props.logsStatus}
        scenarios={props.scenarios}
        onGoToProviders={props.onGoToProviders}
      />
    </>
  );
}
