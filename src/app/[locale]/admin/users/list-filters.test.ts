/**
 * 用户列表 URL 筛选状态纯函数测试。
 *
 * 用户故事：作为平台管理员，我希望筛选条件可刷新保持、可深链分享，
 * 因此 URL query 与筛选状态的双向转换必须无损且对脏参数健壮。
 */
import { describe, expect, it } from "bun:test";

import {
  PAGE_SIZE,
  filtersFromSearchParams,
  filtersToSearchParams,
  parseLoginMethodFilter,
  parseKindFilter,
  parsePage,
  parsePhoneBoundFilter,
  parsePhoneVerifiedFilter,
  parseRoleFilter,
  parseStatusFilter,
  type ListFilters,
} from "./list-filters";

/** 全默认筛选状态（页码 1、所有维度 all） */
function defaultFilters(): ListFilters {
  return {
    page: 1,
    search: "",
    searchDraft: "",
    role: "all",
    loginMethod: "all",
    status: "all",
    kind: "all",
    devices: "all",
    policy: "all",
    consent: "all",
    createdFrom: "",
    createdTo: "",
    phoneBound: "all",
    phoneVerified: "all",
  };
}

describe("parsePage", () => {
  it("合法正整数原样返回", () => {
    expect(parsePage("3")).toBe(3);
    expect(parsePage("42")).toBe(42);
  });

  it("缺省 / 非数字 / 非正数回退第 1 页", () => {
    expect(parsePage(null)).toBe(1);
    expect(parsePage("")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-2")).toBe(1);
  });

  it("带小数点的参数按整数前缀解析（parseInt 语义）", () => {
    expect(parsePage("2.9")).toBe(2);
  });
});

describe("单维度筛选解析", () => {
  it("role 缺省为 all，旧深链 role=user 映射为 normal-user", () => {
    expect(parseRoleFilter(null)).toBe("all");
    expect(parseRoleFilter("")).toBe("all");
    expect(parseRoleFilter("user")).toBe("normal-user");
  });

  it("role 目录内 / 自定义角色原样透传", () => {
    expect(parseRoleFilter("admin")).toBe("admin");
    expect(parseRoleFilter("paid-user")).toBe("paid-user");
    expect(parseRoleFilter("auditor")).toBe("auditor");
  });

  it("登录方式缺省为 all，其余 providerId / email 原样透传", () => {
    expect(parseLoginMethodFilter(null)).toBe("all");
    expect(parseLoginMethodFilter("")).toBe("all");
    expect(parseLoginMethodFilter("email")).toBe("email");
    expect(parseLoginMethodFilter("casdoor")).toBe("casdoor");
  });

  it("账号状态接受 active / pending / banned，未知值回退 all", () => {
    expect(parseStatusFilter("active")).toBe("active");
    expect(parseStatusFilter("pending")).toBe("pending");
    expect(parseStatusFilter("banned")).toBe("banned");
    expect(parseStatusFilter("disabled")).toBe("all");
    expect(parseStatusFilter(null)).toBe("all");
  });

  it("手机号绑定仅接受 bound / unbound，未知值回退 all", () => {
    expect(parsePhoneBoundFilter("bound")).toBe("bound");
    expect(parsePhoneBoundFilter("unbound")).toBe("unbound");
    expect(parsePhoneBoundFilter("yes")).toBe("all");
    expect(parsePhoneBoundFilter(null)).toBe("all");
  });

  it("手机号验证仅接受 verified / unverified，未知值回退 all", () => {
    expect(parsePhoneVerifiedFilter("verified")).toBe("verified");
    expect(parsePhoneVerifiedFilter("unverified")).toBe("unverified");
    expect(parsePhoneVerifiedFilter("pending")).toBe("all");
    expect(parsePhoneVerifiedFilter(null)).toBe("all");
  });

  it("身份类型仅接受 staff / app，未知值回退 all", () => {
    expect(parseKindFilter("staff")).toBe("staff");
    expect(parseKindFilter("app")).toBe("app");
    expect(parseKindFilter("robot")).toBe("all");
    expect(parseKindFilter(null)).toBe("all");
  });
});

describe("filtersFromSearchParams", () => {
  it("空 query 得到全默认状态，searchDraft 与 search 同源", () => {
    expect(filtersFromSearchParams(new URLSearchParams(""))).toEqual(defaultFilters());
  });

  it("解析全部维度，searchDraft 复制 search 值", () => {
    const params = new URLSearchParams({
      page: "4",
      search: "alice",
      role: "admin",
      loginMethod: "casdoor",
      status: "banned",
      kind: "app",
      phoneBound: "unbound",
      phoneVerified: "verified",
    });

    expect(filtersFromSearchParams(params)).toEqual({
      page: 4,
      search: "alice",
      searchDraft: "alice",
      role: "admin",
      loginMethod: "casdoor",
      status: "banned",
      kind: "app",
      devices: "all",
      policy: "all",
      consent: "all",
      createdFrom: "",
      createdTo: "",
      phoneBound: "unbound",
      phoneVerified: "verified",
    });
  });

  it("旧深链 role=user 直达 normal-user，而非回退 all", () => {
    const filters = filtersFromSearchParams(new URLSearchParams("role=user"));

    expect(filters.role).toBe("normal-user");
  });

  it("未知状态 / 手机号维度回退 all，非法页码回退 1", () => {
    const params = new URLSearchParams({
      page: "-1",
      status: "archived",
      phoneBound: "maybe",
      phoneVerified: "unknown",
    });

    expect(filtersFromSearchParams(params)).toEqual(defaultFilters());
  });
});

describe("filtersToSearchParams", () => {
  it("全默认状态不落任何 query 参数", () => {
    expect(filtersToSearchParams(defaultFilters())).toBe("");
  });

  it("仅非默认值写入 query，且不含前导问号", () => {
    const filters: ListFilters = {
      ...defaultFilters(),
      page: 2,
      search: "alice",
      role: "admin",
      loginMethod: "email",
      status: "banned",
      kind: "staff",
      phoneBound: "bound",
      phoneVerified: "verified",
    };

    const query = filtersToSearchParams(filters);

    expect(query.startsWith("?")).toBe(false);
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
      page: "2",
      search: "alice",
      role: "admin",
      loginMethod: "email",
      status: "banned",
      kind: "staff",
      phoneBound: "bound",
      phoneVerified: "verified",
    });
  });

  it("第 1 页不写入 page 参数（地址栏保持干净）", () => {
    const query = filtersToSearchParams({ ...defaultFilters(), page: 1, search: "bob" });

    expect(query).toBe("search=bob");
  });

  it("特殊字符经 URL 编码后可无损解析", () => {
    const filters: ListFilters = { ...defaultFilters(), search: "张 三&a=b" };

    const query = filtersToSearchParams(filters);
    const parsed = filtersFromSearchParams(new URLSearchParams(query));

    expect(query).not.toContain(" ");
    expect(parsed.search).toBe("张 三&a=b");
    expect(parsed.searchDraft).toBe("张 三&a=b");
  });
});

describe("URL ⇄ 状态 round-trip", () => {
  it("非默认筛选状态序列化再解析后语义不变", () => {
    const original: ListFilters = {
      page: 7,
      search: "carol",
      searchDraft: "carol",
      role: "normal-user",
      loginMethod: "casdoor",
      status: "active",
      kind: "app",
      devices: "all",
      policy: "all",
      consent: "all",
      createdFrom: "",
      createdTo: "",
      phoneBound: "unbound",
      phoneVerified: "unverified",
    };

    const parsed = filtersFromSearchParams(new URLSearchParams(filtersToSearchParams(original)));

    expect(parsed).toEqual(original);
  });

  it("重复序列化幂等（守卫 URL 抖动）", () => {
    const original: ListFilters = {
      ...defaultFilters(),
      page: 3,
      search: "dave",
      role: "auditor",
    };

    const once = filtersToSearchParams(original);
    const twice = filtersToSearchParams(filtersFromSearchParams(new URLSearchParams(once)));

    expect(twice).toBe(once);
  });

  it("PAGE_SIZE 与列表页分页契约一致（20 条/页）", () => {
    expect(PAGE_SIZE).toBe(20);
  });
});
