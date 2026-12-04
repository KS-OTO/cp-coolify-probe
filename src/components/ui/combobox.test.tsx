/// <reference lib="dom" />

/**
 * Combobox（@base-ui/react 1.8）：Root 不渲染自身元素，Input 就地渲染，
 * 弹层由 Portal 挂到 document.body。用例以 open/value 受控驱动，断言只依赖
 * 可观察的 data-*、aria-*、文本与回调；happy-dom 无真实布局，Positioner 的
 * 定位像素与尺寸不做断言。
 */
import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
} from "./combobox";

// 每个用例的根统一在 afterEach 卸载：弹层挂在 body 上，残留会污染下一个用例的查询
const cleanups: Array<() => void> = [];

// 每轮渲染用异步 act 并放过一个定时器：base-ui 的 Positioner 在挂载后经 rAF/微任务
// 再补一次定位状态更新，让这轮更新落在 act 内既消除 act 警告，也保证断言看到稳定 DOM
async function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(ui);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });
  return container;
}

// React 受控输入必须经原生 value setter 写入再派发 input 事件，React 才会感知变更
function typeInto(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, text);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function pressKey(target: Element, key: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

function click(target: Element) {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
  document.body.innerHTML = "";
});

describe("Combobox（组合框组件）", async () => {
  it("open 时渲染输入框，并把弹层挂到 document.body", async () => {
    const container = await renderComponent(
      <Combobox open onOpenChange={() => {}}>
        <ComboboxInput placeholder="选择城市" />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
            <ComboboxItem value="b">上海</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const input = container.querySelector("input");
    expect(input).not.toBeNull();
    expect(input?.placeholder).toBe("选择城市");
    expect(input?.getAttribute("aria-expanded")).toBe("true");
    const list = document.body.querySelector("[data-slot='combobox-content'] [data-slot='combobox-list']");
    expect(list?.getAttribute("role")).toBe("listbox");
    const items = document.body.querySelectorAll("[data-slot='combobox-item']");
    expect([...items].map((item) => item.textContent)).toEqual(["北京", "上海"]);
  });

  it("未 open 时不渲染弹层", async () => {
    const container = await renderComponent(
      <Combobox onOpenChange={() => {}}>
        <ComboboxInput placeholder="选择城市" />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    expect(container.querySelector("input")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='combobox-content']")).toBeNull();
    expect(container.querySelector("input")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("ComboboxValue 渲染受控值文本，并支持 render prop 格式化", async () => {
    const container = await renderComponent(
      <Combobox value="a">
        <span data-testid="plain">
          <ComboboxValue placeholder="未选" />
        </span>
        <span data-testid="formatted">
          <ComboboxValue>{(value: string) => `已选：${value}`}</ComboboxValue>
        </span>
      </Combobox>,
    );
    expect(container.querySelector("[data-testid='plain']")?.textContent).toBe("a");
    expect(container.querySelector("[data-testid='formatted']")?.textContent).toBe("已选：a");
  });

  it("ComboboxValue 无选中值时展示 placeholder", async () => {
    const container = await renderComponent(
      <Combobox>
        <span data-testid="plain">
          <ComboboxValue placeholder="未选" />
        </span>
      </Combobox>,
    );
    expect(container.querySelector("[data-testid='plain']")?.textContent).toBe("未选");
  });

  it("ComboboxTrigger 渲染按钮与图标，点击通知 onOpenChange(true)", async () => {
    const opened: boolean[] = [];
    const container = await renderComponent(
      <Combobox onOpenChange={(open: boolean) => opened.push(open)}>
        <ComboboxTrigger>展开</ComboboxTrigger>
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const trigger = container.querySelector("[data-slot='combobox-trigger']");
    expect(trigger?.tagName).toBe("BUTTON");
    expect(trigger?.textContent).toBe("展开");
    expect(trigger?.querySelector("[data-slot='combobox-trigger-icon']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='combobox-content']")).toBeNull();

    click(trigger!);
    expect(opened).toEqual([true]);
    expect(document.body.querySelector("[data-slot='combobox-content']")).not.toBeNull();
  });

  it("ComboboxInput 默认渲染触发器、不渲染清除按钮", async () => {
    const container = await renderComponent(
      <Combobox>
        <ComboboxInput placeholder="城市" />
      </Combobox>,
    );
    const group = container.querySelector("[data-slot='input-group']");
    const triggerButton = group?.querySelector("[data-slot='input-group-button']");
    expect(triggerButton?.querySelector("[data-slot='combobox-trigger-icon']")).not.toBeNull();
    expect(group?.querySelector("[data-slot='combobox-clear']")).toBeNull();
  });

  it("ComboboxInput 的 showClear 在清空时回写 onValueChange(null)", async () => {
    const values: unknown[] = [];
    const container = await renderComponent(
      <Combobox value="a" onValueChange={(value: unknown) => values.push(value)}>
        <ComboboxInput placeholder="城市" showClear />
      </Combobox>,
    );
    const clear = container.querySelector("[data-slot='combobox-clear']");
    expect(clear).not.toBeNull();
    expect(clear?.getAttribute("data-visible")).toBe("");

    click(clear!);
    expect(values).toEqual([null]);
  });

  it("ComboboxInput 的 showTrigger=false 时不渲染触发器，children 渲染在输入组内", async () => {
    const container = await renderComponent(
      <Combobox>
        <ComboboxInput showTrigger={false}>
          <span data-testid="extra">附加</span>
        </ComboboxInput>
      </Combobox>,
    );
    const group = container.querySelector("[data-slot='input-group']");
    expect(group?.querySelector("[data-slot='input-group-button']")).toBeNull();
    expect(group?.querySelector("[data-testid='extra']")?.textContent).toBe("附加");
  });

  it("disabled 时输入框与触发器均禁用，点击不改变开合状态", async () => {
    const opened: boolean[] = [];
    const container = await renderComponent(
      <Combobox onOpenChange={(open: boolean) => opened.push(open)}>
        <ComboboxInput placeholder="城市" disabled />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const input = container.querySelector("input") as HTMLInputElement;
    const trigger = container.querySelector("[data-slot='input-group-button']") as HTMLButtonElement;
    expect(input.disabled).toBe(true);
    expect(trigger.disabled).toBe(true);

    click(trigger);
    expect(opened).toEqual([]);
    expect(document.body.querySelector("[data-slot='combobox-content']")).toBeNull();
  });

  it("ArrowDown/ArrowUp 移动高亮，Enter 选中并关闭", async () => {
    const values: unknown[] = [];
    const opened: boolean[] = [];
    const container = await renderComponent(
      <Combobox
        open
        onOpenChange={(open: boolean) => opened.push(open)}
        onValueChange={(value: unknown) => values.push(value)}
      >
        <ComboboxInput placeholder="城市" />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
            <ComboboxItem value="b">上海</ComboboxItem>
            <ComboboxItem value="c">广州</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const input = container.querySelector("input")!;
    const highlighted = () =>
      [...document.body.querySelectorAll("[data-slot='combobox-item']")].findIndex((item) =>
        item.hasAttribute("data-highlighted"),
      );
    expect(highlighted()).toBe(-1);

    pressKey(input, "ArrowDown");
    expect(highlighted()).toBe(0);
    pressKey(input, "ArrowDown");
    expect(highlighted()).toBe(1);
    pressKey(input, "ArrowUp");
    expect(highlighted()).toBe(0);

    pressKey(input, "Enter");
    expect(values).toEqual(["a"]);
    expect(opened).toEqual([false]);
  });

  it("Escape 请求关闭弹层", async () => {
    const opened: boolean[] = [];
    const container = await renderComponent(
      <Combobox open onOpenChange={(open: boolean) => opened.push(open)}>
        <ComboboxInput placeholder="城市" />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    pressKey(container.querySelector("input")!, "Escape");
    expect(opened).toEqual([false]);
  });

  it("点击选项回写 value，并渲染选中态", async () => {
    const values: unknown[] = [];
    await renderComponent(
      <Combobox open value="a" onValueChange={(value: unknown) => values.push(value)} onOpenChange={() => {}}>
        <ComboboxInput placeholder="城市" />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
            <ComboboxItem value="c">广州</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const items = [...document.body.querySelectorAll("[data-slot='combobox-item']")];
    expect(items[0]?.getAttribute("aria-selected")).toBe("true");
    expect(items[0]?.hasAttribute("data-selected")).toBe(true);
    expect(items[1]?.getAttribute("aria-selected")).toBe("false");

    click(items[1]!);
    expect(values).toEqual(["c"]);
  });

  it("items + ComboboxCollection 支持输入过滤，无匹配时展示 ComboboxEmpty", async () => {
    const container = await renderComponent(
      <Combobox open items={["北京", "上海", "广州"]} onOpenChange={() => {}}>
        <ComboboxInput placeholder="城市" />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxCollection>
              {(item: string) => (
                <ComboboxItem key={item} value={item}>
                  {item}
                </ComboboxItem>
              )}
            </ComboboxCollection>
            <ComboboxEmpty>无匹配结果</ComboboxEmpty>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const labels = () =>
      [...document.body.querySelectorAll("[data-slot='combobox-item']")].map((item) => item.textContent);
    const empty = document.querySelector("[data-slot='combobox-empty']");
    expect(labels()).toEqual(["北京", "上海", "广州"]);
    expect(empty?.getAttribute("role")).toBe("status");
    expect(empty?.textContent).toBe("");

    typeInto(container.querySelector("input")!, "北");
    expect(labels()).toEqual(["北京"]);

    typeInto(container.querySelector("input")!, "zzz");
    expect(labels()).toEqual([]);
    expect(document.querySelector("[data-slot='combobox-content']")?.hasAttribute("data-empty")).toBe(true);
    expect(document.querySelector("[data-slot='combobox-empty']")?.textContent).toBe("无匹配结果");
  });

  it("ComboboxGroup/ComboboxLabel/ComboboxSeparator 渲染分组结构", async () => {
    await renderComponent(
      <Combobox open onOpenChange={() => {}}>
        <ComboboxInput />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxGroup>
              <ComboboxLabel>热门城市</ComboboxLabel>
              <ComboboxItem value="a">北京</ComboboxItem>
            </ComboboxGroup>
            <ComboboxSeparator />
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const group = document.querySelector("[data-slot='combobox-group']");
    expect(group?.getAttribute("role")).toBe("group");
    expect(group?.querySelector("[data-slot='combobox-label']")?.textContent).toBe("热门城市");
    expect(document.querySelector("[data-slot='combobox-separator']")).not.toBeNull();
  });

  it("ComboboxContent 透传 side/align，anchor 时 data-chips 为 true", async () => {
    await renderComponent(
      <Combobox open onOpenChange={() => {}}>
        <ComboboxInput />
        <ComboboxContent side="top" align="end" sideOffset={12} alignOffset={4}>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const content = document.querySelector("[data-slot='combobox-content']");
    expect(content?.getAttribute("data-side")).toBe("top");
    expect(content?.getAttribute("data-align")).toBe("end");
    expect(content?.getAttribute("data-chips")).toBe("false");
  });

  it("useComboboxAnchor 返回可挂载 DOM 的 ref，并驱动 chips 模式的锚点", async () => {
    const captured: { anchor: React.RefObject<HTMLDivElement | null> | null } = { anchor: null };
    function AnchorDemo() {
      const anchor = useComboboxAnchor();
      // 渲染期只读地使用 ref，捕获放到 effect（避免渲染期写外部变量）
      React.useEffect(() => {
        captured.anchor = anchor;
      }, [anchor]);
      return (
        <div>
          <div ref={anchor} data-testid="anchor-box">
            已选
          </div>
          <Combobox open multiple value={["a"]} onOpenChange={() => {}}>
            <ComboboxInput />
            <ComboboxContent anchor={anchor}>
              <ComboboxList>
                <ComboboxItem value="a">北京</ComboboxItem>
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </div>
      );
    }
    const container = await renderComponent(<AnchorDemo />);
    const anchorBox = container.querySelector("[data-testid='anchor-box']");
    expect(captured.anchor?.current).toBe(anchorBox);
    expect(document.querySelector("[data-slot='combobox-content']")?.getAttribute("data-chips")).toBe("true");
  });

  it("Chips 模式渲染 chip，showRemove 控制移除按钮并回写 value", async () => {
    const values: unknown[] = [];
    const container = await renderComponent(
      <Combobox
        open
        multiple
        value={["a", "b"]}
        onValueChange={(value: unknown) => values.push(value)}
        onOpenChange={() => {}}
      >
        <ComboboxChips>
          <ComboboxChip>北京</ComboboxChip>
          <ComboboxChip showRemove={false}>上海</ComboboxChip>
          <ComboboxChipsInput placeholder="搜索城市" />
        </ComboboxChips>
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="a">北京</ComboboxItem>
            <ComboboxItem value="b">上海</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    const chips = [...container.querySelectorAll("[data-slot='combobox-chip']")];
    expect(container.querySelector("[data-slot='combobox-chips']")?.getAttribute("role")).toBe("toolbar");
    expect(chips.map((chip) => chip.textContent)).toEqual(["北京", "上海"]);

    const removeButtons = container.querySelectorAll("[data-slot='combobox-chip-remove']");
    expect(removeButtons).toHaveLength(1);
    expect(container.querySelector("[data-slot='combobox-chip-input']")?.getAttribute("placeholder")).toBe("搜索城市");

    click(removeButtons[0]!);
    expect(values).toEqual([["b"]]);
  });
});
