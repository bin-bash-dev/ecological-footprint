# 经济协同阶段 D 公开检索记录与补件清单

> 检索日期：2026-12-16。范围：中国/福建分行业直接生态足迹、环境扩展投入产出表、进口中间投入与产业归属数据。
> 结论：可直接读取的公开资料能支持方法与历史算例，但不足以形成当前年份、同域同账户版本的合格产业归属；阶段 D 仍停在证据门，不输出产业效率排名。

## 1. 已直接检索并核读的资料

| 资料 | 年份与部门 | 可访问性 | 能提供 | 为什么不能直接用于当前 D |
|---|---|---|---|---|
| 曹淑艳、谢高地：[基于投入产出分析的中国生态足迹模型](https://www.ecologica.cn/stxb/article/abstract/1000-0933200704-1499-09)，《生态学报》2007, 27(4):1499–1507 | 中国 1997；三次产业 | 期刊摘要与全文入口可读 | 货币型 IO 表、六类地类、直接/完全消耗、三次产业包含足迹与净出口 | 年份过旧；不能替代 2018/2020 或 2023 的同域数据 |
| 刘建兴等：[中国三大产业生态足迹的投入产出分析](https://en.cnki.com.cn/Article_en/CJFDTOTAL-TRYJ200702068.htm)，《生态环境》2007, 16(2):613–616 | 中国约 2000；三次产业 | 题录与摘要可读，开放 PDF 可检索 | 三次产业生态占用与强度 | 年份过旧；不能作为当前产业效率 |
| 赖力、黄贤金、刘伟良等：[基于投入产出技术的区域生态足迹调整分析——以 2002 年江苏省经济为例](https://www.ecologica.cn/stxb/article/abstract/1000-0933200604-1285-08)，《生态学报》2006, 26(4):1285–1292 | 江苏 2002；区域 IO | 开放 PDF/摘要 | Bicknell/Ferng 方法、进口出口与积累调整 | 江苏 2002，不是福建/中国当前年份 |
| Tian et al.: [Chinese environmentally extended input-output database for 2017 and 2018](https://www.nature.com/articles/s41597-021-01035-1)，Scientific Data 2021；[Zenodo 数据](https://zenodo.org/records/4548793) | 中国 2017/2018；45/91/153 部门 | 论文开放；`2018CEEIO.xlsx` 已下载检查 | 分部门经济 IO、能源消费、GHG、NOx/PM/VOCs 等环境扩展 | 工作表为 153DIOT、45/49/91/96/153 部门经济与环境账户，**没有土地/生态足迹账户** |
| Li et al.: [China’s Provincial Multi-Regional Input-Output Database for 2018 and 2020](https://www.nature.com/articles/s41597-025-06543-y)，Scientific Data 2026 | 中国 31 省 2018/2020；42 部门 | 论文开放；Figshare 数据集入口 | 省级 MRIO 经济流量 | 只有经济流量，未提供分行业土地/生态足迹扩展 |
| Bao, Xu & Sun: [China’s Land Uses in the Multi-Region Input–Output Framework](https://pmc.ncbi.nlm.nih.gov/articles/PMC6721726/) | 中国 2012；31 省 8 部门 | 开放全文 | 分部门/省土地占用与 MRIO 方法 | 2012、8 部门，不是 2018/2020/2023，且非六类 EF |
| [Analysis of China’s Embodied Ecological Footprint and Its Flows among Economic Sectors per Unit of Currency Production](https://www.mdpi.com/2073-445X/12/1/41)，Land 2023, 12(1):41 | 中国 2005/2010/2015；39 部门 | 开放全文 | 环境扩展 IO、直接/总污染系数、部门间隐含 EF 流 | 年份为 2005/2010/2015；Data Availability 为 “Not applicable”，未提供可下载 DPC/TPC 矩阵 |

此外，2018/2020 中国省级 MRIO 数据集有 31 省 42 部门经济表；2017/2018 CEEIO 的 45/91/153 部门表可支持能源与排放核算，但不能单独给出六类生态足迹。

## 2. 当前缺口

阶段 D 需要同地区、同年、同账户版本的**分行业直接生态足迹向量**，或能复现它的合格矩阵。现有公开资料缺少以下至少一项：

- 分行业六类地类直接占用（耕地、草地、林地、渔场、建设用地、碳吸收地）；
- 分行业能源消费/直接碳排放与 NEFBA 六类地类的转换；
- 非竞争型投入产出表的进口中间投入矩阵；
- 调整因子、最终需求范围、部门分类和价格基期；
- 与 NEFBA 2026 或所选历史账户版本的可比口径。

因此不能把全国总 EF 按增加值比例分摊后称为“产业实测效率”，也不能用 1997/2005/2015 年论文结果代替 2018/2020/2023 年结果。

## 3. 请优先下载的官方表与论文

### 3.1 官方投入产出表（优先）

1. 国家统计局：[《中国投入产出表 2018》](https://data.oversea.cnki.net/yearBook/single?id=N2021030173)（CNKI 年鉴库 `N2021030173`；153×153 产品部门，含竞争型/供给使用表）。
2. 国家统计局：[《2017 年和 2018 年中国非竞争型投入产出表》](https://data.oversea.cnki.net/yearBook/single?id=N2022010316)（CNKI 年鉴库 `N2022010316`；含进口品中间使用与最终使用区分）。
3. 国家统计局：[《中国投入产出表 2020》](https://data.oversea.cnki.net/yearBook/single?id=N2023010094)（CNKI 年鉴库 `N2023010094`；竞争型、非竞争型与供给使用表）。
4. 国家统计局：[《中国地区投入产出表 2017》](https://data.oversea.cnki.net/yearBook/single?id=N2020090334)（CNKI 年鉴库 `N2020090334`）；福建投入产出表未检索到直接公开入口，需在 CNKI 年鉴库或福建省统计局检索。如只能取得全国表，D 先做全国三次产业研究，不冒充福建。

### 3.2 官方能源与土地数据（与 IO 同年）

1. [《中国能源统计年鉴 2018》](https://data.oversea.cnki.net/area/yearBook/single?dcode=D22&id=N2019080025&nav=&pinyinCode=YCXME) 或 2020：分行业能源消费量、燃料品种、折标煤系数。
2. [《中国统计年鉴 2018》](https://www.stats.gov.cn/sj/ndsj/2018/indexch.htm) 或 [2020](https://www.stats.gov.cn/sj/ndsj/2020/indexch.htm)：土地利用、农业、林业、牧业、渔业和建设用地相关表。
3. [《中国农村统计年鉴 2018》](https://data.oversea.cnki.net/trade/yearBook/single?zcode=Z013&id=N2019030220&pinyinCode=YMCTJ)（农业统计年鉴的对应资料）：分作物/畜产品产量与面积。
4. [NEFBA 2026](https://footprint.info.yorku.ca/files/2026/04/NEFBA_Data_global_national_ecological_footprint_biocapacity.xlsx)：对应年份六类均衡因子、产量因子和世界单产，以及账户版本说明。

### 3.3 CNKI 方法论文（可下载全文）

1. 曹淑艳, 谢高地. [基于投入产出分析的中国生态足迹模型](https://www.ecologica.cn/stxb/article/abstract/1000-0933200704-1499-09)[J]. 生态学报, 2007, 27(4):1499–1507.
2. 刘建兴, 等. [中国三大产业生态足迹的投入产出分析](https://en.cnki.com.cn/Article_en/CJFDTOTAL-TRYJ200702068.htm)[J]. 生态环境, 2007, 16(2):613–616.
3. 赖力, 黄贤金, 刘伟良, 等. [基于投入产出技术的区域生态足迹调整分析——以 2002 年江苏省经济为例](https://www.ecologica.cn/stxb/article/abstract/1000-0933200604-1285-08)[J]. 生态学报, 2006, 26(4):1285–1292.
4. 贺成龙, 吴建华, 刘文莉. [改进投入产出法在生态足迹中的应用](https://www.resci.cn/CN/Y2008/V30/I12/1933)[J]. 资源科学, 2008, 30(12):1933–1939.（仓库已有全文）
5. Bicknell et al. 1998；Ferng 2001/2002（上游方法原文，当前只确认贺文引用，未核读全文）。

### 3.4 阶段 E 还需的约束证据

- 就业、投资、能耗等约束的数值、单位、年份、价格基期和来源；
- 各产业调整上下限、目标函数或外部评审依据；
- 若只做通用外生情景，需明确不包含产业调整，且 `validationStatus` 不得为 `verified`。

## 4. 检索词

`中国 2020 非竞争型投入产出表 行业 生态足迹 直接系数`；`福建省 投入产出表 2020 行业 生态足迹`；`三次产业 生态足迹 投入产出 福建`；`行业土地足迹 投入产出 中国`；`China land footprint 2017 input-output sectors dataset`；`China 2018 land use MRIO 42 sectors dataset`。

## 5. 收到资料后的验收顺序

1. 核对题名、作者、年份、DOI/官方版本、部门分类、价格基期、单位和许可；
2. 逐项复算至少一个产业/年份，确认直接足迹向量与 IO 行列和、进口处理和最终需求范围；
3. 先实现 `industry_allocation` 数据契约和守恒校验，再决定是否接入区域页；
4. D 通过前不输出产业效率排名；E 不启用含 `sectorId` 的产业情景。
