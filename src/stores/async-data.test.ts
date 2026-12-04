/**
 * Zustand 异步数据 Store 工厂函数单元测试
 *
 * 用户故事：
 * - 作为前端开发者，我希望通过工厂函数快速创建管理 loading/error/data 三态的 Store
 * - 作为组件开发者，我希望 setLoading 能清除之前的 error 状态
 * - 作为组件开发者，我希望 setData 能同时设置数据并清除 loading 和 error
 * - 作为组件开发者，我希望 reset 能恢复初始状态
 */
import { describe, it, expect } from "bun:test";

import { createAsyncDataStore } from "./async-data";

describe("createAsyncDataStore", () => {
  describe("初始状态", () => {
    it("loading 初始为 false", () => {
      const store = createAsyncDataStore<string>();
      expect(store.getState().loading).toBe(false);
    });

    it("error 初始为 null", () => {
      const store = createAsyncDataStore<string>();
      expect(store.getState().error).toBeNull();
    });

    it("data 初始为 null", () => {
      const store = createAsyncDataStore<string>();
      expect(store.getState().data).toBeNull();
    });
  });

  describe("setLoading", () => {
    it("设置 loading 为 true", () => {
      const store = createAsyncDataStore<number>();
      store.getState().setLoading();
      expect(store.getState().loading).toBe(true);
    });

    it("清除之前的 error", () => {
      const store = createAsyncDataStore<number>();
      store.getState().setError("发生了错误");
      store.getState().setLoading();
      expect(store.getState().error).toBeNull();
    });
  });

  describe("setData", () => {
    it("设置数据并关闭 loading", () => {
      const store = createAsyncDataStore<string[]>();
      store.getState().setLoading();
      store.getState().setData(["item1", "item2"]);
      expect(store.getState().data).toEqual(["item1", "item2"]);
      expect(store.getState().loading).toBe(false);
      expect(store.getState().error).toBeNull();
    });

    it("覆盖已有数据", () => {
      const store = createAsyncDataStore<number>();
      store.getState().setData(42);
      store.getState().setData(99);
      expect(store.getState().data).toBe(99);
    });

    it("设置 null 数据", () => {
      const store = createAsyncDataStore<number | null>();
      store.getState().setData(null);
      expect(store.getState().data).toBeNull();
      expect(store.getState().loading).toBe(false);
    });
  });

  describe("setError", () => {
    it("设置错误信息并关闭 loading", () => {
      const store = createAsyncDataStore<string>();
      store.getState().setLoading();
      store.getState().setError("网络请求失败");
      expect(store.getState().error).toBe("网络请求失败");
      expect(store.getState().loading).toBe(false);
    });

    it("保留已有 data", () => {
      const store = createAsyncDataStore<string>();
      store.getState().setData("已加载的数据");
      store.getState().setError("请求出错");
      expect(store.getState().data).toBe("已加载的数据");
      expect(store.getState().error).toBe("请求出错");
    });
  });

  describe("reset", () => {
    it("重置所有状态为初始值", () => {
      const store = createAsyncDataStore<string>();
      store.getState().setData("some data");
      store.getState().reset();
      expect(store.getState().loading).toBe(false);
      expect(store.getState().error).toBeNull();
      expect(store.getState().data).toBeNull();
    });

    it("重置后可以正常再次设置数据", () => {
      const store = createAsyncDataStore<string>();
      store.getState().setData("first");
      store.getState().reset();
      store.getState().setData("second");
      expect(store.getState().data).toBe("second");
      expect(store.getState().loading).toBe(false);
      expect(store.getState().error).toBeNull();
    });
  });

  describe("类型隔离", () => {
    it("不同 Store 实例相互独立", () => {
      const stringStore = createAsyncDataStore<string>();
      const numberStore = createAsyncDataStore<number>();

      stringStore.getState().setData("hello");
      numberStore.getState().setData(123);

      expect(stringStore.getState().data).toBe("hello");
      expect(numberStore.getState().data).toBe(123);
    });

    it("复杂类型 Store 正常工作", () => {
      interface User {
        id: string;
        name: string;
      }
      const userStore = createAsyncDataStore<User[]>();
      const users: User[] = [
        { id: "1", name: "张三" },
        { id: "2", name: "李四" },
      ];
      userStore.getState().setData(users);
      expect(userStore.getState().data).toEqual(users);
      expect(userStore.getState().data?.[0]?.name).toBe("张三");
    });
  });
});
