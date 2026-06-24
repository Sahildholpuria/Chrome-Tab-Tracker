// ============================================================
// Tab Time Tracker – Popup JS
// ============================================================

// ── State ────────────────────────────────────────────────

let allDays = [];         // [{date, tabs:{}}]
let currentDayIndex = 0; // index into allDays (0 = today)
let currentData = null;  // current day's data object
let sortMode = 'time';   // 'time' | 'title' | 'domain'
let searchQuery = '';
let liveRefreshInterval = null;

// ── Utility ──────────────────────────────────────────────

function formatMs(ms) {
  if (ms < 1000) return '< 1s';
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins  = Math.floor((totalSec % 3600) / 60);
  const secs  = totalSec % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins  > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatMsDetailed(ms) {
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins  = Math.floor((totalSec % 3600) / 60);
  const secs  = totalSec % 60;
  return `${String(hours).padStart(2,'0')}:${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
}

function formatDate(dateStr) {
  // dateStr format: "2024-06-24"
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

function getTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function getTabsArray(data) {
  if (!data || !data.tabs) return [];
  return Object.entries(data.tabs).map(([key, tab]) => ({ key, ...tab }));
}

function sortTabs(tabs) {
  if (sortMode === 'time')   return [...tabs].sort((a, b) => b.totalMs - a.totalMs);
  if (sortMode === 'title')  return [...tabs].sort((a, b) => a.title.localeCompare(b.title));
  if (sortMode === 'domain') return [...tabs].sort((a, b) => (a.domain||'').localeCompare(b.domain||''));
  return tabs;
}

function filterTabs(tabs) {
  if (!searchQuery) return tabs;
  const q = searchQuery.toLowerCase();
  return tabs.filter(t =>
    (t.title  || '').toLowerCase().includes(q) ||
    (t.domain || '').toLowerCase().includes(q) ||
    (t.url    || '').toLowerCase().includes(q)
  );
}

// ── Toast ─────────────────────────────────────────────────

function showToast(msg, duration = 2000) {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    document.getElementById('app').appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), duration);
}

// ── Data Loading ──────────────────────────────────────────

async function loadAllDays() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_ALL_DAYS' }, (resp) => {
      if (resp && resp.success) {
        resolve(resp.days);
      } else {
        resolve([]);
      }
    });
  });
}

async function loadTodayData() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_TODAY_DATA' }, (resp) => {
      if (resp && resp.success) {
        resolve(resp.data);
      } else {
        resolve({ date: getTodayStr(), tabs: {} });
      }
    });
  });
}

// ── Render ────────────────────────────────────────────────

function renderSummary(data) {
  const tabs = getTabsArray(data);
  const totalMs = tabs.reduce((sum, t) => sum + t.totalMs, 0);

  document.getElementById('total-time').textContent = formatMs(totalMs);
  document.getElementById('tabs-count').textContent = tabs.length;

  const sorted = sortTabs(tabs);
  const topSite = sorted[0];
  document.getElementById('top-site').textContent = topSite ? (topSite.domain || getDomain(topSite.url || '')) : '—';
}

function renderDateBar(data, dayIndex) {
  const todayStr = getTodayStr();
  const isToday = data && data.date === todayStr;

  document.getElementById('date-label').textContent = isToday ? 'Today' : 'Past Day';
  document.getElementById('date-value').textContent = data ? formatDate(data.date) : '—';

  // Update current-date in header
  document.getElementById('current-date').textContent = new Date().toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric'
  });

  // Next button disabled if on today
  document.getElementById('btn-next-day').disabled = isToday || dayIndex === 0;
  // Prev button disabled if no more days
  document.getElementById('btn-prev-day').disabled = allDays.length === 0 || dayIndex >= allDays.length - 1;
}

function renderTabList(data) {
  const listEl = document.getElementById('tab-list');
  const emptyEl = document.getElementById('empty-state');
  listEl.innerHTML = '';

  let tabs = getTabsArray(data);
  tabs = filterTabs(tabs);
  tabs = sortTabs(tabs);

  if (tabs.length === 0) {
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  const totalMs = tabs.reduce((sum, t) => sum + t.totalMs, 0) || 1;
  const maxMs   = tabs[0] ? Math.max(...tabs.map(t => t.totalMs)) : 1;

  tabs.forEach((tab, i) => {
    const rank = i + 1;
    const pct  = Math.round((tab.totalMs / totalMs) * 100);
    const barW = Math.round((tab.totalMs / maxMs) * 100);

    const row = document.createElement('div');
    row.className = `tab-row rank-${rank}`;
    row.setAttribute('title', tab.url || '');
    row.setAttribute('role', 'listitem');
    row.style.animationDelay = `${i * 0.03}s`;

    // Rank badge
    const rankBadge = document.createElement('div');
    rankBadge.className = `tab-rank rank-badge-${rank <= 3 ? rank : 'other'}`;
    rankBadge.textContent = rank;

    // Favicon
    let faviconEl;
    if (tab.favicon) {
      faviconEl = document.createElement('img');
      faviconEl.className = 'tab-favicon';
      faviconEl.src = tab.favicon;
      faviconEl.alt = '';
      faviconEl.onerror = () => {
        const fallback = document.createElement('div');
        fallback.className = 'tab-favicon-fallback';
        fallback.textContent = (tab.domain || 'W')[0].toUpperCase();
        faviconEl.replaceWith(fallback);
      };
    } else {
      faviconEl = document.createElement('div');
      faviconEl.className = 'tab-favicon-fallback';
      faviconEl.textContent = (tab.domain || 'W')[0].toUpperCase();
    }

    // Info block
    const info = document.createElement('div');
    info.className = 'tab-info';

    const titleEl = document.createElement('div');
    titleEl.className = 'tab-title';
    titleEl.textContent = tab.title || tab.url || 'Unknown Tab';

    const domainEl = document.createElement('div');
    domainEl.className = 'tab-domain';
    domainEl.textContent = tab.domain || getDomain(tab.url || '');

    info.appendChild(titleEl);

    const metaEl = document.createElement('div');
    metaEl.className = 'tab-domain';
    const opens = tab.openCount || tab.sessions && tab.sessions.length || 0;
    metaEl.textContent = (tab.domain || getDomain(tab.url || '')) + (opens > 0 ? `  ·  opened ${opens}×` : '');
    info.appendChild(metaEl);

    // Time block
    const timeBlock = document.createElement('div');
    timeBlock.className = 'tab-time-block';

    const timeEl = document.createElement('div');
    timeEl.className = 'tab-time';
    timeEl.textContent = formatMs(tab.totalMs);

    const pctEl = document.createElement('div');
    pctEl.className = 'tab-percent';
    pctEl.textContent = `${pct}%`;

    timeBlock.appendChild(timeEl);
    timeBlock.appendChild(pctEl);

    // Progress bar
    const bar = document.createElement('div');
    bar.className = 'tab-progress-bar';
    bar.style.transform = `scaleX(${barW / 100})`;

    row.appendChild(rankBadge);
    row.appendChild(faviconEl);
    row.appendChild(info);
    row.appendChild(timeBlock);
    row.appendChild(bar);

    // Click to open URL
    if (tab.url) {
      row.addEventListener('click', () => {
        chrome.tabs.create({ url: tab.url, active: true });
      });
      row.style.cursor = 'pointer';
    }

    listEl.appendChild(row);
  });
}

function renderAll(data) {
  currentData = data;
  renderDateBar(data, currentDayIndex);
  renderSummary(data);
  renderTabList(data);
}

// ── Navigation ────────────────────────────────────────────

async function navigateDay(direction) {
  // direction: -1 = prev (older), +1 = next (newer/today)
  // allDays is sorted oldest first, currentDayIndex counts from today
  const todayStr = getTodayStr();

  // allDays may not have today if no data yet - we handle that
  // We treat index 0 = today, index 1 = yesterday, etc.
  const newIndex = currentDayIndex + direction;
  if (newIndex < 0) return;

  currentDayIndex = newIndex;
  await refreshCurrentDay();
}

async function refreshCurrentDay() {
  const todayStr = getTodayStr();

  if (currentDayIndex === 0) {
    // Today - always fetch fresh
    const data = await loadTodayData();
    renderAll(data);

    // Sync allDays[0] with fresh data
    const todayIdx = allDays.findIndex(d => d.date === todayStr);
    if (todayIdx >= 0) allDays[todayIdx] = data;
    else allDays.push(data);
  } else {
    // Past day
    // allDays sorted oldest→newest. Index 0 = today = last in array
    // currentDayIndex 1 = yesterday = second to last
    const sortedDesc = [...allDays].sort((a, b) => b.date.localeCompare(a.date));
    const day = sortedDesc[currentDayIndex];
    if (day) renderAll(day);
    else renderAll({ date: todayStr, tabs: {} });
  }
}

// ── Live Refresh (for today only) ─────────────────────────

function startLiveRefresh() {
  stopLiveRefresh();
  liveRefreshInterval = setInterval(async () => {
    if (currentDayIndex === 0) {
      const data = await loadTodayData();
      renderAll(data);
    }
  }, 5000); // refresh every 5s
}

function stopLiveRefresh() {
  if (liveRefreshInterval) {
    clearInterval(liveRefreshInterval);
    liveRefreshInterval = null;
  }
}

// ── HTML Report Generator ──────────────────────────────────────

function generateHTMLReport(data) {
  const tabs = getTabsArray(data);
  const sorted = [...tabs].sort((a, b) => b.totalMs - a.totalMs);
  const totalMs = sorted.reduce((s, t) => s + t.totalMs, 0) || 1;
  const domains = {};
  sorted.forEach(t => { domains[t.domain || 'unknown'] = (domains[t.domain || 'unknown'] || 0) + t.totalMs; });
  const topDomains = Object.entries(domains).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxDomainMs = topDomains[0] ? topDomains[0][1] : 1;

  const reportDate = formatDate(data.date);
  const generatedAt = new Date().toLocaleString();

  const tableRows = sorted.map((tab, i) => {
    const pct       = ((tab.totalMs / totalMs) * 100).toFixed(1);
    const barW      = Math.round((tab.totalMs / totalMs) * 100);
    const firstSeen = tab.firstSeen ? new Date(tab.firstSeen).toLocaleTimeString() : '—';
    const lastSeen  = tab.lastSeen  ? new Date(tab.lastSeen).toLocaleTimeString()  : '—';
    const opens     = tab.openCount || 0;
    const sessions  = tab.sessions ? tab.sessions.length : 0;
    const favicon   = tab.favicon ? `<img src="${tab.favicon}" class="fav" onerror="this.style.display='none'" />` : '';
    const rankClass = i < 3 ? `rank-${i+1}` : 'rank-other';
    return `
      <tr>
        <td><span class="badge ${rankClass}">${i + 1}</span></td>
        <td>
          <div class="cell-tab">
            ${favicon}
            <div>
              <div class="tab-title-cell">${escHtml(tab.title || 'Unknown Tab')}</div>
              <div class="tab-url-cell"><a href="${escHtml(tab.url || '')}" target="_blank">${escHtml(tab.domain || tab.url || '')}</a></div>
            </div>
          </div>
          <div class="progress-wrap"><div class="progress-fill" style="width:${barW}%"></div></div>
        </td>
        <td class="time-cell">${formatMs(tab.totalMs)}</td>
        <td><span class="pct-cell">${pct}%</span></td>
        <td class="opens-cell">${opens}</td>
        <td class="muted">${sessions}</td>
        <td class="muted">${firstSeen}</td>
        <td class="muted">${lastSeen}</td>
      </tr>`;
  }).join('');

  const domainBars = topDomains.map(([domain, ms]) => {
    const w = Math.round((ms / maxDomainMs) * 100);
    return `
      <div class="d-row">
        <div class="d-label">${escHtml(domain)}</div>
        <div class="d-track"><div class="d-fill" style="width:${w}%"></div></div>
        <div class="d-time">${formatMs(ms)}</div>
      </div>`;
  }).join('');

  // 24-hour timeline
  const hourBuckets = Array(24).fill(0);
  sorted.forEach(tab => {
    (tab.sessions || []).forEach(s => {
      const h = new Date(s.start).getHours();
      hourBuckets[h] += s.durationMs;
    });
  });
  const maxHour = Math.max(...hourBuckets, 1);
  const timelineCols = hourBuckets.map((ms, h) => {
    const heightPct = Math.round((ms / maxHour) * 100);
    const label = String(h).padStart(2, '0');
    const tip = ms > 0 ? `${label}:00 – ${formatMs(ms)}` : `${label}:00`;
    return `<div class="tl-col" title="${tip}">
      <div class="tl-bar"><div class="tl-fill" style="height:${heightPct}%"></div></div>
      <div class="tl-label">${label}</div>
    </div>`;
  }).join('');

  const uniqueDomains = new Set(sorted.map(t => t.domain).filter(Boolean)).size;
  const totalSessions = sorted.reduce((s, t) => s + (t.sessions ? t.sessions.length : 0), 0);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tab Tracker Report – ${data.date}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg:  #0d0f14; --bg2: #151820; --bg3: rgba(255,255,255,0.04);
      --border: rgba(255,255,255,0.08); --border2: rgba(255,255,255,0.14);
      --accent: #6c63ff; --accent2: #00d4ff; --success: #22d3a0;
      --warning: #ffb347; --danger: #ff5c7a;
      --text: #f0f2ff; --text2: #8892a4; --text3: #4a5568;
      --grad: linear-gradient(135deg,#6c63ff,#00d4ff);
    }
    * { margin:0; padding:0; box-sizing:border-box; -webkit-font-smoothing:antialiased; }
    body { background:var(--bg); color:var(--text); font-family:'Inter',sans-serif; min-height:100vh; }
    a { color:var(--accent2); text-decoration:none; } a:hover { text-decoration:underline; }

    /* Header */
    .rpt-header {
      background: linear-gradient(135deg, rgba(108,99,255,0.15), rgba(0,212,255,0.08));
      border-bottom: 1px solid var(--border);
      padding: 32px 40px;
      display: flex; align-items: center; justify-content: space-between; gap:16px; flex-wrap:wrap;
    }
    .rpt-logo { display:flex; align-items:center; gap:14px; }
    .rpt-icon { width:52px; height:52px; background:var(--grad); border-radius:14px; display:flex; align-items:center; justify-content:center; font-size:26px; box-shadow:0 6px 24px rgba(108,99,255,0.35); flex-shrink:0; }
    .rpt-title { font-size:22px; font-weight:800; letter-spacing:-0.5px; }
    .rpt-sub { font-size:13px; color:var(--text2); margin-top:3px; }
    .rpt-date-badge { background:var(--bg3); border:1px solid var(--border2); border-radius:10px; padding:10px 18px; text-align:right; }
    .rpt-date-val { font-size:15px; font-weight:700; color:var(--text); }
    .rpt-gen { font-size:11px; color:var(--text2); margin-top:3px; }

    /* Stats strip */
    .stats-strip { display:flex; border-bottom:1px solid var(--border); }
    .stat-box { flex:1; padding:22px 28px; border-right:1px solid var(--border); }
    .stat-box:last-child { border-right:none; }
    .stat-num { font-size:28px; font-weight:800; background:var(--grad); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; line-height:1; }
    .stat-key { font-size:10px; color:var(--text2); text-transform:uppercase; letter-spacing:0.8px; font-weight:500; margin-top:5px; }

    /* Layout */
    .rpt-body { max-width:1300px; margin:0 auto; padding:32px 32px 48px; }
    .two-col { display:grid; grid-template-columns:340px 1fr; gap:24px; margin-bottom:32px; }
    .section { background:var(--bg2); border:1px solid var(--border); border-radius:16px; padding:22px 24px; }
    .section-title { font-size:13px; font-weight:700; color:var(--text2); text-transform:uppercase; letter-spacing:0.8px; margin-bottom:18px; display:flex; align-items:center; justify-content:space-between; }
    .section-badge { font-size:10px; background:var(--bg3); border:1px solid var(--border); border-radius:20px; padding:3px 8px; font-weight:500; text-transform:none; letter-spacing:0; }

    /* Domain bars */
    .d-row { display:flex; align-items:center; gap:10px; margin-bottom:8px; }
    .d-label { width:110px; font-size:11px; color:var(--text2); text-align:right; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex-shrink:0; }
    .d-track { flex:1; height:7px; background:rgba(255,255,255,0.06); border-radius:4px; overflow:hidden; }
    .d-fill { height:100%; background:var(--grad); border-radius:4px; }
    .d-time { width:52px; font-size:11px; font-weight:600; color:var(--text); text-align:right; white-space:nowrap; }

    /* Table */
    .table-wrap { overflow-x:auto; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    thead th { background:var(--bg); color:var(--text2); font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:0.7px; padding:10px 14px; text-align:left; border-bottom:1px solid var(--border); position:sticky; top:0; white-space:nowrap; }
    tbody td { padding:11px 14px; border-bottom:1px solid var(--border); vertical-align:middle; }
    tbody tr:last-child td { border-bottom:none; }
    tbody tr:hover td { background:var(--bg3); }
    .badge { display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:50%; font-size:10px; font-weight:800; }
    .rank-1 { background:var(--grad); color:#fff; }
    .rank-2 { background:linear-gradient(135deg,#22d3a0,#00d4ff); color:#fff; }
    .rank-3 { background:linear-gradient(135deg,#ffb347,#ff5c7a); color:#fff; }
    .rank-other { background:rgba(255,255,255,0.07); color:var(--text2); }
    .cell-tab { display:flex; align-items:center; gap:8px; }
    .fav { width:18px; height:18px; border-radius:4px; flex-shrink:0; }
    .tab-title-cell { font-weight:600; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:350px; }
    .tab-url-cell { font-size:11px; color:var(--text2); margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:350px; }
    .progress-wrap { height:3px; background:rgba(255,255,255,0.05); border-radius:2px; margin-top:5px; overflow:hidden; }
    .progress-fill { height:100%; background:var(--grad); border-radius:2px; }
    .time-cell { font-weight:700; font-variant-numeric:tabular-nums; white-space:nowrap; color:var(--text); }
    .pct-cell { font-size:11px; color:var(--accent2); font-weight:600; }
    .muted { color:var(--text2); font-size:11px; white-space:nowrap; }

    /* Timeline */
    .tl-grid { display:flex; gap:4px; align-items:flex-end; height:90px; margin-top:12px; }
    .tl-col { flex:1; display:flex; flex-direction:column; align-items:center; gap:4px; }
    .tl-bar { flex:1; width:100%; background:rgba(255,255,255,0.05); border-radius:4px 4px 0 0; position:relative; overflow:hidden; min-height:8px; }
    .tl-fill { position:absolute; bottom:0; left:0; right:0; background:var(--grad); border-radius:4px 4px 0 0; }
    .tl-label { font-size:8px; color:var(--text3); font-weight:500; }

    /* Print */
    @media print {
      body { background:#fff; color:#111; }
      .rpt-header { background:#f5f5f5; border:none; }
      .section { background:#fafafa; border:1px solid #ddd; }
      thead th { background:#f0f0f0; color:#333; }
    }

    /* Responsive */
    @media (max-width: 900px) {
      .two-col { grid-template-columns:1fr; }
      .stats-strip { flex-wrap:wrap; }
      .stat-box { min-width:50%; border-right:none; border-bottom:1px solid var(--border); }
    }
  </style>
</head>
<body>

  <!-- Header -->
  <div class="rpt-header">
    <div class="rpt-logo">
      <div class="rpt-icon">⏱</div>
      <div>
        <div class="rpt-title">Tab Time Tracker</div>
        <div class="rpt-sub">End of Day Activity Report</div>
      </div>
    </div>
    <div class="rpt-date-badge">
      <div class="rpt-date-val">${reportDate}</div>
      <div class="rpt-gen">Generated: ${generatedAt}</div>
    </div>
  </div>

  <!-- Stats Strip -->
  <div class="stats-strip">
    <div class="stat-box"><div class="stat-num">${formatMsDetailed(totalMs)}</div><div class="stat-key">Total Active Time</div></div>
    <div class="stat-box"><div class="stat-num">${sorted.length}</div><div class="stat-key">Tabs Visited</div></div>
    <div class="stat-box"><div class="stat-num">${uniqueDomains}</div><div class="stat-key">Unique Domains</div></div>
    <div class="stat-box"><div class="stat-num">${sorted[0] ? escHtml(sorted[0].domain || '—') : '—'}</div><div class="stat-key">Top Site</div></div>
    <div class="stat-box"><div class="stat-num">${totalSessions}</div><div class="stat-key">Total Sessions</div></div>
  </div>

  <div class="rpt-body">

    <div class="two-col">
      <!-- Domain Breakdown -->
      <div class="section">
        <div class="section-title">Domain Breakdown <span class="section-badge">Top 8</span></div>
        ${domainBars}
      </div>

      <!-- Timeline -->
      <div class="section">
        <div class="section-title">24h Activity Timeline <span class="section-badge">Sessions by hour</span></div>
        <div class="tl-grid">${timelineCols}</div>
      </div>
    </div>

    <!-- Full Table -->
    <div class="section">
      <div class="section-title">All Tabs <span class="section-badge">${sorted.length} entries</span></div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Tab / URL</th>
              <th>Time</th>
              <th>%</th>
              <th>Opens</th>
              <th>Sessions</th>
              <th>First Seen</th>
              <th>Last Seen</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
    </div>

  </div>

</body>
</html>`;
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function downloadHTML(data, dateStr) {
  const html = generateHTMLReport(data);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `tab-tracker-report-${dateStr}.html`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('✅ HTML report downloaded!');
}

// ── CSV Export ────────────────────────────────────────────

function generateCSV(data) {
  const tabs = getTabsArray(data);
  const sorted = sortTabs(tabs);
  const totalMs = sorted.reduce((sum, t) => sum + t.totalMs, 0) || 1;

  const rows = [
    ['Rank', 'Tab Title', 'Domain', 'URL', 'Total Time (HH:MM:SS)', 'Total Ms', 'Percentage', 'First Seen', 'Last Seen', 'Session Count']
  ];

  sorted.forEach((tab, i) => {
    const pct = ((tab.totalMs / totalMs) * 100).toFixed(1) + '%';
    const firstSeen = tab.firstSeen ? new Date(tab.firstSeen).toLocaleTimeString() : '';
    const lastSeen  = tab.lastSeen  ? new Date(tab.lastSeen).toLocaleTimeString()  : '';
    const sessions  = tab.sessions ? tab.sessions.length : 0;

    rows.push([
      i + 1,
      `"${(tab.title  || '').replace(/"/g, '""')}"`,
      `"${(tab.domain || '').replace(/"/g, '""')}"`,
      `"${(tab.url    || '').replace(/"/g, '""')}"`,
      formatMsDetailed(tab.totalMs),
      tab.totalMs,
      pct,
      firstSeen,
      lastSeen,
      sessions
    ]);
  });

  // Summary rows
  rows.push([]);
  rows.push(['--- SUMMARY ---']);
  rows.push(['Date', data.date]);
  rows.push(['Total Active Time', formatMsDetailed(totalMs)]);
  rows.push(['Total Tabs Visited', tabs.length]);
  rows.push(['Report Generated', new Date().toLocaleString()]);

  return rows.map(r => r.join(',')).join('\n');
}

function downloadCSV(data, dateStr) {
  const csv = generateCSV(data);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `tab-tracker-${dateStr}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('✅ CSV downloaded!');
}

// ── Clear Day ─────────────────────────────────────────────

async function clearCurrentDay() {
  if (!currentData) return;
  const confirmed = confirm(`Clear all tracking data for ${currentData.date}?`);
  if (!confirmed) return;

  const dayKey = `day_${currentData.date}`;
  chrome.runtime.sendMessage({ type: 'CLEAR_DAY', dayKey }, async () => {
    showToast('🗑 Data cleared');
    // Reload
    allDays = allDays.filter(d => d.date !== currentData.date);
    await refreshCurrentDay();
  });
}

// ── Init ──────────────────────────────────────────────────

async function init() {
  document.getElementById('loading-overlay').classList.remove('hidden');

  // Load all days for navigation
  allDays = await loadAllDays();
  // Ensure today exists
  const todayStr = getTodayStr();
  if (!allDays.find(d => d.date === todayStr)) {
    allDays.push({ date: todayStr, tabs: {} });
  }

  currentDayIndex = 0;
  await refreshCurrentDay();

  document.getElementById('loading-overlay').classList.add('hidden');
  startLiveRefresh();
}

// ── Event Listeners ───────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  init();

  // Date navigation
  document.getElementById('btn-prev-day').addEventListener('click', () => navigateDay(1));
  document.getElementById('btn-next-day').addEventListener('click', () => navigateDay(-1));

  // Sort buttons
  document.querySelectorAll('.sort-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      sortMode = btn.dataset.sort;
      document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (currentData) renderTabList(currentData);
    });
  });

  // Search
  document.getElementById('search-input').addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    if (currentData) renderTabList(currentData);
  });

  // Download HTML Report (primary)
  document.getElementById('btn-download-html').addEventListener('click', () => {
    if (!currentData) return;
    downloadHTML(currentData, currentData.date);
  });

  // Download CSV
  document.getElementById('btn-download-csv').addEventListener('click', () => {
    if (!currentData) return;
    downloadCSV(currentData, currentData.date);
  });

  // Clear day
  document.getElementById('btn-clear-day').addEventListener('click', clearCurrentDay);

  // Options
  document.getElementById('btn-options').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // Report (open full report page)
  document.getElementById('btn-report').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('report.html') });
  });
});

// Cleanup on popup close
window.addEventListener('beforeunload', stopLiveRefresh);
