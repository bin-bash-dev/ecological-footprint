# Ecological Footprint: Calculator and Research Reports

[简体中文](README.md) | English

A zero-build, dependency-free ecological footprint calculator for high-school classrooms, personal use, and regional accounting, with method notes and source-verification reports on three Fujian studies. The reports are written in Chinese.

**Online version:** [open the hosted calculator](https://bin-bash-dev.github.io/ecological-footprint/)

[![CI](https://github.com/bin-bash-dev/ecological-footprint/actions/workflows/ci.yml/badge.svg)](https://github.com/bin-bash-dev/ecological-footprint/actions/workflows/ci.yml)
[![Code license: MIT](https://img.shields.io/badge/code-MIT-blue.svg)](LICENSE)
[![Docs license: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](LICENSE-CC-BY-SA-4.0)

![High-school classroom view](calculator/screenshots/00-classroom-default.png)

## What is in this repository

- **Calculator**: decoupled pure calculation services behind six pages: high-school classroom, personal, regional, case reproduction, parameter library, and method notes.
- **Research reports**: concepts, calculation methods, data provenance, step-by-step re-calculations of three Fujian papers, and corrections based on the 2026 National Footprint and Biocapacity Accounts.
- **Data and verification**: 338 parameters (including 17 explicitly marked missing), 294 unit, property, style & architecture contract tests, and 31 Chromium interaction paths.

Current application version: `1.1.0`. Interface, parameters, printing and exports share one version; NEFBA and other source editions remain independent.

The simple and detailed editions keep separate Personal and Regional inputs. The simple Personal page adjusts five food groups, travel mode and electricity, with all unasked items explicitly estimated from urban references and account calibration. Simple Regional separates local production, direct household consumption and verified energy evidence from the national whole-account fallback used when the local consumption account is incomplete; local subtotals are never added to that fallback. The detailed edition adds full-consumption trade accounting while retaining the full PR #24 classroom, research inventory, cross-scale regional accounting, observed days, economic extensions, cases, parameters and method pages. Detailed missing values remain explicit; carbon biocapacity is not applicable rather than zero.

## Pages

| Page | What it does |
|---|---|
| Personal (high-school classroom) | Simple: five canteen sliders, travel and electricity, complete labeled estimates and a compact diagram. Detailed: the original nine foods, distance, defaults, activity/six-category views, actions, scenarios, diagram and sources. |
| Personal | Quick questionnaire or detailed inventory; six-category footprint, Earths, overshoot day, pressure indicators, annual/average-day views, and carbon inventory |
| Regional | Simple: local evidence and coverage gaps plus a national whole-account fallback and scenario balance. Detailed: person/city/China, production/mixed/full-consumption accounts, six-category supply and demand, observed days, economic and independent extensions. |
| Case reproduction | Original data and step-by-step corrections for Sanming 2020, Fujian 2006–2010, and Changting 2000–2005 |
| Parameter library | 338 parameters with value, unit, data year, source, link, confidence, and notes; searchable and filterable |
| About | Method, application version, carbon conversion, personal allocation, regional boundaries, scope, and sources |

See the [calculator manual](calculator/README.md) for interaction details, calculation conventions, and known limitations (Chinese).

## Quick start

The hosted version is linked above. To use it locally, no installation, build, CDN, or network access is required. After cloning or downloading the repository, open [calculator/index.html](calculator/index.html) in a modern browser; double-clicking the file works.

For a local HTTP server:

```bash
cd calculator
python3 -m http.server 8765 --bind 127.0.0.1
# Open http://127.0.0.1:8765/index.html
```

Unit tests need Node.js 20+:

```bash
cd calculator
node --test
```

Browser verification needs Chromium. The procedure is in the [calculator manual](calculator/README.md#浏览器验证); the current suite covers both HTTP and `file://`.

## Repository layout

```text
.
├─ calculator/                 Zero-build calculator; entry point calculator/index.html
├─ docs/                       Research reports and PDF / HTML exports
├─ .github/workflows/ci.yml    Tests and Pages deployment
├─ README.md / README.en.md
├─ ARCHITECTURE.md             Modules, data flow, and constraints
├─ CONTRIBUTING.md             Development, tests, and data rules
├─ AGENTS.md                   Project conventions for coding agents
├─ LICENSE                     MIT (source code)
└─ LICENSE-CC-BY-SA-4.0        CC BY-SA 4.0 (documents, reports, derived NEFBA data)
```

`calculator/` remains a self-contained directory; the repository root is not the web entry point. `calculator/tests/` holds unit tests and `calculator/tools/` holds the browser-check script.

## Research reports

| Document | Contents |
|---|---|
| [Ecological Footprint: A Longitudinal and Cross-Sectional Analysis](docs/生态足迹_横纵分析报告.md) | Conceptual history, evolution, comparison of methods, and literature review; [HTML](docs/生态足迹_横纵分析报告.html) / [PDF](docs/生态足迹_横纵分析报告.pdf) |
| [Principles, Calculations, and Data](docs/生态足迹_原理计算与数据专题.md) | The three coefficients, calculation steps, data inventory, personal and regional routes, and common errors; [HTML](docs/生态足迹_原理计算与数据专题.html) / [PDF](docs/生态足迹_原理计算与数据专题.pdf) |
| [Data Provenance of Three Fujian Studies](docs/生态足迹_原始论文数据来源考证.md) | Data sources, conventions, and corrections for the Zheng, Qi, and Ma papers; [HTML](docs/生态足迹_原始论文数据来源考证.html) / [PDF](docs/生态足迹_原始论文数据来源考证.pdf) |
| [Corrections and Extensions](docs/生态足迹_纠错与扩充分析报告.md) | The 2026 accounts, step-by-step re-calculations, calculator implementation, parameter tables, and verification |
| [High-School Formula Sheet](docs/生态足迹计算公式_高中版.pdf) | Formulas and conversions for classroom use (PDF) |

See [docs/README.md](docs/README.md) for the reading order. The calculator's own algorithm and data manual is [算法、数据来源与原理说明](calculator/算法_数据来源与原理说明.md) (Chinese).

## Data, reproducibility, and third-party files

- The [NEFBA 2026 workbook](calculator/data/NEFBA_2026_public.xlsx) and [baseline JSON](calculator/data/baselines_2026.json) are included. NEFBA data and derived data are licensed CC BY-SA 4.0.
- The two original PDFs from the Ministry of Ecology and Environment (MEE; one jointly with the National Bureau of Statistics) and the full extracted guide text are **not** included, because the official [website statement](https://mee.gov.cn/home/wzsm) restricts redistribution. The calculator and tests do not read these files.
- Official links, SHA-256 hashes, the NEFBA citation, and modification notes are in [calculator/data/README.md](calculator/data/README.md).
- [src/accounts_2026.js](calculator/src/accounts_2026.js) is generated from the baseline JSON by [tools/build_accounts.js](calculator/tools/build_accounts.js); do not edit it by hand.

## Development and verification

- Unit, property, economic-data, style & architecture tests: `cd calculator && node --test` (currently 200).
- Browser verification: `calculator/tools/browser_check.cjs` (currently 31 paths). It covers the simple/detailed shell, theme and font-scale controls, the three-step simple personal and regional views, the detailed classroom questionnaire, the Changting economy page, personal research, regional accounting, decoupling, scenarios, observed-day views, export, print and mobile layouts.
- Pushes to `main` deploy `calculator/` to GitHub Pages after all tests pass: <https://bin-bash-dev.github.io/ecological-footprint/>.
- Module boundaries, script order, and state conventions: [ARCHITECTURE.md](ARCHITECTURE.md).
- Change process, test requirements, and data rules: [CONTRIBUTING.md](CONTRIBUTING.md).
- Coding agents should read [AGENTS.md](AGENTS.md) first.

## License

Different parts of this repository use different licenses:

| Content | License |
|---|---|
| Source code (`.js`, `.cjs`, `.css`, scripts/styles inside HTML) and configuration files | [MIT](LICENSE) |
| Reports, README files, AGENTS, architecture/contributing documents, and explanatory text in the UI | [CC BY-SA 4.0](LICENSE-CC-BY-SA-4.0) |
| NEFBA 2026 workbook, baseline JSON, and derived data files | CC BY-SA 4.0 (original license; attribution and ShareAlike required) |
| Cited papers, statistical material, and MEE documents | Remain with their respective rights holders; this repository does not relicense them |

Where a file contains both original code and NEFBA-derived data, the code is MIT and the data remains CC BY-SA 4.0. See [calculator/data/README.md](calculator/data/README.md) for NEFBA attribution and source links. GitHub's automatic license detection may show only the root MIT license or may show “Other”; that does not mean the documents or data are MIT. This section and the two license files are authoritative.

## Note

This project is for research, teaching, and method demonstration. Its results do not replace the official accounts. The calculator manual and algorithm notes list calculation conventions, parameter years, and known limitations.
