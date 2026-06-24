// ============================================================
// Tab Time Tracker – Options Page JS
// ============================================================

function formatMs(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

async function loadStats() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_ALL_DAYS' }, (resp) => {
      if (!resp || !resp.success) { resolve({}); return; }
      const days = resp.days;
      let totalTabs = 0;
      let totalMs   = 0;
      const allDomains = new Set();

      days.forEach(d => {
        const tabs = Object.values(d.tabs || {});
        totalTabs += tabs.length;
        tabs.forEach(t => {
          totalMs += t.totalMs || 0;
          if (t.domain) allDomains.add(t.domain);
        });
      });

      resolve({
        days: days.length,
        tabs: totalTabs,
        domains: allDomains.size,
        hours: Math.round(totalMs / 3600000 * 10) / 10
      });
    });
  });
}

async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['trackerSettings'], (result) => {
      resolve(result.trackerSettings || {
        idleThreshold: 60,
        eodTime: '18:00',
        eodNotify: true,
        skipNewTab: true
      });
    });
  });
}

async function saveSettings(settings) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ trackerSettings: settings }, resolve);
  });
}

async function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `day_${y}-${m}-${d}`;
}

document.addEventListener('DOMContentLoaded', async () => {
  // Load and show stats
  const stats = await loadStats();
  document.getElementById('stat-days').textContent    = stats.days    || 0;
  document.getElementById('stat-tabs').textContent    = stats.tabs    || 0;
  document.getElementById('stat-domains').textContent = stats.domains || 0;
  document.getElementById('stat-time').textContent    = (stats.hours  || 0) + 'h';

  // Load settings
  const settings = await loadSettings();
  document.getElementById('idle-threshold').value  = settings.idleThreshold ?? 60;
  document.getElementById('eod-time').value        = settings.eodTime ?? '18:00';
  document.getElementById('eod-notify').checked    = settings.eodNotify ?? true;
  document.getElementById('skip-newtab').checked   = settings.skipNewTab ?? true;

  // Save
  document.getElementById('btn-save').addEventListener('click', async () => {
    const s = {
      idleThreshold: parseInt(document.getElementById('idle-threshold').value) || 60,
      eodTime:       document.getElementById('eod-time').value,
      eodNotify:     document.getElementById('eod-notify').checked,
      skipNewTab:    document.getElementById('skip-newtab').checked
    };
    await saveSettings(s);
    const status = document.getElementById('save-status');
    status.classList.add('show');
    setTimeout(() => status.classList.remove('show'), 2000);
  });

  // Clear today
  document.getElementById('btn-clear-today').addEventListener('click', async () => {
    if (!confirm('Clear today\'s tracking data?')) return;
    const key = await getTodayKey();
    chrome.runtime.sendMessage({ type: 'CLEAR_DAY', dayKey: key }, () => {
      alert('Today\'s data cleared.');
    });
  });

  // Clear all
  document.getElementById('btn-clear-all').addEventListener('click', async () => {
    if (!confirm('⚠️ This will permanently delete ALL tracked data. Are you sure?')) return;
    chrome.runtime.sendMessage({ type: 'CLEAR_ALL' }, () => {
      alert('All data cleared.');
      window.location.reload();
    });
  });
});
