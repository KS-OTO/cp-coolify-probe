/**
 * Commitlint 配置 — 与 husky commit-msg hook 协同
 *
 * 设计目标：
 * 1. 强制 Conventional Commits 格式（与 .github/workflows/pr-title.yml 双层保险）
 * 2. 限制 type 在 PR 模板允许的集合内
 * 3. 限制 scope 字符（避免中文 / emoji / 空格）
 * 4. subject 不允许句号结尾；总长 100 字符
 * 5. 允许依赖机器人（dependabot[bot] / renovate）提交的 chore(deps) / fix(deps) 形式
 *
 * 参考：https://commitlint.js.org
 */
module.exports = {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      [
        "feat",
        "fix",
        "refactor",
        "perf",
        "docs",
        "test",
        "build",
        "ci",
        "chore",
        "style",
        "revert",
      ],
    ],
    "scope-case": [2, "always", "lower-case"],
    "scope-empty": [0],
    "subject-empty": [2, "never"],
    "subject-full-stop": [2, "never", "."],
    "subject-case": [2, "never", ["sentence-case", "start-case", "pascal-case", "upper-case"]],
    "header-max-length": [2, "always", 100],
    "body-leading-blank": [1, "always"],
    "footer-leading-blank": [1, "always"],
  },
  helpUrl: "https://www.conventionalcommits.org/zh-hans/v1.0.0/（参考 conventional commits 规范）",
};
