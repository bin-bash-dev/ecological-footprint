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
      }
    ]
  };
}));
