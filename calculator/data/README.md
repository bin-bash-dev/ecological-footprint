# 数据文件与来源

本目录随公开仓库提供 NEFBA 工作簿、派生基线和 `economic/` 阶段 A 研究数据包；生态环境部的两份 PDF 与一份指南全文提取文本仅在本地保留，不纳入公开仓库。

## 随仓库提供

| 文件 | 内容 | 许可 |
|---|---|---|
| `NEFBA_2026_public.xlsx` | 2026 版国家生态足迹与生物承载力账户公开工作簿，约 4.4 MB | CC BY-SA 4.0 |
| `baselines_2026.json` | 从工作簿提取并整理的世界与中国 2018—2025 基线 | CC BY-SA 4.0 |

`baselines_2026.json` 通过 [build_accounts.js](../tools/build_accounts.js) 生成 [accounts_2026.js](../src/accounts_2026.js)；不要手工修改生成文件。

## 经济协同阶段 A–C

[`economic/`](economic/README.md) 保存 2018–2024 年 GDP 与三次产业、统一修订截止日、2019–2022 官方增速链、NEFBA 对照与来源登记册。[build_economic.js](../tools/build_economic.js) 生成 [economic_accounts.js](../src/economic_accounts.js)，[verify_economic.js](../tools/verify_economic.js) 校验官方产业合计、增速链与缺口、NEFBA 恒等式、缺失、许可和文件哈希。阶段 A 不加载页面；阶段 B/C 起由区域页使用，不改变既有生态足迹公式。

## NEFBA 2026

本轮架构与国家视图核验了 [York EFI 数据页](https://footprint.info.yorku.ca/data) 和 [2026 版 Release Notes](https://footprint.info.yorku.ca/files/2026/04/NEFBA_ReleaseNotes.pdf)：需求六类为耕地、草地、建设用地、渔场、林产品和森林碳吸收；承载力不把碳吸收地另列为供给。国家结果保留公布总量与完整分项和的舍入差异，不用 0 或旧值填充分项。

这些官方文档只通过链接引用，不复制全文入库；当前基线 JSON 与工作簿数值未因本轮重构改变。

来源：York University & University of Iceland for Footprint Data Foundation (2026). *National Ecological Footprint and Biocapacity Accounts, Edition 2026 (1961-2025)*. Results and metadata version 1.0.

- 官方工作簿：[NEFBA 2026](https://footprint.info.yorku.ca/files/2026/04/NEFBA_Data_global_national_ecological_footprint_biocapacity.xlsx)
- 数据主页：<https://fodafo.org/data/>
- 许可：[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)；法律文本见 [LICENSE-CC-BY-SA-4.0](../../LICENSE-CC-BY-SA-4.0)
- 建议引用：Lo, K., Basnet, N., Miller, E., Srikanthalingam, B., Foley, B., Van Berkum, J. L., Long, A.H., Toneva, P., Ermina, M., Klinkenberg, C. 2026. National Ecological Footprint and Biocapacity Accounts, Edition 2026 (1961-2025). Results and metadata version 1.0. Produced for Footprint Data Foundation by researchers at York University and the University of Iceland. <https://fodafo.org/data/>
- 修改说明：从官方工作簿提取并整理为 `baselines_2026.json`，再由 `build_accounts.js` 转换为 `accounts_2026.js`；未改变原始数值。提取工作簿到基线 JSON 的一次性脚本未纳入仓库。

## 仅本地保留的生态环境部文件

以下文件不随公开仓库分发。生态环境部[网站声明](https://mee.gov.cn/home/wzsm)对转载有限制；需要核对时请从官方链接下载，并用下表 SHA-256 校验。计算器代码与测试不读取这些文件。

| 本地文件 | 来源 | SHA-256 |
|---|---|---|
| `MEE_2023_electricity_factors.pdf` | [2023 年电力二氧化碳排放因子公告](https://www.mee.gov.cn/xxgk2018/xxgk/xxgk01/202512/t20251231_1139517.html)附件 | `d43b60a3eaad9f3fe59ca37c204d3d0e1b6ea52742a092f0d856971a3f018e5a` |
| `MEE_provincial_GHG_guide_2025.pdf` | [省级温室气体清单编制指南（2025 年版）通知](https://www.mee.gov.cn/xxgk2018/xxgk/xxgk05/202601/t20260104_1139798.html)附件 | `baeb709fa101a1066a8bbaf382b504b4f04e8ad71f3c7f0754838f5c37f7dd2c` |
| `ghg_guide_2025.txt` | 2025 年版指南全文提取，供本地检索燃料系数 | `cf1f36bf4490fc7feaa7082eb68e9584761df0b8397564c6f8a432770570cbc6` |

官方附件：[2023 年电力排放因子 PDF](https://www.mee.gov.cn/xxgk2018/xxgk/xxgk01/202512/W020251231726284332528.pdf)、[2025 年版清单指南 PDF](https://www.mee.gov.cn/xxgk2018/xxgk/xxgk05/202601/W020260104720924663816.pdf)。

## 哈希与复现

| 随仓库文件 | SHA-256 |
|---|---|
| `baselines_2026.json` | `12967d2b02902bdf381b86285ef5dcb5bc794c6ef6cdb83f989a025f6a827558` |
| `NEFBA_2026_public.xlsx` | `26e4f5c78d9fe20cb5cd51c073815157566711b53278a1f9118d7726ab60ad1b` |

重新生成账户基线：

```bash
cd calculator
node tools/build_accounts.js
node tools/build_economic.js
node tools/verify_economic.js
node --test
```
