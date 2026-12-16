# AGENTS.md

本文件给在本仓库中工作的自动化编码 Agent 提供项目约定。人类贡献者请看 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 先读

- [README.md](README.md)：项目入口、目录与快速开始。
- [ARCHITECTURE.md](ARCHITECTURE.md)：模块依赖、脚本顺序、状态与版本。
- [calculator/README.md](calculator/README.md)：计算口径、测试与浏览器验证。
- [calculator/data/README.md](calculator/data/README.md)：数据来源、许可与哈希。

## 常用命令

```bash
cd calculator
node --test                        # 单元、属性、数据、样式与架构合同测试，当前 110 项
node tools/build_accounts.js       # 由基线 JSON 重新生成 accounts_2026.js
node tools/build_economic.js       # 可选：重新生成阶段 A 经济数据，页面打开不依赖它
node tools/verify_economic.js      # 校验经济来源、版本、哈希和 NEFBA 对照
node tools/browser_check.cjs       # 需本地服务与 Chromium，见 README
```

没有 `npm install` 步骤，也没有应用构建步骤；`build_economic.js` 只是离线数据再生成工具。

## 不可破坏的约定

- 不引入构建工具、npm 依赖、CDN 或运行时网络请求。
- 保持 `window.EF` + UMD/传统 `<script>` 的加载方式，保持 `file://` 可打开。
- 计算逻辑留在 `src/core/` 纯服务及 `calc.js` / `classroom.js` 兼容/适配层，不要在页面里复制公式；这些计算模块必须保持无 DOM、可在 Node 中测试。
- 缺失值返回 `null` 并进入缺项/覆盖率，不用 0 或旧值静默补缺。
- 不要手工编辑 `calculator/src/accounts_2026.js`；用 `tools/build_accounts.js` 生成。
- 修改参数时提供来源、数据年、可信度与链接；查不到时标 `missing`。
- 不写死本机路径；用相对路径、`__dirname` 或环境变量。

## 数据与许可边界

- 公开仓库允许：NEFBA 2026 工作簿、`baselines_2026.json`、派生数据、报告 Markdown/HTML/PDF、当前版本截图。
- 不要纳入公开仓库：`calculator/data/MEE_2023_electricity_factors.pdf`、`calculator/data/MEE_provincial_GHG_guide_2025.pdf`、`calculator/data/ghg_guide_2025.txt`。
- 不要纳入：`*.tar.gz`、`原稿备份_首次原文复核前/`、`calculator/screenshots/before/`、`calculator/screenshots/browser-report*.json`。
- 代码 MIT；文档与报告 CC BY-SA 4.0；NEFBA 工作簿及其派生数据保留 CC BY-SA 4.0。不要改许可证或移除署名；混合文件按数据/代码分别说明。
- 生态环境部文件的版权归原发布方；引用时给出官方链接，不复制全文入库。

## 验证与交付

- 修改后运行单元测试；涉及 UI、状态、路由、无障碍或导出时再运行浏览器检查。
- 确认 `http://` 与 `file://` 都能正常加载，尤其不要新增对本地 HTTP 的硬依赖。
- 本仓库已启用 GitHub Pages；推送 `main` 且测试通过后会自动部署到 <https://bin-bash-dev.github.io/ecological-footprint/>。改动路径或资源引用后要验证该地址。
- 修改 README/算法说明中的版本、测试数量或文件清单，使文档与实现一致。
- 提交前检查 `git status`、`git diff --cached --stat`，确认没有生成产物、备份、凭据或本机临时文件。
- 除非用户明确要求，不要推送、创建远程仓库、发布 Release 或修改许可证。
- 不要递归删除目录；按具体文件删除，或使用所属工具的清空命令。
- 不要把令牌、Cookie 或凭据写入仓库文件或临时文件；需要 GitHub 操作时使用已配置的登录状态。
