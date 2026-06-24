// ============================================================
// Tab Time Tracker – Full Report Page JS
// ============================================================

let allDays = [];
let currentDayData = null;
let tableSort = 'time';
let tableSearch = '';

// ── Utility ──────────────────────────────────────────────

function formatMs(ms) {
  if (!ms || ms < 1000) return '< 1s';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function formatMsFull(ms) {
  const s = Math.floor((ms || 0) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

function getTabsArray(data) {
  if (!data || !data.tabs) return [];
  return Object.entries(data.tabs).map(([k, v]) => ({ key: k, ...v }));
}

function sortTabs(tabs, mode) {
  if (mode === 'time')   return [...tabs].sort((a, b) => b.totalMs - a.totalMs);
  if (mode === 'title')  return [...tabs].sort((a, b) => (a.title||'').localeCompare(b.title||''));
  if (mode === 'domain') return [...tabs].sort((a, b) => (a.domain||'').localeCompare(b.domain||''));
  return tabs;
}

function filterTabs(tabs, q) {
  if (!q) return tabs;
  const ql = q.toLowerCase();
  return tabs.filter(t =>
    (t.title||'').toLowerCase().includes(ql) ||
    (t.domain||'').toLowerCase().includes(ql) ||
    (t.url||'').toLowerCase().includes(ql)
  );
}

// ── Load Data ─────────────────────────────────────────────

async function loadAllDays() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_ALL_DAYS' }, (resp) => {
      resolve(resp && resp.success ? resp.days : []);
    });
  });
}

// ── Populate Day Selector ──────────────────────────────────

function populateDaySelector() {
  const sel = document.getElementById('day-select');
  sel.innerHTML = '';

  const sorted = [...allDays].sort((a, b) => b.date.localeCompare(a.date));
  const todayStr = new Date().toLocaleDateString('en-CA');

  sorted.forEach((d, i) => {
    const opt = document.createElement('option');
    opt.value = d.date;
    const label = d.date === todayStr ? `Today – ${formatDate(d.date)}` : formatDate(d.date);
    opt.textContent = label;
    if (i === 0) opt.selected = true;
    sel.appendChild(opt);
  });

  // Add "No data" option if empty
  if (sorted.length === 0) {
    const opt = document.createElement('option');
    opt.textContent = 'No data yet';
    sel.appendChild(opt);
  }
}

// ── Render ─────────────────────────────────────────────────

function renderSummaryStrip(data) {
  const tabs = getTabsArray(data);
  const totalMs = tabs.reduce((s, t) => s + t.totalMs, 0);
  const domains = new Set(tabs.map(t => t.domain).filter(Boolean));
  const totalSessions = tabs.reduce((s, t) => s + (t.sessions ? t.sessions.length : 0), 0);
  const sorted = sortTabs(tabs, 'time');
  const topSite = sorted[0] ? sorted[0].domain : '—';

  document.getElementById('stat-total-time').textContent = formatMs(totalMs);
  document.getElementById('stat-tabs').textContent = tabs.length;
  document.getElementById('stat-domains').textContent = domains.size;
  document.getElementById('stat-top-site').textContent = topSite;
  document.getElementById('stat-sessions').textContent = totalSessions;
}

function renderChart(data) {
  const tabs = getTabsArray(data);
  const sorted = sortTabs(tabs, 'time').slice(0, 10);

  const canvas = document.getElementById('chart-canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = canvas.parentElement.clientWidth;
  canvas.height = 240;

  const W = canvas.width;
  const H = canvas.height;
  const PAD = { top: 10, right: 10, bottom: 30, left: 50 };
  const chartW = W - PAD.left - PAD.right;
  const chartH = H - PAD.top - PAD.bottom;

  ctx.clearRect(0, 0, W, H);

  if (sorted.length === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.font = '13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No data', W / 2, H / 2);
    return;
  }

  const maxMs = sorted[0].totalMs;
  const barH = Math.floor(chartH / sorted.length) - 5;

  // Gradient
  const grad = ctx.createLinearGradient(PAD.left, 0, PAD.left + chartW, 0);
  grad.addColorStop(0, '#6c63ff');
  grad.addColorStop(1, '#00d4ff');

  sorted.forEach((tab, i) => {
    const y = PAD.top + i * (barH + 5);
    const barW = (tab.totalMs / maxMs) * chartW;

    // Bar
    ctx.fillStyle = grad;
    ctx.globalAlpha = 1 - i * 0.07;
    roundRect(ctx, PAD.left, y, barW, barH, 4);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Label (left)
    const label = (tab.domain || tab.title || 'Unknown').substring(0, 14);
    ctx.fillStyle = 'rgba(136,146,164,0.9)';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(label, PAD.left - 4, y + barH / 2 + 3.5);

    // Time (right of bar)
    ctx.fillStyle = '#f0f2ff';
    ctx.font = '600 10px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(formatMs(tab.totalMs), PAD.left + barW + 5, y + barH / 2 + 3.5);
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderDomainBars(data) {
  const tabs = getTabsArray(data);
  // Group by domain
  const domainMap = {};
  tabs.forEach(t => {
    const d = t.domain || 'unknown';
    domainMap[d] = (domainMap[d] || 0) + t.totalMs;
  });

  const domains = Object.entries(domainMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);

  const maxMs = domains[0] ? domains[0][1] : 1;
  const container = document.getElementById('domain-bars');
  container.innerHTML = '';

  domains.forEach(([domain, ms]) => {
    const pct = (ms / maxMs) * 100;
    const row = document.createElement('div');
    row.className = 'domain-bar-row';
    row.innerHTML = `
      <div class="domain-bar-label">${domain}</div>
      <div class="domain-bar-track">
        <div class="domain-bar-fill" style="width:${pct}%"></div>
      </div>
      <div class="domain-bar-time">${formatMs(ms)}</div>
    `;
    container.appendChild(row);
  });
}

function renderTable(data) {
  const body = document.getElementById('table-body');
  body.innerHTML = '';

  let tabs = getTabsArray(data);
  tabs = filterTabs(tabs, tableSearch);
  tabs = sortTabs(tabs, tableSort);

  const totalMs = tabs.reduce((s, t) => s + t.totalMs, 0) || 1;

  tabs.forEach((tab, i) => {
    const pct = ((tab.totalMs / totalMs) * 100).toFixed(1) + '%';
    const opens = tab.openCount || 0;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="cell-rank">${i + 1}</td>
      <td class="cell-tab">
        <div class="cell-tab-title" title="${tab.title || ''}">${tab.title || 'Unknown'}</div>
        <div class="cell-tab-url" title="${tab.url || ''}">${tab.url || ''}</div>
      </td>
      <td class="cell-domain">${tab.domain || '—'}</td>
      <td class="cell-time">${formatMs(tab.totalMs)}</td>
      <td class="cell-pct">${pct}</td>
      <td class="cell-sessions" style="color:#00d4ff;font-weight:600">${opens}</td>
      <td class="cell-sessions">${tab.sessions ? tab.sessions.length : 0}</td>
    `;
    if (tab.url) {
      tr.style.cursor = 'pointer';
      tr.addEventListener('click', () => window.open(tab.url, '_blank'));
    }
    body.appendChild(tr);
  });
}

function renderTimeline(data) {
  const grid = document.getElementById('timeline-grid');
  grid.innerHTML = '';

  // Build hour buckets 0-23
  const hours = Array.from({ length: 24 }, () => 0);

  const tabs = getTabsArray(data);
  tabs.forEach(tab => {
    (tab.sessions || []).forEach(s => {
      const startHour = new Date(s.start).getHours();
      hours[startHour] += s.durationMs;
    });
  });

  const maxMs = Math.max(...hours, 1);

  hours.forEach((ms, h) => {
    const col = document.createElement('div');
    col.className = 'timeline-hour';

    const label = document.createElement('div');
    label.className = 'timeline-hour-label';
    label.textContent = `${String(h).padStart(2,'0')}`;

    const block = document.createElement('div');
    block.className = 'timeline-hour-block';
    block.title = `${h}:00 – ${formatMs(ms)}`;

    const fill = document.createElement('div');
    fill.className = 'timeline-hour-fill';
    const heightPct = (ms / maxMs) * 100;
    fill.style.height = `${heightPct}%`;
    fill.style.opacity = ms > 0 ? '1' : '0';

    block.appendChild(fill);
    col.appendChild(label);
    col.appendChild(block);
    grid.appendChild(col);
  });
}

function renderAll(data) {
  currentDayData = data;
  const tabs = getTabsArray(data);

  const isEmpty = tabs.length === 0;
  document.getElementById('report-empty').classList.toggle('hidden', !isEmpty);
  document.getElementById('main-content').classList.toggle('hidden', isEmpty);
  document.getElementById('summary-strip').classList.toggle('hidden', isEmpty);
  document.getElementById('timeline-section').classList.toggle('hidden', isEmpty);

  if (isEmpty) return;

  renderSummaryStrip(data);
  renderChart(data);
  renderDomainBars(data);
  renderTable(data);
  renderTimeline(data);
}

// ── Export Functions ───────────────────────────────────────

function generateCSV(data) {
  const tabs = getTabsArray(data);
  const sorted = sortTabs(tabs, 'time');
  const totalMs = sorted.reduce((s, t) => s + t.totalMs, 0) || 1;

  const rows = [
    ['Rank','Tab Title','Domain','URL','Time (HH:MM:SS)','Total Ms','Percentage','Sessions','First Seen','Last Seen']
  ];

  sorted.forEach((tab, i) => {
    rows.push([
      i + 1,
      `"${(tab.title || '').replace(/"/g,'""')}"`,
      `"${(tab.domain || '').replace(/"/g,'""')}"`,
      `"${(tab.url || '').replace(/"/g,'""')}"`,
      formatMsFull(tab.totalMs),
      tab.totalMs,
      ((tab.totalMs / totalMs) * 100).toFixed(1) + '%',
      tab.sessions ? tab.sessions.length : 0,
      tab.firstSeen ? new Date(tab.firstSeen).toLocaleTimeString() : '',
      tab.lastSeen  ? new Date(tab.lastSeen).toLocaleTimeString()  : ''
    ]);
  });

  rows.push([]);
  rows.push(['--- SUMMARY ---']);
  rows.push(['Date', data.date]);
  rows.push(['Total Active Time', formatMsFull(totalMs)]);
  rows.push(['Total Tabs', tabs.length]);
  rows.push(['Report Generated', new Date().toLocaleString()]);

  return rows.map(r => r.join(',')).join('\n');
}

function downloadCSV(data) {
  const csv  = generateCSV(data);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `tab-tracker-${data.date}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function generateJSONReport(data) {
  const tabs = getTabsArray(data);
  const sorted = sortTabs(tabs, 'time');
  const totalMs = sorted.reduce((s, t) => s + t.totalMs, 0);
  return {
    generatedAt: new Date().toISOString(),
    date: data.date,
    summary: {
      totalActiveTime: formatMs(totalMs),
      totalMs,
      tabsVisited: tabs.length,
      uniqueDomains: new Set(tabs.map(t => t.domain).filter(Boolean)).size,
      topSite: sorted[0] ? sorted[0].domain : null,
      totalSessions: tabs.reduce((s, t) => s + (t.sessions ? t.sessions.length : 0), 0)
    },
    tabs: sorted.map((tab, i) => ({
      rank: i + 1,
      title: tab.title,
      domain: tab.domain,
      url: tab.url,
      totalMs: tab.totalMs,
      formattedTime: formatMs(tab.totalMs),
      percentage: ((tab.totalMs / (totalMs || 1)) * 100).toFixed(1) + '%',
      firstSeen: tab.firstSeen ? new Date(tab.firstSeen).toISOString() : null,
      lastSeen:  tab.lastSeen  ? new Date(tab.lastSeen).toISOString()  : null,
      sessionCount: tab.sessions ? tab.sessions.length : 0,
      sessions: (tab.sessions || []).map(s => ({
        start: new Date(s.start).toISOString(),
        end:   new Date(s.end).toISOString(),
        durationMs: s.durationMs,
        duration: formatMs(s.durationMs)
      }))
    }))
  };
}

function downloadJSON(data) {
  const report = generateJSONReport(data);
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `tab-tracker-${data.date}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadAllDays() {
  // Download a combined HTML report for all days
  const sorted = [...allDays].sort((a, b) => b.date.localeCompare(a.date));

  const dayBlocks = sorted.map(d => {
    const tabs = getTabsArray(d);
    const sortedTabs = sortTabs(tabs, 'time');
    const totalMs = sortedTabs.reduce((s, t) => s + t.totalMs, 0) || 1;
    const rows = sortedTabs.map((tab, i) => {
      const pct = ((tab.totalMs / totalMs) * 100).toFixed(1);
      const barW = Math.round((tab.totalMs / totalMs) * 100);
      const firstSeen = tab.firstSeen ? new Date(tab.firstSeen).toLocaleTimeString() : '—';
      const lastSeen  = tab.lastSeen  ? new Date(tab.lastSeen).toLocaleTimeString()  : '—';
      const rankClass = i < 3 ? `rank-${i+1}` : 'rank-other';
      return `<tr>
        <td><span class="badge ${rankClass}">${i+1}</span></td>
        <td><div class="tab-title-cell">${escHtmlR(tab.title||'Unknown')}</div>
            <div class="tab-url-cell"><a href="${escHtmlR(tab.url||'')}" target="_blank">${escHtmlR(tab.domain||tab.url||'')}</a></div>
            <div class="progress-wrap"><div class="progress-fill" style="width:${barW}%"></div></div></td>
        <td class="time-cell">${formatMs(tab.totalMs)}</td>
        <td><span class="pct-cell">${pct}%</span></td>
        <td class="muted">${tab.sessions ? tab.sessions.length : 0}</td>
        <td class="muted">${firstSeen}</td>
        <td class="muted">${lastSeen}</td>
      </tr>`;
    }).join('');
    return `<div class="day-section">
      <div class="day-header">
        <span class="day-date">${formatDate(d.date)}</span>
        <span class="day-badge">${sortedTabs.length} tabs &nbsp;·&nbsp; ${formatMsFull(totalMs)}</span>
      </div>
      <div class="table-wrap">
        <table><thead><tr><th>#</th><th>Tab / URL</th><th>Time</th><th>%</th><th>Opens</th><th>Sessions</th><th>First Seen</th><th>Last Seen</th></tr></thead>
        <tbody>${rows}</tbody></table>
      </div>
    </div>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tab Tracker – All Days Report</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--bg:#0d0f14;--bg2:#151820;--bg3:rgba(255,255,255,0.04);--border:rgba(255,255,255,0.08);--border2:rgba(255,255,255,0.14);--accent:#6c63ff;--accent2:#00d4ff;--text:#f0f2ff;--text2:#8892a4;--text3:#4a5568;--grad:linear-gradient(135deg,#6c63ff,#00d4ff);}
    *{margin:0;padding:0;box-sizing:border-box;-webkit-font-smoothing:antialiased;}
    body{background:var(--bg);color:var(--text);font-family:'Inter',sans-serif;}
    a{color:var(--accent2);text-decoration:none;}a:hover{text-decoration:underline;}
    .rpt-header{background:linear-gradient(135deg,rgba(108,99,255,0.15),rgba(0,212,255,0.08));border-bottom:1px solid var(--border);padding:28px 40px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;}
    .rpt-logo{display:flex;align-items:center;gap:12px;}
    .rpt-icon{width:46px;height:46px;background:var(--grad);border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:22px;box-shadow:0 6px 24px rgba(108,99,255,0.35);}
    .rpt-title{font-size:20px;font-weight:800;letter-spacing:-.5px;}
    .rpt-sub{font-size:12px;color:var(--text2);margin-top:2px;}
    .rpt-meta{font-size:12px;color:var(--text2);}
    .rpt-body{max-width:1200px;margin:0 auto;padding:32px 32px 60px;}
    .day-section{margin-bottom:36px;background:var(--bg2);border:1px solid var(--border);border-radius:14px;overflow:hidden;}
    .day-header{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;border-bottom:1px solid var(--border);background:rgba(108,99,255,0.06);}
    .day-date{font-size:14px;font-weight:700;color:var(--text);}
    .day-badge{font-size:11px;background:var(--bg3);border:1px solid var(--border);border-radius:20px;padding:3px 10px;color:var(--text2);font-weight:500;}
    .table-wrap{overflow-x:auto;}
    table{width:100%;border-collapse:collapse;font-size:12px;}
    thead th{background:var(--bg);color:var(--text2);font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.7px;padding:9px 12px;text-align:left;border-bottom:1px solid var(--border);white-space:nowrap;}
    tbody td{padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:middle;}
    tbody tr:last-child td{border-bottom:none;}
    tbody tr:hover td{background:var(--bg3);}
    .badge{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;font-size:9px;font-weight:800;}
    .rank-1{background:var(--grad);color:#fff;}.rank-2{background:linear-gradient(135deg,#22d3a0,#00d4ff);color:#fff;}.rank-3{background:linear-gradient(135deg,#ffb347,#ff5c7a);color:#fff;}.rank-other{background:rgba(255,255,255,0.07);color:var(--text2);}
    .tab-title-cell{font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px;}
    .tab-url-cell{font-size:10px;color:var(--text2);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px;}
    .progress-wrap{height:2px;background:rgba(255,255,255,0.05);border-radius:2px;margin-top:4px;overflow:hidden;}
    .progress-fill{height:100%;background:var(--grad);border-radius:2px;}
    .time-cell{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--text);}
    .pct-cell{font-size:11px;color:var(--accent2);font-weight:600;}
    .muted{color:var(--text2);font-size:11px;white-space:nowrap;}
    @media print{body{background:#fff;color:#111;}.rpt-header{background:#f5f5f5;}.day-section{background:#fafafa;border:1px solid #ddd;}thead th{background:#f0f0f0;color:#333;}}
  </style>
</head>
<body>
  <div class="rpt-header">
    <div class="rpt-logo"><div class="rpt-icon">⏱</div><div><div class="rpt-title">Tab Time Tracker</div><div class="rpt-sub">All Days Combined Report</div></div></div>
    <div class="rpt-meta">Generated: ${new Date().toLocaleString()} &nbsp;·&nbsp; ${sorted.length} days</div>
  </div>
  <div class="rpt-body">${dayBlocks}</div>
</body></html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = 'tab-tracker-all-days.html';
  a.click();
  URL.revokeObjectURL(url);
}

// ── Init ──────────────────────────────────────────────────

// Shared helpers for HTML generation
function escHtmlR(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function generateHTMLReport(data) {
  const tabs = getTabsArray(data);
  const sorted = sortTabs(tabs, 'time');
  const totalMs = sorted.reduce((s, t) => s + t.totalMs, 0) || 1;
  const uniqueDomains = new Set(sorted.map(t => t.domain).filter(Boolean)).size;
  const totalSessions = sorted.reduce((s, t) => s + (t.sessions ? t.sessions.length : 0), 0);
  const reportDate = formatDate(data.date);
  const generatedAt = new Date().toLocaleString();

  const domains = {};
  sorted.forEach(t => { domains[t.domain || 'unknown'] = (domains[t.domain || 'unknown'] || 0) + t.totalMs; });
  const topDomains = Object.entries(domains).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxDomainMs = topDomains[0] ? topDomains[0][1] : 1;

  const tableRows = sorted.map((tab, i) => {
    const pct       = ((tab.totalMs / totalMs) * 100).toFixed(1);
    const barW      = Math.round((tab.totalMs / totalMs) * 100);
    const firstSeen = tab.firstSeen ? new Date(tab.firstSeen).toLocaleTimeString() : '—';
    const lastSeen  = tab.lastSeen  ? new Date(tab.lastSeen).toLocaleTimeString()  : '—';
    const opens     = tab.openCount || 0;
    const sessions  = tab.sessions ? tab.sessions.length : 0;
    const favicon   = tab.favicon ? `<img src="${tab.favicon}" class="fav" onerror="this.style.display='none'" />` : '';
    const rankClass = i < 3 ? `rank-${i+1}` : 'rank-other';
    return `<tr>
      <td><span class="badge ${rankClass}">${i + 1}</span></td>
      <td>
        <div class="cell-tab">${favicon}<div>
          <div class="tab-title-cell">${escHtmlR(tab.title || 'Unknown Tab')}</div>
          <div class="tab-url-cell"><a href="${escHtmlR(tab.url||'')}" target="_blank">${escHtmlR(tab.domain||tab.url||'')}</a></div>
        </div></div>
        <div class="progress-wrap"><div class="progress-fill" style="width:${barW}%"></div></div>
      </td>
      <td class="time-cell">${formatMs(tab.totalMs)}</td>
      <td><span class="pct-cell">${pct}%</span></td>
      <td style="color:#00d4ff;font-weight:700;font-size:13px">${opens}</td>
      <td class="muted">${sessions}</td>
      <td class="muted">${firstSeen}</td>
      <td class="muted">${lastSeen}</td>
    </tr>`;
  }).join('');

  const domainBars = topDomains.map(([domain, ms]) => {
    const w = Math.round((ms / maxDomainMs) * 100);
    return `<div class="d-row"><div class="d-label">${escHtmlR(domain)}</div><div class="d-track"><div class="d-fill" style="width:${w}%"></div></div><div class="d-time">${formatMs(ms)}</div></div>`;
  }).join('');

  const hourBuckets = Array(24).fill(0);
  sorted.forEach(tab => {
    (tab.sessions || []).forEach(s => {
      hourBuckets[new Date(s.start).getHours()] += s.durationMs;
    });
  });
  const maxHour = Math.max(...hourBuckets, 1);
  const timelineCols = hourBuckets.map((ms, h) => {
    const hp = Math.round((ms / maxHour) * 100);
    const lbl = String(h).padStart(2, '0');
    return `<div class="tl-col" title="${lbl}:00 – ${formatMs(ms)}"><div class="tl-bar"><div class="tl-fill" style="height:${hp}%"></div></div><div class="tl-label">${lbl}</div></div>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tab Tracker Report – ${data.date}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root{--bg:#0d0f14;--bg2:#151820;--bg3:rgba(255,255,255,0.04);--border:rgba(255,255,255,0.08);--border2:rgba(255,255,255,0.14);--accent:#6c63ff;--accent2:#00d4ff;--text:#f0f2ff;--text2:#8892a4;--text3:#4a5568;--grad:linear-gradient(135deg,#6c63ff,#00d4ff);}
    *{margin:0;padding:0;box-sizing:border-box;-webkit-font-smoothing:antialiased;}
    body{background:var(--bg);color:var(--text);font-family:'Inter',sans-serif;min-height:100vh;}
    a{color:var(--accent2);text-decoration:none;}a:hover{text-decoration:underline;}
    .rpt-header{background:linear-gradient(135deg,rgba(108,99,255,0.15),rgba(0,212,255,0.08));border-bottom:1px solid var(--border);padding:32px 40px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;}
    .rpt-logo{display:flex;align-items:center;gap:14px;}
    .rpt-icon{width:52px;height:52px;background:var(--grad);border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:26px;box-shadow:0 6px 24px rgba(108,99,255,.35);flex-shrink:0;}
    .rpt-title{font-size:22px;font-weight:800;letter-spacing:-.5px;}.rpt-sub{font-size:13px;color:var(--text2);margin-top:3px;}
    .rpt-date-badge{background:var(--bg3);border:1px solid var(--border2);border-radius:10px;padding:10px 18px;text-align:right;}
    .rpt-date-val{font-size:15px;font-weight:700;color:var(--text);}.rpt-gen{font-size:11px;color:var(--text2);margin-top:3px;}
    .stats-strip{display:flex;border-bottom:1px solid var(--border);}
    .stat-box{flex:1;padding:22px 28px;border-right:1px solid var(--border);}.stat-box:last-child{border-right:none;}
    .stat-num{font-size:28px;font-weight:800;background:var(--grad);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;line-height:1;}
    .stat-key{font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.8px;font-weight:500;margin-top:5px;}
    .rpt-body{max-width:1300px;margin:0 auto;padding:32px 32px 48px;}
    .two-col{display:grid;grid-template-columns:340px 1fr;gap:24px;margin-bottom:32px;}
    .section{background:var(--bg2);border:1px solid var(--border);border-radius:16px;padding:22px 24px;}
    .section-title{font-size:13px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.8px;margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;}
    .section-badge{font-size:10px;background:var(--bg3);border:1px solid var(--border);border-radius:20px;padding:3px 8px;font-weight:500;text-transform:none;letter-spacing:0;}
    .d-row{display:flex;align-items:center;gap:10px;margin-bottom:8px;}
    .d-label{width:110px;font-size:11px;color:var(--text2);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex-shrink:0;}
    .d-track{flex:1;height:7px;background:rgba(255,255,255,0.06);border-radius:4px;overflow:hidden;}
    .d-fill{height:100%;background:var(--grad);border-radius:4px;}
    .d-time{width:52px;font-size:11px;font-weight:600;color:var(--text);text-align:right;white-space:nowrap;}
    .table-wrap{overflow-x:auto;}
    table{width:100%;border-collapse:collapse;font-size:13px;}
    thead th{background:var(--bg);color:var(--text2);font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.7px;padding:10px 14px;text-align:left;border-bottom:1px solid var(--border);position:sticky;top:0;white-space:nowrap;}
    tbody td{padding:11px 14px;border-bottom:1px solid var(--border);vertical-align:middle;}
    tbody tr:last-child td{border-bottom:none;}tbody tr:hover td{background:var(--bg3);}
    .badge{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;font-size:10px;font-weight:800;}
    .rank-1{background:var(--grad);color:#fff;}.rank-2{background:linear-gradient(135deg,#22d3a0,#00d4ff);color:#fff;}.rank-3{background:linear-gradient(135deg,#ffb347,#ff5c7a);color:#fff;}.rank-other{background:rgba(255,255,255,0.07);color:var(--text2);}
    .cell-tab{display:flex;align-items:center;gap:8px;}
    .fav{width:18px;height:18px;border-radius:4px;flex-shrink:0;}
    .tab-title-cell{font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:350px;}
    .tab-url-cell{font-size:11px;color:var(--text2);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:350px;}
    .progress-wrap{height:3px;background:rgba(255,255,255,0.05);border-radius:2px;margin-top:5px;overflow:hidden;}
    .progress-fill{height:100%;background:var(--grad);border-radius:2px;}
    .time-cell{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--text);}
    .pct-cell{font-size:11px;color:var(--accent2);font-weight:600;}.muted{color:var(--text2);font-size:11px;white-space:nowrap;}
    .tl-grid{display:flex;gap:4px;align-items:flex-end;height:90px;margin-top:12px;}
    .tl-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;}
    .tl-bar{flex:1;width:100%;background:rgba(255,255,255,0.05);border-radius:4px 4px 0 0;position:relative;overflow:hidden;min-height:8px;}
    .tl-fill{position:absolute;bottom:0;left:0;right:0;background:var(--grad);border-radius:4px 4px 0 0;}
    .tl-label{font-size:8px;color:var(--text3);font-weight:500;}
    @media print{body{background:#fff;color:#111;}.rpt-header{background:#f5f5f5;}.section{background:#fafafa;border:1px solid #ddd;}thead th{background:#f0f0f0;color:#333;}}
    @media(max-width:900px){.two-col{grid-template-columns:1fr;}.stats-strip{flex-wrap:wrap;}.stat-box{min-width:50%;border-right:none;border-bottom:1px solid var(--border);}}
  </style>
</head>
<body>
  <div class="rpt-header">
    <div class="rpt-logo"><div class="rpt-icon">⏱</div><div><div class="rpt-title">Tab Time Tracker</div><div class="rpt-sub">End of Day Activity Report</div></div></div>
    <div class="rpt-date-badge"><div class="rpt-date-val">${reportDate}</div><div class="rpt-gen">Generated: ${generatedAt}</div></div>
  </div>
  <div class="stats-strip">
    <div class="stat-box"><div class="stat-num">${formatMsFull(totalMs)}</div><div class="stat-key">Total Active Time</div></div>
    <div class="stat-box"><div class="stat-num">${sorted.length}</div><div class="stat-key">Tabs Visited</div></div>
    <div class="stat-box"><div class="stat-num">${uniqueDomains}</div><div class="stat-key">Unique Domains</div></div>
    <div class="stat-box"><div class="stat-num">${sorted[0] ? escHtmlR(sorted[0].domain||'—') : '—'}</div><div class="stat-key">Top Site</div></div>
    <div class="stat-box"><div class="stat-num">${totalSessions}</div><div class="stat-key">Total Sessions</div></div>
  </div>
  <div class="rpt-body">
    <div class="two-col">
      <div class="section"><div class="section-title">Domain Breakdown <span class="section-badge">Top 8</span></div>${domainBars}</div>
      <div class="section"><div class="section-title">24h Activity Timeline <span class="section-badge">Sessions by hour</span></div><div class="tl-grid">${timelineCols}</div></div>
    </div>
    <div class="section">
      <div class="section-title">All Tabs <span class="section-badge">${sorted.length} entries</span></div>
      <div class="table-wrap"><table>
        <thead><tr><th>#</th><th>Tab / URL</th><th>Time</th><th>%</th><th>Opens</th><th>Sessions</th><th>First Seen</th><th>Last Seen</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table></div>
    </div>
  </div>
</body></html>`;
}

function downloadHTML(data) {
  const html = generateHTMLReport(data);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `tab-tracker-report-${data.date}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

async function init() {
  allDays = await loadAllDays();

  // Ensure today has an entry
  const todayStr = new Date().toLocaleDateString('en-CA');
  chrome.runtime.sendMessage({ type: 'GET_TODAY_DATA' }, (resp) => {
    if (resp && resp.success && resp.data) {
      const todayIdx = allDays.findIndex(d => d.date === todayStr);
      if (todayIdx >= 0) allDays[todayIdx] = resp.data;
      else allDays.push(resp.data);
    }

    populateDaySelector();

    // Load selected day
    const sel = document.getElementById('day-select');
    const selectedDate = sel.value;
    const dayData = allDays.find(d => d.date === selectedDate) || { date: selectedDate, tabs: {} };
    renderAll(dayData);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  init();

  // Day selector
  document.getElementById('day-select').addEventListener('change', (e) => {
    const date = e.target.value;
    const data = allDays.find(d => d.date === date) || { date, tabs: {} };
    renderAll(data);
  });

  // Table search
  document.getElementById('table-search').addEventListener('input', (e) => {
    tableSearch = e.target.value.trim();
    if (currentDayData) renderTable(currentDayData);
  });

  // Table sort
  document.getElementById('table-sort').addEventListener('change', (e) => {
    tableSort = e.target.value;
    if (currentDayData) renderTable(currentDayData);
  });

  // Downloads
  document.getElementById('btn-download-html').addEventListener('click', () => {
    if (currentDayData) downloadHTML(currentDayData);
  });

  document.getElementById('btn-download-csv').addEventListener('click', () => {
    if (currentDayData) downloadCSV(currentDayData);
  });

  document.getElementById('btn-download-all').addEventListener('click', downloadAllDays);
});
