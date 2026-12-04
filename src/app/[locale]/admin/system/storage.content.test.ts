import { describe, expect, it } from "bun:test";

import content from "./storage.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };

describe("admin-storage content", () => {
  it("default export 且 key 唯一", () => {
    expect(content.key).toBe("admin-storage");
  });

  it("每个叶子均为三语 translation 节点且 key 奇偶一致", () => {
    const nodes = Object.values(content.content) as TranslationNode[];
    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) {
      expect(node.nodeType).toBe("translation");
      expect(Object.keys(node.translation).toSorted()).toEqual(["en", "zh-CN", "zh-HK"]);
    }
  });
});
