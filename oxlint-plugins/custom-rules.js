/**
 * 自定义 Oxlint JS Plugin
 *
 * 通过 `.oxlintrc.json` 的 `jsPlugins` 字段加载。
 * 包含项目专属规则：
 * - `custom/no-server-action-in-page`：禁止在 src/actions/ 之外定义 "use server"
 *
 * @see https://oxc.rs/docs/guide/usage/linter/js-plugins.html
 */

/** @type {import("eslint").Rule.RuleModule} */
const noServerActionInPage = {
  meta: {
    type: "problem",
    docs: {
      description: "禁止在 src/actions/ 之外定义 'use server' 函数",
    },
    messages: {
      noServerActionInPage:
        "Server Action 必须在 src/actions/ 目录中定义，禁止在页面/组件/hooks/lib/stores/data 中直接定义 'use server' 函数。请将函数移至 src/actions/ 对应模块。",
    },
  },
  create(context) {
    const path = context.filename ?? context.physicalFilename ?? "";
    const normalizedPath = path.replace(/\\/g, "/");

    // 允许 src/actions/ 目录下的文件
    if (normalizedPath.includes("/src/actions/")) {
      return {};
    }

    return {
      Program(node) {
        const source = context.sourceCode?.getText?.() ?? "";
        const firstLine = source.trimStart();
        if (firstLine.startsWith('"use server"') || firstLine.startsWith("'use server'")) {
          context.report({
            node,
            messageId: "noServerActionInPage",
          });
        }
      },
    };
  },
};

module.exports = {
  meta: {
    name: "eslint-plugin-custom-rules",
  },
  rules: {
    "no-server-action-in-page": noServerActionInPage,
  },
};
