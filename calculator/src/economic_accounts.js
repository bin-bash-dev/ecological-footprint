/* 自动生成：tools/build_economic.js；请勿手改。数据来源见 data/economic/。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.EF = root.EF || {}; root.EF.economicAccounts = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return {
    "schemaVersion": "ef-economic-accounts/v1",
    "revisionPolicy": "latest-official-at-cutoff",
    "dataCutoffAt": "2026-12-16",
    "nefbaReference": {
      "accountEdition": "NEFBA 2026",
      "sourceId": "nefba-2026-workbook",
      "baselineSourceId": "nefba-2026-baseline",
      "country": "china",
      "years": [
        2023,
        2024
      ],
      "completeYears": [
        2023
      ],
      "estimatedTotalOnlyYears": [
        2024
      ],
      "publishedPerCapitaTolerance": 0.02,
      "componentIdentityTolerance": 1e-9
    },
    "canonicalIndex": {
      "CN|2018|total|current|three-sectors-2018": "nbs-gdp-2018-revised-20191122",
      "CN|2019|total|current|three-sectors-2018": "nbs-gdp-2019-final-20201230",
      "CN|2020|total|current|three-sectors-2018": "nbs-gdp-2020-final-20211217",
      "CN|2021|total|current|three-sectors-2018": "nbs-gdp-2021-final-20221227",
      "CN|2022|total|current|three-sectors-2018": "nbs-gdp-2022-final-20231229",
      "CN|2023|total|current|three-sectors-2018": "nbs-gdp-2023-revised-20241227",
      "CN|2024|total|current|three-sectors-2018": "nbs-gdp-2024-final-20251226"
    },
    "accounts": [
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2018,
        "aggregation": "total",
        "gdp": {
          "value": 919281,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "revised",
          "releaseId": "nbs-gdp-2018-revised-20191122",
          "publishedAt": "2019-11-22",
          "constantGrowthRatePct": null,
          "constantGrowthBaseYear": null
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 64745
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 364835
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 489701
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2018-revised-20191122",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [
          "gdp.constantGrowthRatePct",
          "gdp.constantGrowthBaseYear"
        ],
        "notes": [
          "第四次全国经济普查后修订；公告未发布对应实际增速，仅作序列基期。"
        ]
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2019,
        "aggregation": "total",
        "gdp": {
          "value": 986515,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2019-final-20201230",
          "publishedAt": "2020-12-30",
          "constantGrowthRatePct": 6,
          "constantGrowthBaseYear": 2015
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 70474
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 380671
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 535371
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2019-final-20201230",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": [
          "官方整数分项合计比总量多 1 亿元，属于公布修约差，保留并记录容差。"
        ],
        "sectorSumTolerance": 1
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2020,
        "aggregation": "total",
        "gdp": {
          "value": 1013567,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2020-final-20211217",
          "publishedAt": "2021-12-17",
          "constantGrowthRatePct": 2.2,
          "constantGrowthBaseYear": 2015
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 78031
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 383562
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 551974
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2020-final-20211217",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": []
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2021,
        "aggregation": "total",
        "gdp": {
          "value": 1149237,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2021-final-20221227",
          "publishedAt": "2022-12-27",
          "constantGrowthRatePct": 8.4,
          "constantGrowthBaseYear": 2020
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 83216
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 451544
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 614476
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2021-final-20221227",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": [
          "官方整数分项合计比总量少 1 亿元，属于公布修约差，保留并记录容差。"
        ],
        "sectorSumTolerance": 1
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2022,
        "aggregation": "total",
        "gdp": {
          "value": 1204724,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2022-final-20231229",
          "publishedAt": "2023-12-29",
          "constantGrowthRatePct": 3,
          "constantGrowthBaseYear": 2020
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 88207
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 473790
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 642727
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2022-final-20231229",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": []
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2023,
        "aggregation": "total",
        "gdp": {
          "value": 1294272,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "revised",
          "releaseId": "nbs-gdp-2023-revised-20241227",
          "publishedAt": "2024-12-27",
          "constantGrowthRatePct": null,
          "constantGrowthBaseYear": null
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 89169
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 475936
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 729167
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2023-revised-20241227",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [
          "gdp.constantGrowthRatePct",
          "gdp.constantGrowthBaseYear"
        ],
        "notes": [
          "修订公告未发布对应的官方实际增速；不得沿用初步核算的 5.2%，2.7% 是现价总量修订幅度。"
        ]
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2024,
        "aggregation": "total",
        "gdp": {
          "value": 1348066,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2024-final-20251226",
          "publishedAt": "2025-12-26",
          "constantGrowthRatePct": 5,
          "constantGrowthBaseYear": 2020
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 91636
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 490305
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 766125
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2024-final-20251226",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": [
          "现价总量与不变价增速分列；2020 基期只描述实际增速，不把现价金额标成 2020 年不变价。"
        ]
      }
    ],
    "growthLinks": [
      {
        "fromYear": 2018,
        "toYear": 2019,
        "baseYear": 2015,
        "ratePct": 6,
        "releaseId": "nbs-gdp-2019-final-20201230",
        "releaseStage": "final",
        "publishedAt": "2020-12-30",
        "sourceId": "nbs-gdp-2019-final-20201230",
        "dataCutoffAt": "2026-12-16"
      },
      {
        "fromYear": 2019,
        "toYear": 2020,
        "baseYear": 2015,
        "ratePct": 2.2,
        "releaseId": "nbs-gdp-2020-final-20211217",
        "releaseStage": "final",
        "publishedAt": "2021-12-17",
        "sourceId": "nbs-gdp-2020-final-20211217",
        "dataCutoffAt": "2026-12-16"
      },
      {
        "fromYear": 2020,
        "toYear": 2021,
        "baseYear": 2020,
        "ratePct": 8.4,
        "releaseId": "nbs-gdp-2021-final-20221227",
        "releaseStage": "final",
        "publishedAt": "2022-12-27",
        "sourceId": "nbs-gdp-2021-final-20221227",
        "dataCutoffAt": "2026-12-16"
      },
      {
        "fromYear": 2021,
        "toYear": 2022,
        "baseYear": 2020,
        "ratePct": 3,
        "releaseId": "nbs-gdp-2022-final-20231229",
        "releaseStage": "final",
        "publishedAt": "2023-12-29",
        "sourceId": "nbs-gdp-2022-final-20231229",
        "dataCutoffAt": "2026-12-16"
      }
    ],
    "decoupling": {
      "seriesStart": 2018,
      "seriesEnd": 2022,
      "accountEdition": "NEFBA 2026",
      "gapYears": [
        {
          "year": 2023,
          "reason": "2023修订公告未发布对应实际增速，未沿用初步核算5.2%"
        }
      ]
    },
    "releases": [
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2023,
        "aggregation": "total",
        "gdp": {
          "value": 1260582,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "initial",
          "releaseId": "nbs-gdp-2023-initial-20240118",
          "publishedAt": "2024-01-18",
          "constantGrowthRatePct": 5.2,
          "constantGrowthBaseYear": 2020
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 89755
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 482589
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 688238
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2023-initial-20240118",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": [
          "仅作发布版本对照；不得与修订记录跨版本补字段。"
        ]
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2023,
        "aggregation": "total",
        "gdp": {
          "value": 1294272,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "revised",
          "releaseId": "nbs-gdp-2023-revised-20241227",
          "publishedAt": "2024-12-27",
          "constantGrowthRatePct": null,
          "constantGrowthBaseYear": null
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 89169
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 475936
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 729167
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2023-revised-20241227",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [
          "gdp.constantGrowthRatePct",
          "gdp.constantGrowthBaseYear"
        ],
        "notes": [
          "修订公告未发布对应的官方实际增速；不得沿用初步核算的 5.2%，2.7% 是现价总量修订幅度。"
        ]
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2024,
        "aggregation": "total",
        "gdp": {
          "value": 1348066,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2024-final-20251226",
          "publishedAt": "2025-12-26",
          "constantGrowthRatePct": 5,
          "constantGrowthBaseYear": 2020
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 91636
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 490305
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 766125
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2024-final-20251226",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": [
          "现价总量与不变价增速分列；2020 基期只描述实际增速，不把现价金额标成 2020 年不变价。"
        ]
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2018,
        "aggregation": "total",
        "gdp": {
          "value": 919281,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "revised",
          "releaseId": "nbs-gdp-2018-revised-20191122",
          "publishedAt": "2019-11-22",
          "constantGrowthRatePct": null,
          "constantGrowthBaseYear": null
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 64745
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 364835
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 489701
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2018-revised-20191122",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [
          "gdp.constantGrowthRatePct",
          "gdp.constantGrowthBaseYear"
        ],
        "notes": [
          "第四次全国经济普查后修订；公告未发布对应实际增速，仅作序列基期。"
        ]
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2019,
        "aggregation": "total",
        "gdp": {
          "value": 986515,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2019-final-20201230",
          "publishedAt": "2020-12-30",
          "constantGrowthRatePct": 6,
          "constantGrowthBaseYear": 2015
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 70474
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 380671
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 535371
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2019-final-20201230",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": [
          "官方整数分项合计比总量多 1 亿元，属于公布修约差，保留并记录容差。"
        ],
        "sectorSumTolerance": 1
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2020,
        "aggregation": "total",
        "gdp": {
          "value": 1013567,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2020-final-20211217",
          "publishedAt": "2021-12-17",
          "constantGrowthRatePct": 2.2,
          "constantGrowthBaseYear": 2015
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 78031
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 383562
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 551974
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2020-final-20211217",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": []
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2021,
        "aggregation": "total",
        "gdp": {
          "value": 1149237,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2021-final-20221227",
          "publishedAt": "2022-12-27",
          "constantGrowthRatePct": 8.4,
          "constantGrowthBaseYear": 2020
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 83216
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 451544
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 614476
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2021-final-20221227",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": [
          "官方整数分项合计比总量少 1 亿元，属于公布修约差，保留并记录容差。"
        ],
        "sectorSumTolerance": 1
      },
      {
        "region": {
          "id": "CN",
          "name": "中国",
          "level": "country",
          "parentId": null
        },
        "year": 2022,
        "aggregation": "total",
        "gdp": {
          "value": 1204724,
          "unit": "亿元",
          "currency": "CNY",
          "priceMode": "current",
          "baseYear": null,
          "releaseStage": "final",
          "releaseId": "nbs-gdp-2022-final-20231229",
          "publishedAt": "2023-12-29",
          "constantGrowthRatePct": 3,
          "constantGrowthBaseYear": 2020
        },
        "sectors": [
          {
            "sectorId": "primary",
            "sectorName": "第一产业",
            "valueAdded_亿元": 88207
          },
          {
            "sectorId": "secondary",
            "sectorName": "第二产业",
            "valueAdded_亿元": 473790
          },
          {
            "sectorId": "tertiary",
            "sectorName": "第三产业",
            "valueAdded_亿元": 642727
          }
        ],
        "population": null,
        "sourceId": "nbs-gdp-2022-final-20231229",
        "classification": "three-sectors-2018",
        "status": "official",
        "missing": [],
        "notes": []
      }
    ],
    "sources": [
      {
        "id": "nbs-gdp-2023-initial-20240118",
        "title": "2023年四季度和全年国内生产总值初步核算结果",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/sj/zxfb/202401/t20240118_1946691.html",
        "sourceType": "official-web",
        "version": "2023年GDP初步核算",
        "releaseId": "nbs-gdp-2023-initial-20240118",
        "publishedAt": "2024-01-18",
        "dataYears": [
          2023
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nbs-gdp-2023-revised-20241227",
        "title": "国家统计局关于修订2023年国内生产总值数据的公告",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/sj/zxfb/202412/t20241227_1957915.html",
        "sourceType": "official-web",
        "version": "2023年GDP修订（第五次全国经济普查与自有住房服务核算改革）",
        "releaseId": "nbs-gdp-2023-revised-20241227",
        "publishedAt": "2024-12-27",
        "dataYears": [
          2023
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nbs-gdp-2024-final-20251226",
        "title": "国家统计局关于2024年国内生产总值最终核实的公告",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/xxgk/sjfb/zxfb2020/202512/t20251226_1962144.html",
        "sourceType": "official-web",
        "version": "2024年GDP最终核实",
        "releaseId": "nbs-gdp-2024-final-20251226",
        "publishedAt": "2025-12-26",
        "dataYears": [
          2024
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nbs-constant-price-method-20241220",
        "title": "不变价核算方法",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/zs/tjws/zytjzbqs/gnsczz/202412/t20241220_1957808.html",
        "sourceType": "official-method",
        "version": "不变价核算方法说明",
        "releaseId": null,
        "publishedAt": "2024-12-20",
        "dataYears": [],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方方法链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nefba-2026-workbook",
        "title": "National Ecological Footprint and Biocapacity Accounts, Edition 2026 (1961-2025)",
        "publisher": "York University & University of Iceland for Footprint Data Foundation",
        "url": "https://footprint.info.yorku.ca/files/2026/04/NEFBA_Data_global_national_ecological_footprint_biocapacity.xlsx",
        "sourceType": "research-data",
        "version": "Edition 2026; results and metadata version 1.0",
        "releaseId": "NEFBA-2026-1.0",
        "publishedAt": null,
        "dataYears": [
          2023,
          2024
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "CC BY-SA 4.0",
        "readingStatus": "full-text",
        "sha256": "26e4f5c78d9fe20cb5cd51c073815157566711b53278a1f9118d7726ab60ad1b",
        "hashScope": "original-file-bytes"
      },
      {
        "id": "nefba-2026-baseline",
        "title": "NEFBA 2026 世界与中国 2018—2025 基线 JSON",
        "publisher": "本项目派生；原始发布方为 Footprint Data Foundation",
        "url": "https://footprint.info.yorku.ca/files/2026/04/NEFBA_Data_global_national_ecological_footprint_biocapacity.xlsx",
        "sourceType": "derived-data",
        "version": "Edition 2026; baseline JSON",
        "releaseId": "NEFBA-2026-1.0",
        "publishedAt": null,
        "dataYears": [
          2023,
          2024
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "CC BY-SA 4.0",
        "readingStatus": "full-text",
        "sha256": "12967d2b02902bdf381b86285ef5dcb5bc794c6ef6cdb83f989a025f6a827558",
        "hashScope": "derived-file-bytes"
      },
      {
        "id": "nefba-2026-release-notes",
        "title": "NEFBA 2026 Release Notes",
        "publisher": "York University Ecological Footprint Initiative",
        "url": "https://footprint.info.yorku.ca/files/2026/04/NEFBA_ReleaseNotes.pdf",
        "sourceType": "method-guide",
        "version": "Edition 2026 release notes",
        "releaseId": "NEFBA-2026-1.0",
        "publishedAt": null,
        "dataYears": [
          2023,
          2024
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "方法链接引用；权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "xue-2015-fujian-edgdp",
        "title": "福建省万元GDP生态赤字动态变化及影响因素研究",
        "publisher": "安徽农业科学 43(27):296-298",
        "url": "https://doi.org/10.13989/j.cnki.0517-6611.2015.27.110",
        "sourceType": "paper",
        "version": "2015年期刊原文",
        "releaseId": "10.13989/j.cnki.0517-6611.2015.27.110",
        "publishedAt": null,
        "dataYears": [
          2004,
          2005,
          2006,
          2007,
          2008,
          2009,
          2010,
          2011,
          2012,
          2013
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "版权归原权利人；全文仅保留在本地忽略目录",
        "readingStatus": "full-text",
        "sha256": "d0fb819d7a4079dd97e282c7d0ef5205b09f0895cd4a5cf703830fcbaa0497e5",
        "hashScope": "original-file-bytes",
        "replication": {
          "status": "missing-input",
          "formula": "EDGDP=(EF-EC)/GDP",
          "unit": "gha/万元",
          "missing": [
            "EF_gha",
            "EC_gha"
          ],
          "note": "表1只公布GDP与已计算的EDGDP；反推EF-EC不是独立复算。居民消费量未做进出口调整，不作为2026账户预期值。"
        }
      },
      {
        "id": "nbs-gdp-2018-revised-20191122",
        "title": "国家统计局关于修订2018年国内生产总值数据的公告",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/sj/zxfb/202302/t20230203_1900533.html",
        "sourceType": "official-web",
        "version": "2018年GDP修订（第四次全国经济普查）",
        "releaseId": "nbs-gdp-2018-revised-20191122",
        "publishedAt": "2019-11-22",
        "dataYears": [
          2018
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nbs-gdp-2019-final-20201230",
        "title": "国家统计局关于2019年国内生产总值（GDP）最终核实的公告",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/xxgk/sjfb/zxfb2020/202012/t20201230_1811898.html",
        "sourceType": "official-web",
        "version": "2019年GDP最终核实",
        "releaseId": "nbs-gdp-2019-final-20201230",
        "publishedAt": "2020-12-30",
        "dataYears": [
          2019
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nbs-gdp-2020-final-20211217",
        "title": "国家统计局关于2020年国内生产总值最终核实的公告",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/xxgk/sjfb/zxfb2020/202112/t20211217_1825447.html",
        "sourceType": "official-web",
        "version": "2020年GDP最终核实",
        "releaseId": "nbs-gdp-2020-final-20211217",
        "publishedAt": "2021-12-17",
        "dataYears": [
          2020
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nbs-gdp-2021-final-20221227",
        "title": "国家统计局关于2021年国内生产总值最终核实的公告",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/xxgk/sjfb/zxfb2020/202212/t20221227_1891261.html",
        "sourceType": "official-web",
        "version": "2021年GDP最终核实",
        "releaseId": "nbs-gdp-2021-final-20221227",
        "publishedAt": "2022-12-27",
        "dataYears": [
          2021
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      },
      {
        "id": "nbs-gdp-2022-final-20231229",
        "title": "国家统计局关于2022年国内生产总值最终核实的公告",
        "publisher": "国家统计局",
        "url": "https://www.stats.gov.cn/sj/zxfb/202312/t20231229_1946058.html",
        "sourceType": "official-web",
        "version": "2022年GDP最终核实",
        "releaseId": "nbs-gdp-2022-final-20231229",
        "publishedAt": "2023-12-29",
        "dataYears": [
          2022
        ],
        "accessedAt": "2026-12-16",
        "dataCutoffAt": "2026-12-16",
        "license": "官方数值与链接引用；网站内容权利归原发布方",
        "readingStatus": "full-text",
        "sha256": null,
        "hashScope": "not-archived"
      }
    ]
  };
}));
