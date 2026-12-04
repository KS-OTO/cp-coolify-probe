"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { asEnum } from "@/db/rows";

import type { LogFilters } from "./log-panel-utils";
import type { EmailContent } from "./smtp-fields";

interface FilterSelectProps {
  label: string;
  value: string;
  width: string;
  onChange: (value: string) => void;
  children: ReactNode;
}

function FilterSelect({ label, value, width, onChange, children }: FilterSelectProps) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={width} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>{children}</SelectGroup>
      </SelectContent>
    </Select>
  );
}

interface LogFilterBarProps {
  content: EmailContent;
  filters: LogFilters;
  scenarios: Array<{ scenario: { scenarioKey: string; name: string } }>;
  providers: Array<{ id: string; name: string }>;
  loading: boolean;
  lastUpdatedAt: Date | null;
  onPatch: (update: Partial<LogFilters>) => void;
  onKeywordChange: (keyword: string) => void;
  onSearch: () => void;
  onRefresh: () => void;
  formatTime: (value: Date) => string;
}

interface KeywordSearchProps {
  content: EmailContent;
  keyword: string;
  loading: boolean;
  lastUpdatedAt: Date | null;
  onKeywordChange: (keyword: string) => void;
  onSearch: () => void;
  onRefresh: () => void;
  formatTime: (value: Date) => string;
}

function KeywordSearch(props: KeywordSearchProps) {
  const {
    content,
    keyword,
    loading,
    lastUpdatedAt,
    onKeywordChange,
    onSearch,
    onRefresh,
    formatTime,
  } = props;
  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch();
        }}
      >
        <Input
          className="w-56"
          value={keyword}
          placeholder={String(content.keywordPlaceholder)}
          aria-label={String(content.keywordPlaceholder)}
          onChange={(event) => onKeywordChange(event.target.value)}
        />
        <Button type="submit" variant="outline" disabled={loading}>
          {content.search}
        </Button>
      </form>
      <Button type="button" variant="outline" disabled={loading} onClick={onRefresh}>
        {content.refresh}
      </Button>
      {lastUpdatedAt ? (
        <span className="text-xs text-muted-foreground">
          {String(content.lastUpdated).replace("{time}", formatTime(lastUpdatedAt))}
        </span>
      ) : null}
    </>
  );
}

/** 投递日志筛选条：状态/场景/Provider/关键词与刷新。 */
export function LogFilterBar(props: LogFilterBarProps) {
  const { content, filters, scenarios, providers, loading, onPatch } = props;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <FilterSelect
        label={String(content.filterByStatus)}
        value={filters.status}
        width="w-40"
        onChange={(value) =>
          onPatch({
            status: asEnum(
              value,
              ["all", "attention", "pending", "processing", "accepted", "failed", "dead"] as const,
              "all",
            ),
          })
        }
      >
        <SelectItem value="all">{content.allStatuses}</SelectItem>
        <SelectItem value="attention">{content.statusAttention}</SelectItem>
        <SelectItem value="pending">{content.statusQueued}</SelectItem>
        <SelectItem value="processing">{content.statusProcessing}</SelectItem>
        <SelectItem value="accepted">{content.statusAccepted}</SelectItem>
        <SelectItem value="failed">{content.statusFailed}</SelectItem>
        <SelectItem value="dead">{content.statusDead}</SelectItem>
      </FilterSelect>
      <FilterSelect
        label={String(content.scenario)}
        value={filters.scenario}
        width="w-48"
        onChange={(value) => onPatch({ scenario: value })}
      >
        <SelectItem value="all">{content.allScenarios}</SelectItem>
        {scenarios.map((row) => (
          <SelectItem key={row.scenario.scenarioKey} value={row.scenario.scenarioKey}>
            {row.scenario.name}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        label={String(content.colProvider)}
        value={filters.providerId}
        width="w-44"
        onChange={(value) => onPatch({ providerId: value })}
      >
        <SelectItem value="all">{content.allProviders}</SelectItem>
        <SelectItem value="none">{content.providerNone}</SelectItem>
        {providers.map((provider) => (
          <SelectItem key={provider.id} value={provider.id}>
            {provider.name}
          </SelectItem>
        ))}
      </FilterSelect>
      <KeywordSearch
        content={content}
        keyword={filters.keyword}
        loading={loading}
        lastUpdatedAt={props.lastUpdatedAt}
        onKeywordChange={props.onKeywordChange}
        onSearch={props.onSearch}
        onRefresh={props.onRefresh}
        formatTime={props.formatTime}
      />
    </div>
  );
}
