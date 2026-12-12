/* Personal Compounding Workbench — report charts */
(function () {
  var style = getComputedStyle(document.documentElement);
  var accent = style.getPropertyValue('--accent').trim();
  var accent2 = style.getPropertyValue('--accent2').trim();
  var ink = style.getPropertyValue('--ink').trim();
  var muted = style.getPropertyValue('--muted').trim();
  var rule = style.getPropertyValue('--rule').trim();
  var bg2 = style.getPropertyValue('--bg2').trim();

  var FONT = '"Microsoft YaHei","PingFang SC","Source Han Sans SC","Noto Sans SC",sans-serif';

  /* ---------------- Chart 1: priority matrix ---------------- */
  var matrixEl = document.getElementById('chart-matrix');
  if (matrixEl) {
    var matrix = echarts.init(matrixEl, null, { renderer: 'svg' });
    var points = [
      { name: '每日复盘', value: [1.6, 4.9, '每日复盘'], size: 18 },
      { name: '仪表盘', value: [1.9, 3.1, '仪表盘'], size: 14 },
      { name: '导出能力', value: [2.4, 4.2, '导出能力'], size: 18 },
      { name: '时间与专注', value: [2.6, 4.4, '时间与专注'], size: 18 },
      { name: '任务中心', value: [3.1, 5.0, '任务中心'], size: 18 },
      { name: '周报生成', value: [3.6, 4.6, '周报生成'], size: 14 },
      { name: '知识沉淀', value: [3.8, 3.6, '知识沉淀'], size: 14 },
      { name: 'AI 助手', value: [4.3, 3.4, 'AI 助手'], size: 11 }
    ];

    matrix.setOption({
      animation: false,
      grid: { left: 66, right: 46, top: 44, bottom: 78 },
      tooltip: {
        appendToBody: true,
        backgroundColor: '#fff',
        borderColor: rule,
        textStyle: { color: ink, fontSize: 12, fontFamily: FONT },
        formatter: function (p) {
          return (
            '<b>' + p.value[2] + '</b><br/>复利价值：' +
            p.value[1].toFixed(1) + ' / 5<br/>实现成本：' +
            p.value[0].toFixed(1) + ' / 5'
          );
        }
      },
      xAxis: {
        name: '实现成本 →',
        nameLocation: 'middle',
        nameGap: 34,
        nameTextStyle: { color: muted, fontSize: 11, fontFamily: FONT },
        min: 1,
        max: 5,
        splitLine: { lineStyle: { color: rule, type: 'dashed' } },
        axisLine: { lineStyle: { color: rule } },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, fontFamily: FONT }
      },
      yAxis: {
        name: '复利价值 →',
        nameLocation: 'end',
        nameGap: 22,
        nameTextStyle: { color: muted, fontSize: 11, fontFamily: FONT },
        min: 2.6,
        max: 5.3,
        splitLine: { lineStyle: { color: rule, type: 'dashed' } },
        axisLine: { lineStyle: { color: rule } },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, fontFamily: FONT }
      },
      series: [
        {
          type: 'scatter',
          data: points,
          symbolSize: function (val, params) {
            return points[params.dataIndex].size;
          },
          itemStyle: {
            color: function (p) {
              return p.data.value[0] < 3 ? accent : accent2;
            },
            opacity: 0.9
          },
          label: {
            show: true,
            position: 'right',
            distance: 8,
            formatter: function (p) {
              return p.value[2];
            },
            color: ink,
            fontSize: 12,
            fontWeight: 600,
            fontFamily: FONT
          },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: rule, type: 'solid', width: 1 },
            data: [{ xAxis: 3 }, { yAxis: 4.2 }],
            label: { show: false }
          }
        }
      ]
    });
    window.addEventListener('resize', function () { matrix.resize(); });
  }

  /* ---------------- Chart 2: phase heatmap ---------------- */
  var heatEl = document.getElementById('chart-heatmap');
  if (heatEl) {
    var heat = echarts.init(heatEl, null, { renderer: 'svg' });
    var phases = ['阶段0 地基', '阶段1 任务', '阶段2 时间复盘', '阶段3 导出知识', '阶段4 周报AI', '阶段5 打磨'];
    var mods = ['任务中心', '时间与专注', '每日复盘', '导出能力', '仪表盘', '知识沉淀', '周报生成', 'AI 助手'];

    var raw = [
      [0, 0, 1], [1, 0, 3], [5, 0, 1],
      [0, 1, 1], [2, 1, 3], [5, 1, 1],
      [0, 2, 1], [2, 2, 3], [4, 2, 1], [5, 2, 1],
      [0, 3, 1], [3, 3, 3], [4, 3, 2], [5, 3, 1],
      [0, 4, 1], [1, 4, 1], [2, 4, 1], [4, 4, 1], [5, 4, 2],
      [0, 5, 1], [3, 5, 3], [5, 5, 1],
      [0, 6, 1], [4, 6, 3], [5, 6, 1],
      [3, 7, 1], [4, 7, 3], [5, 7, 1]
    ];

    heat.setOption({
      animation: false,
      grid: { left: 96, right: 32, top: 30, bottom: 78 },
      tooltip: {
        appendToBody: true,
        backgroundColor: '#fff',
        borderColor: rule,
        textStyle: { color: ink, fontSize: 12, fontFamily: FONT },
        formatter: function (p) {
          var lv = p.value[2] === 3 ? '主要工作面' : p.value[2] === 2 ? '重点交付' : '少量工作';
          return '<b>' + mods[p.value[1]] + '</b><br/>' + phases[p.value[0]] + '<br/>' + lv;
        }
      },
      xAxis: {
        type: 'category',
        data: phases,
        splitArea: { show: false },
        axisLine: { lineStyle: { color: rule } },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, fontFamily: FONT, interval: 0 }
      },
      yAxis: {
        type: 'category',
        data: mods,
        splitArea: { show: false },
        axisLine: { lineStyle: { color: rule } },
        axisTick: { show: false },
        axisLabel: { color: ink, fontSize: 11.5, fontFamily: FONT }
      },
      visualMap: {
        min: 1,
        max: 3,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 8,
        itemWidth: 14,
        itemHeight: 110,
        text: ['主要', '少量'],
        textStyle: { color: muted, fontSize: 11, fontFamily: FONT },
        inRange: { color: [rule, accent2 + 'aa', accent] }
      },
      series: [
        {
          type: 'heatmap',
          data: raw,
          itemStyle: { borderColor: '#FAF9F6', borderWidth: 3 },
          emphasis: { itemStyle: { shadowBlur: 6, shadowColor: 'rgba(0,0,0,0.12)' } }
        }
      ]
    });
    window.addEventListener('resize', function () { heat.resize(); });
  }

  /* ---------------- Mermaid ---------------- */
  if (window.mermaid) {
    mermaid.initialize({
      startOnLoad: false,
      theme: 'base',
      securityLevel: 'loose',
      fontFamily: FONT,
      themeVariables: {
        primaryColor: '#F2EFE8',
        primaryTextColor: '#17181A',
        primaryBorderColor: '#0B6B57',
        lineColor: '#8A877E',
        secondaryColor: '#E9E5DB',
        tertiaryColor: '#FAF9F6',
        fontSize: '13px'
      },
      flowchart: { curve: 'basis', padding: 14, nodeSpacing: 40, rankSpacing: 52 },
      er: { fontSize: 12 }
    });
    mermaid.run({ querySelector: '.mermaid' });
  }

  /* ---------------- TOC scroll spy ---------------- */
  var links = Array.prototype.slice.call(document.querySelectorAll('.toc a'));
  var secs = links
    .map(function (a) { return document.querySelector(a.getAttribute('href')); })
    .filter(Boolean);

  function spy() {
    var y = window.scrollY + 140;
    var active = 0;
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].offsetTop <= y) active = i;
    }
    links.forEach(function (a, i) {
      a.classList.toggle('active', i === active);
    });
  }
  if (secs.length) {
    window.addEventListener('scroll', spy, { passive: true });
    spy();
  }
})();
