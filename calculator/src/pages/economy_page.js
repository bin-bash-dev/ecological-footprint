/* 生态足迹计算器 · 经济页面（economy_page.js）：占比用 SVG 饼图、对比用多指标分组柱状图；简略版精简呈现，详细版含公式、完整数据与考证 */
(function (root) {
  'use strict';
  const EF = root.EF = root.EF || {};
  EF.pages = EF.pages || {};

  function create() {
    const U = EF.ui, E = EF.core.changtingEconomy;
    const { el, fmt, pct, icon } = U;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const PIE_COLORS = ['var(--series-1)', 'var(--series-3)', 'var(--series-2)'];
    const LAND_COLORS = { crop: 'var(--land-crop)', grazing: 'var(--land-grazing)', fishing: 'var(--land-fishing)', forest: 'var(--land-forest)', built: 'var(--land-built)', carbon: 'var(--land-carbon)' };
    const FACTOR_COLORS = { techEfficiency: 'var(--series-1)', tertiaryShift: 'var(--series-2)', cleanEnergy: 'var(--series-3)', ecoYield: 'var(--series-4)', gdpGrowthPct: 'var(--series-5)' };
    const paintRange = (input, def) => input.style.setProperty('--fill', ((Number(input.value) - def.min) / (def.max - def.min) * 100).toFixed(2) + '%');

    function svgEl(tag, attrs, kids) {
      const node = root.document.createElementNS(SVG_NS, tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, String(v));
      if (kids) for (const c of Array.isArray(kids) ? kids : [kids]) if (c) node.appendChild(typeof c === 'string' ? root.document.createTextNode(c) : c);
      return node;
    }

    /** 纯 SVG 饼图 + 图例（用于占比展示） */
    function svgPieChart(items, centerLabel, centerValue) {
      const total = items.reduce((s, x) => s + (x.value > 0 ? x.value : 0), 0);
      const cx = 90, cy = 90, r = 74, inner = 38;
      let angle = -Math.PI / 2;
      const slices = items.map((item, idx) => {
        const share = total > 0 ? item.value / total : 0;
        const sweep = share * Math.PI * 2;
        const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
        const x2 = cx + r * Math.cos(angle + sweep), y2 = cy + r * Math.sin(angle + sweep);
        const ix1 = cx + inner * Math.cos(angle + sweep), iy1 = cy + inner * Math.sin(angle + sweep);
        const ix2 = cx + inner * Math.cos(angle), iy2 = cy + inner * Math.sin(angle);
        const large = sweep > Math.PI ? 1 : 0;
        const d = share >= 0.999
          ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
          : `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${inner} ${inner} 0 ${large} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} Z`;
        angle += sweep;
        const color = item.color || PIE_COLORS[idx % PIE_COLORS.length];
        return { ...item, share, color, path: svgEl('path', { d, style: `fill:${color};stroke:var(--surface)`, 'stroke-width': 1.5 }, [svgEl('title', null, `${item.label}：${pct(share, 1)}`)]) };
      });
      const svg = svgEl('svg', { class: 'econ-pie-svg', viewBox: '0 0 180 180', role: 'img', 'aria-label': items.map((x) => `${x.label} ${pct(total > 0 ? x.value / total : 0, 1)}`).join('，') }, [
        ...slices.map((s) => s.path),
        svgEl('text', { x: cx, y: cy - 4, 'text-anchor': 'middle', class: 'econ-pie-center-val' }, centerValue || ''),
        svgEl('text', { x: cx, y: cy + 14, 'text-anchor': 'middle', class: 'econ-pie-center-lbl' }, centerLabel || '')
      ]);
      const legend = el('ul', { class: 'econ-pie-legend' }, slices.map((s) => el('li', null, [
        el('span', { class: 'econ-swatch', style: `background:${s.color}` }),
        el('span', { class: 'econ-leg-name', text: s.label }),
        el('strong', { class: 'econ-leg-val', text: pct(s.share, 1) })
      ])));
      return el('div', { class: 'econ-pie-wrap' }, [svg, legend]);
    }

    /** 纯 SVG 多指标分组柱状图（用于跨地区、跨年份多指标同图对比） */
    function svgGroupedBarChart({ groups, series, yUnit, maxVal, digits = 2 }) {
      const W = 540, H = 240, padL = 46, padR = 16, padT = 22, padB = 42;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      const plotted = groups.map((group) => ({
        ...group,
        bars: series.filter((s) => Number.isFinite(group.values[s.key]))
      })).filter((group) => group.bars.length);
      const allVals = plotted.flatMap((g) => g.bars.map((s) => g.values[s.key]));
      const rawMax = maxVal || Math.max(1, ...allVals);
      const yMax = rawMax * 1.15;
      const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMax * t);
      const groupW = plotW / Math.max(1, plotted.length);
      const barGap = 4;
      const maxBars = Math.max(1, ...plotted.map((g) => g.bars.length));
      const innerW = Math.min(groupW * 0.72, maxBars * 36);
      const barW = Math.max(10, (innerW - barGap * (maxBars - 1)) / maxBars);
      // 柱距小于数值标签宽度时缩小字号，并把相邻柱的标签错开一行，避免数字连成一串
      const dense = barW + barGap < 26;

      const gridNodes = ticks.flatMap((t) => {
        const y = padT + plotH - (t / yMax) * plotH;
        return [
          svgEl('line', { x1: padL, y1: y.toFixed(1), x2: W - padR, y2: y.toFixed(1), class: 'econ-bar-grid' }),
          svgEl('text', { x: padL - 6, y: (y + 4).toFixed(1), 'text-anchor': 'end', class: 'econ-bar-tick' }, t >= 10 ? String(Math.round(t)) : fmt(t, 1))
        ];
      });

      const barNodes = [];
      plotted.forEach((g, gi) => {
        const width = g.bars.length * (barW + barGap) - barGap;
        const gx = padL + gi * groupW + (groupW - width) / 2;
        g.bars.forEach((s, si) => {
          const val = g.values[s.key];
          const x = gx + si * (barW + barGap);
          const h = Math.max(2, (val / yMax) * plotH);
          const y = padT + plotH - h;
          barNodes.push(svgEl('rect', { x: x.toFixed(1), y: y.toFixed(1), width: barW.toFixed(1), height: h.toFixed(1), rx: 3, style: `fill:${s.color}` }, [svgEl('title', null, `${g.label} · ${s.label}：${fmt(val, digits)}${s.unit || ''}`)]));
          const labelY = y - 4 - (dense && si % 2 === 1 ? 10 : 0);
          barNodes.push(svgEl('text', { x: (x + barW / 2).toFixed(1), y: labelY.toFixed(1), 'text-anchor': 'middle', class: dense ? 'econ-bar-val is-dense' : 'econ-bar-val' }, fmt(val, digits)));
        });
        barNodes.push(svgEl('text', { x: (padL + gi * groupW + groupW / 2).toFixed(1), y: (H - 14).toFixed(1), 'text-anchor': 'middle', class: 'econ-bar-cat' }, g.label));
      });

      const svg = svgEl('svg', { class: 'econ-bar-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${plotted.map((g) => g.label).join('、')}多指标柱状对比` }, [
        ...gridNodes,
        svgEl('line', { x1: padL, y1: padT + plotH, x2: W - padR, y2: padT + plotH, class: 'econ-bar-axis' }),
        yUnit ? svgEl('text', { x: padL, y: 12, class: 'econ-bar-unit' }, yUnit) : null,
        ...barNodes
      ]);
      const legend = el('div', { class: 'econ-bar-legend' }, series.map((s) => el('span', { class: 'econ-bar-leg-item' }, [
        el('span', { class: 'econ-swatch', style: `background:${s.color}` }),
        el('span', { text: s.label })
      ])));
      return el('div', { class: 'econ-bar-wrap' }, [legend, svg]);
    }

    function quadrantCard() {
      const row = E.getHistorySeries().find((r) => r.year === 2003);
      const { wanYuan } = E.COMPARE_2003.find((r) => r.id === 'changting');
      const position = E.locateQuadrant(row.deficit, wanYuan);
      const cell = (ecology, efficiency, example, arrow = false) => {
        const here = position.ecology === ecology && position.efficiency === efficiency;
        return el('td', { class: here ? 'is-case' : null }, [
          here ? el('strong', { text: '长汀 · 2003' }) : null,
          el('span', { text: example }),
          arrow ? el('span', { class: 'econ-path-arrow', 'aria-hidden': 'true', text: '↓' }) : null
        ]);
      };
      const matrix = el('table', { class: 'econ-matrix', 'aria-label': '生态盈亏与生态效率四象限' }, [
        el('thead', null, [el('tr', null, [
          el('th', { text: '盈亏' }),
          el('th', { scope: 'col', text: '低效率' }),
          el('th', { scope: 'col', text: '高效率' })
        ])]),
        el('tbody', null, [
          el('tr', null, [
            el('th', { scope: 'row', text: '盈余' }),
            cell('盈余', '低效率', '低水平生态盈余', true),
            cell('盈余', '高效率', '技术先进，资源充足')
          ]),
          el('tr', null, [
            el('th', { scope: 'row', text: '赤字' }),
            cell('赤字', '低效率', '单位产出消耗大'),
            cell('赤字', '高效率', '效率高，消费仍超载')
          ])
        ])
      ]);
      return U.card({ title: '生态盈亏 × 生态效率', icon: 'target', class: 'econ-card econ-quadrant' }, [
        el('div', { class: 'econ-two-col' }, [
          matrix,
          el('div', { class: 'econ-reading' }, [
            el('p', null, [el('strong', { text: '看盈亏　' }), `人均足迹为 ${fmt(row.total_published, 3)}，人均承载力只有 ${fmt(row.bc_deducted, 3)}，相差 ${fmt(row.deficit, 3)} gha/人。`]),
            el('p', null, [el('strong', { text: '看效率　' }), `每创造 1 万元 GDP 需占用 ${fmt(wanYuan, 2)} gha，高于福建同期平均的 ${fmt(E.EFFICIENCY_REF, 2)} gha。占用越少，效率越高。`]),
            el('p', { class: 'econ-chart-takeaway', text: `2003 年长汀处于左下象限：${position.efficiency}生态${position.ecology}。` })
          ])
        ]),
        el('p', { class: 'econ-path', text: '↓ 示意路径：经济增长快于效率改善，足迹一旦超过承载力，盈余就会转为赤字。长汀在 2000—2005 年均为赤字。' })
      ]);
    }

    /** 叙事章节标题：沿用经济页既有字号、色彩与卡片间距，不引入新的视觉体系 */
    function chapter(number, title, children) {
      return el('section', { class: 'econ-chapter', 'aria-label': title }, [
        el('div', { class: 'econ-chapter-head' }, [
          el('span', { class: 'econ-chapter-no', text: number }),
          el('h3', { class: 'econ-chapter-title', text: title })
        ]),
        ...children
      ]);
    }

    const SECTOR_TEXT = [
      '农、林、牧、渔业提供食物和原料，直接依赖耕地、林地和水域。',
      '工业和建筑业把原料变成产品和建筑，生产能耗影响碳足迹。',
      '交通、商贸、旅游等服务业创造收入和就业，出行与场所运营也消耗资源。'
    ];

    const takeaway = (text) => el('p', { class: 'econ-chart-takeaway', text });
    const labelled = (label, text) => el('p', null, [el('strong', { text: label + '　' }), text]);

    function sectorIntro(rows) {
      return el('div', { class: 'econ-sector-intro' }, rows.map((s, i) => el('div', null, [
        el('strong', null, [el('span', { class: 'econ-swatch', style: `background:${PIE_COLORS[i]}` }), s.label]),
        el('p', { text: SECTOR_TEXT[i] })
      ])));
    }

    /** 生态足迹组成：六个部分（2003 年论文刊载值） */
    function compositionCard() {
      const parts = E.COMPOSITION_2003;
      const share = (...lands) => parts.filter((x) => lands.includes(x.land)).reduce((sum, x) => sum + x.share, 0);
      return U.card({ title: '生态足迹组成：六个部分（2003 年）', icon: 'layers', class: 'econ-card econ-composition' }, [
        el('div', { class: 'econ-two-col' }, [
          svgPieChart(parts.map((x) => ({ label: x.label, value: x.value, color: LAND_COLORS[x.land] })), 'gha/人', fmt(E.FACTOR_BASELINES.changting2003.efPerCapita, 3)),
          el('div', { class: 'econ-reading' }, [
            labelled('吃得最多', `牧草地和耕地合计约占 ${pct(share('grazing', 'crop'), 0)}，对应肉蛋、粮食和蔬果。`),
            labelled('林水次之', `水域和林地合计约占 ${pct(share('fishing', 'forest'), 0)}，对应水产品、木材和果茶。`),
            labelled('能源很少', `化石燃料用地只占 ${pct(share('carbon'), 1)}，单靠清洁能源，当时降不了多少。`)
          ])
        ]),
        takeaway('长汀的足迹主要来自农林牧渔产品，提高土地产出是关键。而能源占比较低，所以产业转型也是不可缺少的。')
      ]);
    }

    /** 三次产业：GDP 占比为统计值，足迹占比为教学强度设定下的情景推断 */
    function sectorCards() {
      const rows = E.getSectorComparison('changting2003');
      const [primary, secondary, tertiary] = rows;
      const pie = (metric, label) => svgPieChart(rows.map((s) => ({ label: s.label, value: s[metric] })), label, '2003');
      return el('div', { class: 'econ-two-col' }, [
        U.card({ title: '产业结构：三个产业的 GDP 占比', icon: 'compass', class: 'econ-card econ-sector-card' }, [
          pie('share', 'GDP'),
          takeaway(`三个产业比重接近，第一产业最高，占 ${pct(primary.share, 1)}。`)
        ]),
        U.card({ title: '生态足迹构成：三个产业各占多少', icon: 'layers', class: 'econ-card econ-sector-card' }, [
          pie('footprintShare', '生态足迹'),
          takeaway(`推断：第一产业占足迹的 ${pct(primary.footprintShare, 1)}，第二产业占 ${pct(secondary.footprintShare, 1)}，第三产业只占 ${pct(tertiary.footprintShare, 1)}。`)
        ])
      ]);
    }

    /** 详细版：同一组占比的 2003 与 2025 对照；GDP 为统计值，足迹为教学模拟推断 */
    function structurePieSection() {
      const past = E.getSectorComparison('changting2003');
      const now = E.getSectorComparison('modern2025');

      function pair(isFootprint, title, conclusion) {
        const metric = isFootprint ? 'footprintShare' : 'share';
        function period(rows, time, year) {
          return el('div', { class: 'econ-period' }, [
            el('div', { class: 'econ-period-head' }, [
              el('strong', null, [time, el('span', { text: `${year} 年` })])
            ]),
            svgPieChart(rows.map((s) => ({ label: s.label, value: s[metric] })),
              isFootprint ? '生态足迹' : '产业占比', String(year))
          ]);
        }
        return U.card({ title, icon: isFootprint ? 'layers' : 'compass', class: 'econ-card econ-sector-pair' }, [
          el('div', { class: 'econ-two-col' }, [
            period(past, '过去', 2003),
            period(now, '现在', 2025)
          ]),
          el('p', { class: 'econ-chart-takeaway', text: conclusion })
        ]);
      }

      return el('div', { class: 'econ-stack econ-structure' }, [
        pair(false, '产业占比：各产业创造了多少 GDP？',
          `2003 年一产占比最高（${pct(past[0].share, 1)}），2025 年三产占比最高（${pct(now[2].share, 1)}）。`),
        pair(true, '生态足迹占比：各产业占用了多少生态资源？',
          `推断：模拟中，足迹占比最高的产业从一产（${pct(past[0].footprintShare, 1)}）变为二产（${pct(now[1].footprintShare, 1)}）。`)
      ]);
    }

    function explanation(title, steps, takeaway) {
      return U.card({ title, icon: 'book', class: 'econ-card econ-explanation' }, [
        el('div', { class: 'econ-sector-intro' }, steps.map(([label, text]) => el('div', null, [
          el('strong', { text: label }), el('p', { text })
        ]))),
        el('p', { class: 'econ-chart-takeaway', text: takeaway })
      ]);
    }

    function forestExample() {
      return explanation('以一片林地为例：不扩大用地，怎样增加收入？', [
        ['一产 · 林下种植', '在林下种植药材、培育菌菇，利用林间空间增加收入，同时保留护土的植被。'],
        ['二产 · 就地加工', '把鲜菇加工成干货，减少腐坏损失。烘干需要用电，设备能效会影响每公斤产品的足迹。'],
        ['三产 · 生态研学', '把种植、加工和水土保持串成研学线路。讲解和体验能带来收入，游客交通也会增加能耗。']
      ], '如果烘干更省电，但加工量翻倍，全年用电一定会减少吗？下面用技术效率和 GDP 规模两个滑杆试一试。');
    }

    /** 保持生态的同时发展经济：治理成效与人均 GDP 跨越 */

    function developmentBalanceSection() {
      const m24 = E.MODERN_STATS.year2024, m25 = E.MODERN_STATS.year2025;
      const pastNowEcoCard = U.card({
        title: '今昔生态治理对比（1985 过去 vs 2025 现在）',
        icon: 'globe',
        class: 'econ-card'
      }, [
        svgGroupedBarChart({
          yUnit: '单位：%',
          maxVal: 100,
          digits: 1,
          series: [
            { key: 'past', label: '过去（1985 年）', color: 'var(--series-5)', unit: '%' },
            { key: 'now', label: '现在（2025 年）', color: 'var(--series-1)', unit: '%' }
          ],
          groups: [
            { label: '水土流失率', values: { past: 31.5, now: m25.soil_erosion_pct } },
            { label: '水土保持率', values: { past: 68.5, now: m25.soil_conservation_pct } },
            { label: '森林覆盖率', values: { past: null, now: m25.forest_coverage_pct } }
          ]
        }),
        el('p', { class: 'econ-chart-takeaway', text: `水土流失率从 31.5% 骤降至 ${m25.soil_erosion_pct}%，水土保持率跃升至 ${m25.soil_conservation_pct}%，森林覆盖率达 ${m25.forest_coverage_pct}%` })
      ]);

      const pastNowGdpCard = U.card({
        title: '今昔经济发展对比（人均 GDP · 当年价）',
        icon: 'sparkle',
        class: 'econ-card'
      }, [
        svgGroupedBarChart({
          yUnit: '单位：万元/人',
          digits: 2,
          series: [
            { key: 'y2003', label: '2003年', color: 'var(--chart-base)' },
            { key: 'y2024', label: '2024年（公报）', color: 'var(--series-2)' },
            { key: 'y2025', label: '2025年（公报）', color: 'var(--series-1)' }
          ],
          groups: [
            { label: '人均 GDP (万元/人)', values: { y2003: E.YEARBOOK_2003.gdp_per_capita_yuan / 10000, y2024: m24.gdp_per_capita_yuan / 10000, y2025: m25.gdp_per_capita_yuan / 10000 } }
          ]
        }),
        el('p', { class: 'econ-chart-takeaway', text: `人均 GDP（当年价）从 2003 年的 ${fmt(E.YEARBOOK_2003.gdp_per_capita_yuan / 10000, 2)} 万元增至 2025 年的 ${fmt(m25.gdp_per_capita_yuan / 10000, 2)} 万元；价格与人口口径不同，不代表实际购买力增幅。` })
      ]);

      return el('div', { class: 'econ-stack' }, [
        el('div', { class: 'econ-two-col' }, [pastNowEcoCard, pastNowGdpCard])
      ]);
    }

    function pastNowTable() {
      return U.card({
        title: '长汀“过去 vs. 现在”方式与效率对比',
        icon: 'globe',
        class: 'econ-card econ-highlight-card econ-pastnow-card'
      }, [
        el('div', { class: 'table-wrap' }, [
          el('table', { class: 'data-table econ-table' }, [
            el('thead', null, [el('tr', null, [
              el('th', { text: '维度' }),
              el('th', { text: '过去（1985 / 2000—2005）' }),
              el('th', { text: '现在（2024—2025）' }),
              el('th', { text: '生态与效率变化' })
            ])]),
            el('tbody', null, E.PAST_VS_NOW.map((row) => el('tr', null, [
              el('th', { scope: 'row', text: row.dimension }),
              el('td', { text: row.past }),
              el('td', { text: row.now }),
              el('td', { text: row.impact })
            ])))
          ])
        ])
      ]);
    }

    /** 第五章：2000—2025 年的措施与 2025 年的成果，只陈述结果，不做前后对照 */
    function measuresCard(detailed) {
      return U.card({ title: '改进措施（2000—2025 年）', icon: 'target', class: 'econ-card econ-highlight-card econ-rec-card' }, [
        el('p', { class: 'econ-lead', text: '这二十多年，长汀一边封山育林、治理水土，一边发展林下经济与生态文旅，把生态修复和产业发展结合起来。' }),
        el('div', { class: 'econ-rec-grid' }, E.MEASURES.map((m) => el('article', { class: 'econ-rec' }, [
          el('div', { class: 'econ-rec-head' }, [el('span', { class: 'econ-tag', text: m.tag }), el('strong', { text: m.title })]),
          el('p', { text: detailed ? m.detail : m.simple })
        ])))
      ]);
    }

    function resultsCard() {
      return U.card({ title: '改进成果（2025 年）', icon: 'sparkle', class: 'econ-card econ-highlight-card' }, [
        el('div', { class: 'econ-results' }, E.RESULTS.map((r) => el('div', { class: 'econ-result' }, [
          el('span', { class: 'econ-result-value' }, [el('strong', { text: r.value }), r.unit]),
          el('span', { text: r.label })
        ]))),
        takeaway('如今，长汀的山更绿了，水土流失更少了，林下经济和生态旅游也发展起来了。')
      ]);
    }

    function formulasCard() {
      return U.card({
        title: '核心核算公式',
        sub: '加入经济维度后，用效率与脱钩弹性弥补单纯比较生态赤字总量的局限。',
        icon: 'book',
        class: 'econ-card'
      }, [
        el('div', { class: 'econ-formulas' }, E.FORMULAS.map((f) => el('div', { class: 'econ-formula' }, [
          el('strong', { text: f.name }),
          el('code', { text: f.expr }),
          el('p', { text: f.desc })
        ])))
      ]);
    }

    function historyTableCard() {
      const series = E.getHistorySeries();
      return U.card({
        title: '2000—2005 年长汀人均生态足迹与承载力明细（马璇等 2007 表 3）',
        sub: '单位：gha/人·年；保留原文刊载合计与分项复算和以便核验。',
        icon: 'database',
        class: 'econ-card'
      }, [
        el('div', { class: 'table-wrap' }, [
          el('table', { class: 'data-table econ-table' }, [
            el('thead', null, [el('tr', null, [
              el('th', { text: '年份' }), el('th', { text: '耕地' }), el('th', { text: '林地' }), el('th', { text: '牧草地' }),
              el('th', { text: '水域' }), el('th', { text: '建设' }), el('th', { text: '化石燃料' }),
              el('th', { text: '分项和' }), el('th', { text: '刊载合计' }), el('th', { text: '承载力(扣12%)' }), el('th', { text: '生态赤字' })
            ])]),
            el('tbody', null, series.map((r) => el('tr', null, [
              el('th', { scope: 'row', text: String(r.year) }),
              el('td', { text: fmt(r.crop, 3) }), el('td', { text: fmt(r.forest, 3) }), el('td', { text: fmt(r.grazing, 3) }),
              el('td', { text: fmt(r.fishing, 3) }), el('td', { text: fmt(r.built, 3) }), el('td', { text: fmt(r.carbon, 3) }),
              el('td', { text: fmt(r.total_sum, 3) }), el('td', { text: fmt(r.total_published, 3) }),
              el('td', { text: fmt(r.bc_deducted, 3) }), el('td', { text: fmt(r.deficit, 3) })
            ])))
          ])
        ]),
        el('p', { class: 'field-hint', text: '注：2005 年分项相加 1.502 与刊载合计 1.467 相差 0.035 gha/人，超出四舍五入误差上限，保留原值不静默改写。' })
      ]);
    }

    function auditCard() {
      return U.card({
        title: '数据口径与来源',
        icon: 'alert',
        class: 'econ-card'
      }, [
        el('ul', { class: 'sp-estimates' }, E.AUDIT_NOTES.map((n) => el('li', { text: n }))),
        el('h4', { class: 'econ-subhead', text: '数据与文献来源' }),
        el('ul', { class: 'econ-sources' }, E.SOURCES.map((src) => el('li', null, [
          src.url
            ? el('a', { href: src.url, target: '_blank', rel: 'noopener', text: src.title })
            : el('span', { text: src.title }),
          el('span', { class: 'econ-src-meta', text: `（${src.type} · ${src.year}）` })
        ])))
      ]);
    }


    function growthReading(sim) {
      const limit = sim.balanceGrowth;
      const message = limit < 0
        ? '即使 GDP 不再扩张，足迹也已超过承载力。试着提高技术效率或生态单产。'
        : `其他条件不变，GDP 比基准增长约 ${pct(limit, 1)} 时，足迹与承载力相等。`;
      return el('div', { class: 'econ-growth-reading' }, [
        el('h4', { class: 'econ-subhead', text: '把规模和效率分开看' }),
        el('p', { text: sim.gdpGrowthPct === 0
          ? `保持当前治理措施，GDP 规模不变时，人均足迹为 ${fmt(sim.fixedScaleEf, 3)} gha，承载力为 ${fmt(sim.simBcPerCapita, 3)} gha/人。`
          : `治理措施不变，GDP 扩张 ${sim.gdpGrowthPct}% 后，人均足迹从 ${fmt(sim.fixedScaleEf, 3)} 增至 ${fmt(sim.simEfPerCapita, 3)} gha，承载力仍为 ${fmt(sim.simBcPerCapita, 3)} gha/人。` }),
        el('strong', { text: message })
      ]);
    }

    /** 万元 GDP 生态足迹影响因素探究模拟器（滑杆常驻不销毁，顺滑拖动 + 生态赤字超限警示） */
    function factorExplorerCard(detailed) {
      const state = { baseline: 'changting2003', techEfficiency: 0, tertiaryShift: 0, cleanEnergy: 0, ecoYield: 0, gdpGrowthPct: 0 };
      const sliderRefs = {};
      const baseBtns = {};
      const resultSlot = el('div', { class: 'econ-sim-results' });

      const allSliderDefs = [
        ...E.FACTOR_DEFS,
        { id: 'gdpGrowthPct', label: 'GDP 规模扩张', unit: '%', min: 0, max: 100, step: 5, color: FACTOR_COLORS.gdpGrowthPct, desc: '模拟经济总量扩张速度，检验是否因扩张过快导致生态赤字过大' }
      ];

      function syncControls() {
        for (const [id, btn] of Object.entries(baseBtns)) {
          btn.className = 'btn btn-sm ' + (state.baseline === id ? 'btn-primary' : 'btn-ghost');
        }
        for (const def of allSliderDefs) {
          const ref = sliderRefs[def.id];
          if (!ref) continue;
          const v = state[def.id];
          ref.input.value = String(v);
          paintRange(ref.input, def);
          ref.badge.textContent = `${v > 0 ? '+' : ''}${v} ${def.unit}`;
        }
      }

      const baseSwitch = el('div', { class: 'econ-sim-toolbar' }, [
        el('div', { class: 'econ-sim-bases' }, Object.values(E.FACTOR_BASELINES).map((b) => {
          const btn = el('button', {
            type: 'button',
            class: 'btn btn-sm ' + (state.baseline === b.id ? 'btn-primary' : 'btn-ghost'),
            onclick: () => { state.baseline = b.id; syncControls(); updateResults(); },
            text: b.id === 'changting2003' ? '基准：2003 长汀（2.58）' : '基准：2025 现代结构（模拟 1.00）'
          });
          baseBtns[b.id] = btn;
          return btn;
        })),
        el('div', { class: 'econ-sim-presets' }, E.FACTOR_PRESETS.map((pr) => el('button', {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          onclick: () => { Object.assign(state, pr.params, { gdpGrowthPct: 0 }); syncControls(); updateResults(); },
          text: pr.label
        })))
      ]);

      const slidersRow = el('div', { class: 'econ-sim-sliders' }, allSliderDefs.map((def) => {
        const badge = el('strong', { class: 'econ-sim-val', text: `${state[def.id] > 0 ? '+' : ''}${state[def.id]} ${def.unit}` });
        const inp = el('input', {
          type: 'range',
          class: 'range',
          min: String(def.min),
          max: String(def.max),
          step: String(def.step),
          value: String(state[def.id]),
          'aria-label': def.label,
          oninput: (ev) => {
            state[def.id] = Number(ev.target.value);
            paintRange(ev.target, def);
            badge.textContent = `${state[def.id] > 0 ? '+' : ''}${state[def.id]} ${def.unit}`;
            updateResults();
          }
        });
        paintRange(inp, def);
        sliderRefs[def.id] = { input: inp, badge };
        return el('label', { class: 'econ-sim-slider' }, [
          el('span', { class: 'econ-sim-s-head' }, [el('span', { text: def.label }), badge]),
          inp
        ]);
      }));

      function updateResults() {
        U.clear(resultSlot);
        const sim = E.simulateWanYuanFactors(state);
        const top = sim.topFactor;

        const isExcess = sim.deficitStatus === 'excessive_deficit';
        const { ecology, efficiency } = sim.quadrant;
        const deficitBanner = el('div', { class: 'econ-deficit-bar is-' + sim.deficitStatus, 'data-deficit-status': sim.deficitStatus }, [
          el('span', { class: 'econ-deficit-pill', text: isExcess ? '⚠ 生态赤字过大' : `生态${ecology}` }),
          el('strong', { text: `模拟定位：${efficiency} · ${ecology} ${fmt(Math.abs(sim.simBalance), 3)} gha/人` }),
          el('span', { text: `人均足迹 ${fmt(sim.simEfPerCapita, 3)}，承载力 ${fmt(sim.simBcPerCapita, 3)} gha/人` }),
          isExcess ? el('span', { class: 'econ-deficit-tip', text: `警戒值 ${fmt(sim.deficitThreshold, 2)} gha/人` }) : null
        ]);

        const verdict = el('div', { class: 'econ-sim-verdict' }, [
          el('div', { class: 'econ-sim-verdict-main' }, [
            el('span', { class: 'econ-tag', text: '当前主要影响因素' }),
            el('strong', { text: `${top.label}` }),
            el('span', { text: `（单因素提升 +${top.step} ${top.unit}，可压低万元 GDP 足迹 ${fmt(top.reductionGha, 3)} gha/万元，降幅 ${pct(top.reductionPct, 1)}）` })
          ]),
          el('div', { class: 'econ-sim-score' }, [
            el('span', { text: `基准 ${fmt(sim.baseWanYuanEf, 2)}` }),
            el('strong', { text: `→ 模拟 ${fmt(sim.wanYuanEf, 2)} gha/万元` }),
            el('small', { text: `（${sim.deltaGha <= 0 ? '' : '+'}${fmt(sim.deltaGha, 2)}，${sim.deltaPct <= 0 ? '' : '+'}${pct(sim.deltaPct, 1)}）` })
          ])
        ]);

        resultSlot.append(deficitBanner);
        if (detailed) resultSlot.append(growthReading(sim));
        resultSlot.append(verdict);
        if (detailed) {
          resultSlot.appendChild(el('div', { class: 'econ-sim-detail' }, [
            el('h4', { class: 'econ-subhead', text: '各项措施分别能节约多少生态空间？' }),
            el('p', { class: 'field-hint', text: '每次只调一个因素，其他设置不变。降幅表示万元 GDP 足迹能减少多少；局部弹性表示该因素再提高一个单位时，足迹变化的百分比。' }),
            el('div', { class: 'table-wrap' }, [
              el('table', { class: 'data-table econ-table' }, [
                el('thead', null, [el('tr', null, ['排序', '影响因素', '当前设定', '单因素 +20 降幅 (gha/万元)', '单因素降幅占比', '局部弹性 (%/单位)'].map((h) => el('th', { text: h })))]),
                el('tbody', null, sim.sensitivity.map((s, i) => el('tr', null, [
                  el('td', { text: String(i + 1) }),
                  el('td', { text: s.label }),
                  el('td', { text: `${state[s.id] > 0 ? '+' : ''}${state[s.id]} ${s.unit}` }),
                  el('td', { text: `-${fmt(s.reductionGha, 3)}` }),
                  el('td', { text: pct(s.reductionPct, 1) }),
                  el('td', { text: `${fmt(s.elasticity, 2)}%` })
                ])))
              ])
            ])
          ]));
        }
      }

      updateResults();
      return U.card({
        title: '万元 GDP 生态足迹主要影响因素探究',
        sub: '先选「长汀综合治理」，再把 GDP 规模扩张调到 20%，观察盈亏变化。2003 年用论文和统计年鉴数据。',
        icon: 'sparkle',
        class: 'econ-card econ-sim-card'
      }, [el('div', { class: 'econ-sim-body' }, [baseSwitch, slidersRow, resultSlot])]);
    }

    function buildPage(detailed) {
      const no = (n) => String(detailed ? n : n - 1).padStart(2, '0');
      return el('div', { class: 'econ-page', 'data-edition-view': detailed ? 'detailed' : 'simple' }, [
        el('header', { class: 'econ-goal' }, [
          el('h2', { text: '如何保护生态环境的同时保障经济的发展？' }),
          el('p', { text: '人口、资源、环境与发展的平衡 · 以长汀县为例' })
        ]),
        detailed ? chapter('01', '生态承载力有限，2000—2005 年生态足迹上升', [
          quadrantCard()
        ]) : null,
        chapter(no(2), '生态足迹从哪里来？', [
          compositionCard(),
          sectorIntro(E.getSectorComparison('changting2003')),
          detailed ? structurePieSection() : sectorCards(),
          detailed ? forestExample() : null
        ]),
        chapter(no(3), '哪些因素影响万元 GDP 生态足迹？', [factorExplorerCard(detailed)]),
        chapter(no(4), '长汀怎么做，2025 年取得了什么成果？', [
          measuresCard(detailed),
          resultsCard(),
          detailed ? pastNowTable() : null,
          detailed ? developmentBalanceSection() : null
        ]),
        detailed ? el('details', { class: 'econ-reference' }, [
          el('summary', { text: '核算公式、历史明细与资料来源' }),
          el('div', { class: 'econ-stack' }, [formulasCard(), historyTableCard(), auditCard()])
        ]) : null
      ]);
    }

    return {
      mount(container) {
        U.clear(container);
        container.append(buildPage(false), buildPage(true));
      },
      refresh() {}
    };
  }

  EF.pages.economy = { create };
}(typeof window !== 'undefined' ? window : this));
