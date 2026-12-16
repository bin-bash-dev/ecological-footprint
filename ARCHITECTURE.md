# 架构

本文说明计算器的模块边界、脚本加载顺序、数据流、状态与版本约定。日常使用见 [计算器手册](calculator/README.md)，计算口径见 [算法、数据来源与原理说明](calculator/算法_数据来源与原理说明.md)。

## 1. 设计目标与不可破坏约束

- **零构建、零第三方依赖**：不使用打包器、转译器、包管理器、CDN 或运行时网络请求。
- **传统脚本与 `file://`**：所有浏览器文件使用 UMD 或传统 `<script>`；不依赖 ES module、`fetch` 或本地 HTTP。
- **纯计算层**：`src/core/`、`calc.js`、`classroom.js`、`cases.js` 可在 Node 中运行，不读写 DOM、路由或 `localStorage`。
- **显式缺失**：缺少输入、账户分项或参数时返回 `null` 并进入缺项/覆盖率，不以 0 或旧值静默补缺。
- **单一活动量计算链**：课堂和个人研究版共享 `personalInventory`，但各自统计边界显式不同，页面不复制公式。

## 2. 入口与脚本加载

`calculator/index.html` 先应用主题/投屏偏好，再按以下顺序加载：

| 顺序 | 文件/目录 | 职责 |
|---|---|---|
| 1 | `accounts_2026.js` → `economic_accounts.js` | 生成的 NEFBA 2026 与经济基线；分别由 `build_accounts.js` / `build_economic.js` 生成 |
| 2 | `params_registry.js` → `params.js` | 参数注册实现与旧 `EF.params` facade |
| 3 | `version.js` | 浏览器界面版本；与 `package.json` 由测试校验 |
| 4 | `core/land.js`、`factors.js` | 六类常量、数值/地类代数、注入式因子访问 |
| 5 | `core/carbon.js`、`energy.js`、`bio.js`、`biocapacity.js` | 碳、能源、生物资源和五类承载力服务 |
| 6 | `core/personal.js`、`regional.js`、`contributions.js`、`legacy.js` | 个人清单/校准、城市核算、六类贡献追溯、历史能源方法 |
| 7 | `core/national.js`、`economic_account.js`、`observation.js`、`footprint_intensity.js`、`decoupling.js`、`scenario.js`、`scale.js`、`pressure.js`、`environmental.js`、`sector.js`、`transition.js` | 国家账户、实测日、经济强度/脱钩/情景、年/日展示、压力、独立环境指标、产业归属与转型现金流 |
| 8 | `calc.js`、`cases.js`、`classroom.js` | 旧计算 facade、论文算例和课堂纯函数适配器 |
| 9 | `store.js`、`result_center.js` | 存档降级与不可变结果快照 |
| 10 | `ui.js`、`pages/helpers.js`、`pages/regional_extensions.js`、`pages/*_page.js` | 共用 DOM 组件、区域扩展组装、结果跳转、独立页面与响应式表格；扩展模块先于区域页加载 |
| 11 | `export_service.js`、`print_service.js`、`app_shell.js` | 导出、打印、路由和工具栏 |
| 12 | `footprint_diagram.js`、`classroom_ui.js`、`app.js` | 课堂示意图、课堂 UI 和唯一组合根 |

浏览器共用 `window.EF` 命名空间。旧调用方仍可使用 `EF.params`、`EF.calc`、`EF.classroom`、`EF.cases`、`EF.store`、`EF.classroomUI` 和 `EF.app`；新服务位于 `EF.core`、`EF.resultCenter`、`EF.exportService`、`EF.printService`、`EF.appShell`。

## 3. 依赖方向

```text
accounts_2026 → params_registry → params facade
                         ↓
       land → factors → carbon → energy → personal ─┐
                         ↘ bio → biocapacity → regional
                         ↘ legacy（历史算例专用）
       national（账户适配，不调用城市公式）
       economic_account → footprint_intensity → decoupling（经济版本、强度与脱钩服务）
       national + economic_account + footprint_intensity → scenario（同年国家总量试算）
       scale / pressure（纯展示与指标服务）

       calc facade → cases / classroom
       store / result_center（独立副作用与快照边界）
       ui → page helpers → pages / classroom_ui
       export / print / app_shell → app 组合根
```

核心服务只能依赖下层服务或注入的参数接口，不能反向读取页面、DOM、路由、存档或其他页面的状态。`app.js` 不保存页面公式；页面通过明确的 `store`、`publish`、`prefs`、`savePrefs` hooks 协作。

## 4. 数据流与结果快照

```text
输入 → 页面校验/归一化 → 核心纯函数 → 年度 canonical 结果
                                      ├─ 六类/国家/压力视图
                                      ├─ result_center 不可变快照 → 导出 / 打印
                                      └─ store 防抖保存
```

- `personalInventory(input, opts)` 计算食物、家庭能源、交通的活动量、排放和清单结果；`personalFootprint` 对未申报的林建范围保留全国参照，对本人原木/实际占地单列并排除可识别重叠。课堂复用贡献核心，保留原三项可比口径，同时展示木纸、占地及六类缺项；不使用个人校准差额。
- 个人 `by_land[land]` 含 `direct_gha`、`allocation_gha`、`total_gha`、`share` 和 `method`。校准差额按中国 2023 年消费六类构成分摊；这是本项目估算，不是官方个人分解。负差额有显式状态和警告，不静默生成负地类。
- `nationalAccount` 直接适配账户分项。国家分项同时提供总量 `gha_by_land` 和人均 `percapita_by_land`，人口只乘一次；国家压力默认消费口径，城市压力默认生产口径。
- `bc.gha_by_land.carbon` 为 `null`/`not_applicable`，因为承载力没有独立碳吸收地供给；森林承载力只计一次。
- `result_center` 用单调序号保存 `{result,input,sequence,publishedAt}` 的深拷贝；区域经济结果作为同一 `regional` 结果的可选 `economic` 属性，不建立第二份快照。无效输入不会覆盖最后有效快照；区域尺度从独立的最后有效城市输入生成，国家账户独立计算；周期只更新同一快照的展示元数据。导出和打印读取同一快照，不能从另一份表单状态重算；重置后的撤销只恢复最后成功提交的完整表单，计算异常不保存；快照撤销或无结果打印会清空打印区。旧区域结果的 `_raw` 仅作非枚举兼容出口，新内部计算不读取它。

## 5. 年值、年平均日与压力

`core/scale.js` 从年度 canonical 结果生成展示副本：年平均日 = 年值 ÷ 365。`core/observation.js` 独立核算指定日期活动，只给当日已知小计；缺方法依据的固定占地、日承载力、压力与日 GDP 保持 null，不与年度或年平均日作差值。流量值同步转换，敏感性、碳区间和分项明细一并转换；人口、实际面积、活动量、因子、比例、计数和地球当量不除；重复切换幂等，导出/打印不二次除算。

`core/pressure.js` 只输出可追溯指标：压力倍数 `EF/BC`、赤字 `EF−BC`、碳占比和口径/参照来源。BC 缺失或为 0 时倍数为 `null`；BC 为 0 时仍计算差额，需求缺项不用已知小计判断供需；不合成主观压力分数。

区域页尺度：`person` 是“城市人均”，为当前城市生产结果除以人口；`city` 使用当前表单全市总量；`country` 使用内置中国 2023 账户。城市与城市人均视图将本人最近有效问卷、城市人均和中国账户写入同一区域快照；本人列随有效问卷更新，城市与国家列保持原快照，不以跨口径差值排名。

## 6. 路由、存档与版本

六个 hash 路由保持 `#/classroom`、`#/personal`、`#/regional`、`#/cases`、`#/params`、`#/about`。存档键保持 `ef-calculator/v1`、`schema: 1`，分区为 `prefs`、`classroom`、`personal`、`regional`、`observations`。`regionalScale`、`period` 与实测日开关 `personalObserved`、`regionalObserved` 偏好按已知键过滤；损坏存档、拒绝读取、写入超限和 `file://` 独立来源行为不变。

- 界面版本：`calculator/package.json`、`src/version.js`；`src/app.js` 使用版本模块，`tools/browser_check.cjs` 读取 `package.json`，测试防止漂移。
- 参数版本：`src/params_registry.js` 的 `VERSION`、浏览器检查与文档同步。
- `accounts_2026.js` 只能由 `tools/build_accounts.js` 从 `data/baselines_2026.json` 生成，不手改。

## 7. 权威来源与数据边界

- [York EFI 数据页](https://footprint.info.yorku.ca/data)：六类定义、国家/世界账户和分项范围。
- [NEFBA 2026 Release Notes](https://footprint.info.yorku.ca/files/2026/04/NEFBA_ReleaseNotes.pdf)：消费=生产+进口−出口、六类需求、五类承载力、版本和 CC BY-SA 4.0。
- [FoDaFo 数据主页](https://fodafo.org/data/) 与 [GFN 方法说明](https://footprintnetwork.org/our-work/ecological-footprint)：版本和生态足迹/承载力解释。

教材链接只作分类教学对照，不作为数值系数来源。NEFBA 工作簿、基线 JSON 和派生数据保留 CC BY-SA 4.0 与署名；生态环境部限制转载的 PDF/全文不入库。国家账户公布总量与完整分项和的舍入差异并列展示，不强行改平。

## 8. 验证

- 单元/属性/数据/样式/架构合同测试：`cd calculator && node --test`，当前 **182 项**（含经济、强度、脱钩、情景、六类贡献、实测日、环境、产业和现金流测试）。
- 浏览器检查：`calculator/tools/browser_check.cjs`，当前 **33 条路径**，覆盖旧交互、六类、三尺度、经济强度、时间序列脱钩、国家总量情景、日值、导出/打印、缺项和移动布局；HTTP 与 `file://` 均验证。
- 浏览器检查支持 `EF_BASE`、`EF_OUT`、`EF_REPORT`、`EF_DEVTOOLS`；输出截图和报告时不要提交本地临时报告。UI 变化保留 Before/After 截图。
- 课堂示意图保留单个 SVG 动画：总量常显、六类依次高亮、活动构成出场、暂停续播和减少动态效果；个人/区域支持窄屏“查看结果”跳转，数据菜单支持 Escape 关闭，打印媒体只输出打印区。

## 9. 本轮不做的扩展

阶段 B 增加有来源的 GDP 与总账户强度，接入现有区域页；阶段 C 增加 2018–2022 官方增速链、方向/Tapio 八态与 2023 缺口展示。阶段 E 的总量情景从国家年度消费账户读取基准。仅成功应用的假设和结果写入同一份区域快照的 `input.scenario`、`result.economic.scenario`。页面草稿留在内存，年平均日视图仍显示年度试算。城市 GDP 来源由用户提供且标 unverified，国家使用审核 canonical 数据。产业利用率、产业结构优化、经济—环境综合评分和实时抓取仍不在当前实现范围。核心服务保持无 DOM，个人区域尺度不生成经济强度，不改课堂和既有核心公式。公式、来源和引用证据见[经济协同扩展模型与数据来源报告](docs/经济协同扩展模型与数据来源报告.md)。

## 10. 不可破坏的边界

1. 不引入构建步骤、npm 依赖、CDN 或运行时网络请求。
2. 不把公式散落到页面；核心服务保持无 DOM、可 Node 测试。
3. 不用 0 或旧值替代缺失；不把碳吸收地供给当成实测 0。
4. 不破坏 `window.EF`、传统脚本、HTTP/`file://`、存档和导出兼容边界。
5. 不写死本机路径，不提交凭据、备份、失败截图或浏览器 JSON 报告。
6. 后续经济指标必须有独立来源、年份、单位和可信度，不从生态足迹直接推断产业结论。
