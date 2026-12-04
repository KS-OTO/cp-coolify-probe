import { create } from "zustand";

/**
 * 异步数据三态（loading / error / data）
 *
 * @remarks
 * 用于客户端 hooks 中管理 loading/error/data 三态，避免在每个 Hook 中重复编写 setState 逻辑
 */
interface AsyncDataState<T> {
  /** 是否正在加载 */
  loading: boolean;
  /** 错误信息（null 表示无错误） */
  error: string | null;
  /** 数据（null 表示未加载） */
  data: T | null;
}

/**
 * 异步数据 Store 工厂函数
 *
 * @remarks
 * 使用 Zustand v5 零 Provider 模式，通过 `create` 生成独立的 Store
 *
 * @returns Zustand Store 实例
 *
 * @example
 * ```ts
 * const useStrategyStore = createAsyncDataStore<Strategy[]>();
 * // 在组件中
 * const { data, loading, error } = useStrategyStore();
 * ```
 */
export function createAsyncDataStore<T>() {
  return create<
    AsyncDataState<T> & {
      /** 开始加载 */
      setLoading: () => void;
      /** 设置成功数据 */
      setData: (data: T) => void;
      /** 设置错误 */
      setError: (error: string) => void;
      /** 重置为初始状态 */
      reset: () => void;
    }
  >()((set) => ({
    loading: false,
    error: null,
    data: null,
    setLoading: () => set({ loading: true, error: null }),
    setData: (data: T) => set({ data, loading: false, error: null }),
    setError: (error: string) => set({ error, loading: false }),
    reset: () => set({ loading: false, error: null, data: null }),
  }));
}
