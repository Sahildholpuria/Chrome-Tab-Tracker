// ============================================================
// Tab Time Tracker – Background Service Worker (v2 – Accurate)
// ============================================================
// KEY DESIGN:
//  - All volatile state is persisted to chrome.storage.session so it
//    survives MV3 service-worker restarts (Chrome can kill SW any time).
//  - Tab key = tabId-based (grouped by domain+normalizedUrl later).
//  - openCount tracks every focus/activation event per tab URL.
//  - Time is only counted while: window focused AND system active.
// ============================================================

const IDLE_THRESHOLD_SEC = 60; // seconds before system is considered idle
const MIN_SESSION_MS     = 1000; // ignore sessions shorter than 1 second
const FLUSH_PERIOD_MIN   = 0.5;  // flush to storage every 30 seconds

// ── In-memory state (restored from session storage on wake) ──
let state = {
  activeTabId:      null,
  activeWindowId:   null,
  sessionStartTime: null,  // epoch ms when current session started
  windowFocused:    true,
  systemIdle:       false,
};

// ── State persistence (survives SW restarts via session storage) ──

async function saveState() {
  await chrome.storage.session.set({ trackerState: state });
}

async function restoreState() {
  const result = await chrome.storage.session.get('trackerState');
  if (result.trackerState) {
    state = { ...state, ...result.trackerState };
    console.log('[TabTracker] State restored:', state);
  }
}

// ── Helpers ────────────────────────────────────────────────

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `day_${y}-${m}-${d}`;
}

function isTrackable(url) {
  if (!url) return false;
  if (url.startsWith('chrome://')) return false;
  if (url.startsWith('chrome-extension://')) return false;
  if (url.startsWith('about:')) return false;
  if (url.startsWith('edge://')) return false;
  if (url.startsWith('devtools://')) return false;
  return true;
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function getFavicon(url) {
  try {
    if (!isTrackable(url)) return null;
    const hostname = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?domain=${hostname}&sz=32`;
  } catch {
    return null;
  }
}

// Normalize URL for grouping: strip query strings from common sites that
// change URL constantly (YouTube watch page, Gmail, etc.)
function normalizeUrl(url) {
  try {
    const u = new URL(url);
    // Keep origin + pathname only (strip query + hash) for cleaner grouping
    // Exception: keep query for sites where path is meaningless (e.g. google search)
    const preserve = ['google.com', 'bing.com', 'duckduckgo.com', 'youtube.com'];
    const hostname = u.hostname.replace(/^www\./, '');
    if (preserve.some(d => hostname.endsWith(d))) {
      // For YouTube keep videoId, for search engines keep q param
      if (hostname.includes('youtube')) {
        const v = u.searchParams.get('v');
        return v ? `${u.origin}${u.pathname}?v=${v}` : `${u.origin}${u.pathname}`;
      }
      const q = u.searchParams.get('q');
      return q ? `${u.origin}${u.pathname}?q=${encodeURIComponent(q)}` : `${u.origin}${u.pathname}`;
    }
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

function makeTabKey(url) {
  const norm = normalizeUrl(url);
  const domain = getDomain(url) || 'unknown';
  return `${domain}||${norm}`;
}

// ── Storage ────────────────────────────────────────────────

async function getDayData(dayKey) {
  const result = await chrome.storage.local.get([dayKey]);
  return result[dayKey] || { date: dayKey.replace('day_', ''), tabs: {} };
}

async function saveDayData(dayKey, data) {
  await chrome.storage.local.set({ [dayKey]: data });
}

async function getAllDayKeys() {
  const result = await chrome.storage.local.get(null);
  return Object.keys(result).filter(k => k.startsWith('day_')).sort();
}

// ── Core: Commit the current open session to storage ───────

async function commitSession() {
  const { activeTabId, sessionStartTime, windowFocused, systemIdle } = state;

  if (!activeTabId || !sessionStartTime) return;
  if (!windowFocused || systemIdle) return;

  const now = Date.now();
  const elapsed = now - sessionStartTime;

  if (elapsed < MIN_SESSION_MS) {
    // Too short – just reset start time, don't record
    state.sessionStartTime = now;
    await saveState();
    return;
  }

  let tab;
  try {
    tab = await chrome.tabs.get(activeTabId);
  } catch {
    // Tab was closed
    state.sessionStartTime = null;
    await saveState();
    return;
  }

  if (!tab || !isTrackable(tab.url)) {
    state.sessionStartTime = now;
    await saveState();
    return;
  }

  const url     = tab.url;
  const domain  = getDomain(url) || 'unknown';
  const title   = tab.title || url || 'Unknown Tab';
  const favicon = getFavicon(url);
  const tabKey  = makeTabKey(url);
  const dayKey  = getTodayKey();

  const dayData = await getDayData(dayKey);

  if (!dayData.tabs[tabKey]) {
    dayData.tabs[tabKey] = {
      title,
      url: normalizeUrl(url),
      domain,
      favicon,
      totalMs:   0,
      openCount: 0,   // how many times this tab was activated/focused
      sessions:  [],
      firstSeen: sessionStartTime,
      lastSeen:  now,
    };
  }

  const entry = dayData.tabs[tabKey];
  entry.title   = title;        // always refresh with latest title
  entry.favicon = favicon;
  entry.totalMs  += elapsed;
  entry.lastSeen  = now;

  entry.sessions.push({
    start:      sessionStartTime,
    end:        now,
    durationMs: elapsed,
  });

  // Cap stored sessions to last 200 to save space
  if (entry.sessions.length > 200) {
    entry.sessions = entry.sessions.slice(-200);
  }

  await saveDayData(dayKey, dayData);

  // Reset session start to now (continuing to track)
  state.sessionStartTime = now;
  await saveState();
}

// ── Begin a new tab session ─────────────────────────────────
// Called when focus moves to a new tab. Commits any prior session first.

async function switchToTab(tabId, windowId, incrementOpen = true) {
  // First commit whatever was running
  await commitSession();

  // Now start fresh
  state.activeTabId      = tabId;
  state.activeWindowId   = windowId;
  state.sessionStartTime = Date.now();
  await saveState();

  // Increment openCount for the tab we're switching TO
  if (incrementOpen && tabId) {
    await incrementOpenCount(tabId);
  }
}

async function incrementOpenCount(tabId) {
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { return; }
  if (!tab || !isTrackable(tab.url)) return;

  const tabKey = makeTabKey(tab.url);
  const dayKey = getTodayKey();
  const dayData = await getDayData(dayKey);

  if (!dayData.tabs[tabKey]) {
    dayData.tabs[tabKey] = {
      title:     tab.title || tab.url,
      url:       normalizeUrl(tab.url),
      domain:    getDomain(tab.url) || 'unknown',
      favicon:   getFavicon(tab.url),
      totalMs:   0,
      openCount: 0,
      sessions:  [],
      firstSeen: Date.now(),
      lastSeen:  Date.now(),
    };
  }

  dayData.tabs[tabKey].openCount = (dayData.tabs[tabKey].openCount || 0) + 1;
  await saveDayData(dayKey, dayData);
}

// ── Pause tracking (window unfocused or system idle) ────────

async function pauseTracking(reason) {
  console.log('[TabTracker] Pausing:', reason);
  await commitSession();
  state.sessionStartTime = null;
  if (reason === 'blur')   state.windowFocused = false;
  if (reason === 'idle')   state.systemIdle    = true;
  await saveState();
}

// ── Resume tracking ─────────────────────────────────────────

async function resumeTracking(reason) {
  console.log('[TabTracker] Resuming:', reason);
  if (reason === 'focus')  state.windowFocused = true;
  if (reason === 'active') state.systemIdle    = false;

  if (state.windowFocused && !state.systemIdle && state.activeTabId) {
    state.sessionStartTime = Date.now();
    await saveState();
  }
}

// ── Initialise state after SW wakes ────────────────────────

async function initTracking(reason) {
  console.log('[TabTracker] Init tracking, reason:', reason);
  await restoreState();
  chrome.idle.setDetectionInterval(IDLE_THRESHOLD_SEC);

  // If we had an active session when SW was killed, the start time is stale.
  // We can't recover the gap, so just reset the start time to now.
  if (state.activeTabId && state.sessionStartTime) {
    console.log('[TabTracker] SW restarted mid-session, resetting start time');
    state.sessionStartTime = Date.now();
    await saveState();
  }

  // Find the current active tab
  try {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    const focusedWindow = windows.find(w => w.focused);
    if (focusedWindow) {
      const [tab] = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
      if (tab) {
        // Only restart tracking if we aren't already tracking this tab
        if (tab.id !== state.activeTabId) {
          await switchToTab(tab.id, focusedWindow.id, false); // don't bump openCount on restart
        } else if (!state.sessionStartTime) {
          state.sessionStartTime = Date.now();
          await saveState();
        }
      }
      state.windowFocused = true;
    } else {
      state.windowFocused = false;
    }
    await saveState();
  } catch (err) {
    console.error('[TabTracker] Init error:', err);
  }
}

// ── Event Listeners ────────────────────────────────────────

// Tab switched (user clicked a different tab)
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  await restoreState();
  if (!state.windowFocused) return;
  if (!state.systemIdle) {
    await switchToTab(tabId, windowId, true);
  } else {
    // System is idle but tab changed – update which tab we'd track when active
    state.activeTabId    = tabId;
    state.activeWindowId = windowId;
    await saveState();
  }
});

// Tab URL or title changed (SPA navigation, page load complete)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  await restoreState();
  if (tabId !== state.activeTabId) return;
  if (!state.windowFocused || state.systemIdle) return;

  // Only react to meaningful changes: page load complete OR URL changed
  const urlChanged = changeInfo.url && changeInfo.url !== state.lastTrackedUrl;
  const loaded = changeInfo.status === 'complete';

  if (urlChanged || loaded) {
    console.log('[TabTracker] Tab updated, committing session. urlChanged:', urlChanged);
    await commitSession();
    // If URL changed this is a new "tab" from tracking perspective
    if (urlChanged) {
      await incrementOpenCount(tabId);
      state.lastTrackedUrl = changeInfo.url;
      await saveState();
    }
  }
});

// Tab closed
chrome.tabs.onRemoved.addListener(async (tabId) => {
  await restoreState();
  if (tabId !== state.activeTabId) return;
  await commitSession();
  state.activeTabId      = null;
  state.sessionStartTime = null;
  await saveState();
});

// Window focus changed
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  await restoreState();

  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    // Browser lost focus (user switched to another app)
    await pauseTracking('blur');
  } else {
    // Browser regained focus
    state.windowFocused  = true;
    state.activeWindowId = windowId;

    try {
      const [tab] = await chrome.tabs.query({ active: true, windowId });
      if (tab && tab.id !== state.activeTabId) {
        // Different tab than before – full switch
        await switchToTab(tab.id, windowId, false); // don't bump openCount on focus regain
      } else if (tab) {
        // Same tab – just resume
        await resumeTracking('focus');
      }
    } catch {
      await resumeTracking('focus');
    }
  }
});

// System idle state changed
chrome.idle.onStateChanged.addListener(async (newState) => {
  await restoreState();
  if (newState === 'idle' || newState === 'locked') {
    await pauseTracking('idle');
  } else {
    // 'active' – user is back
    await resumeTracking('active');
  }
});

// ── Alarms ─────────────────────────────────────────────────

// Create alarms only if they don't already exist
chrome.alarms.get('flush', (alarm) => {
  if (!alarm) chrome.alarms.create('flush', { periodInMinutes: FLUSH_PERIOD_MIN });
});

chrome.alarms.get('eod_reminder', (alarm) => {
  if (!alarm) {
    chrome.alarms.create('eod_reminder', {
      when: getNextAlarmTime(18, 0),
      periodInMinutes: 24 * 60
    });
  }
});

function getNextAlarmTime(hour, minute) {
  const now  = new Date();
  const next = new Date();
  next.setHours(hour, minute, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.getTime();
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'flush') {
    await restoreState();
    await commitSession();
  } else if (alarm.name === 'eod_reminder') {
    try {
      chrome.notifications.create('eod_report', {
        type:     'basic',
        iconUrl:  'icons/icon128.png',
        title:    '📊 Tab Time Tracker – EOD Report Ready',
        message:  'Your daily tab usage report is ready! Click the extension icon to view & download.',
        priority: 1
      });
    } catch {}
  }
});

// ── Lifecycle Events ────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('[TabTracker] Installed/Updated. Reason:', details.reason);
  // Ensure alarms exist
  chrome.alarms.get('flush', (alarm) => {
    if (!alarm) chrome.alarms.create('flush', { periodInMinutes: FLUSH_PERIOD_MIN });
  });
  chrome.alarms.get('eod_reminder', (alarm) => {
    if (!alarm) {
      chrome.alarms.create('eod_reminder', {
        when: getNextAlarmTime(18, 0),
        periodInMinutes: 24 * 60
      });
    }
  });
  await initTracking('installed');
});

chrome.runtime.onStartup.addListener(async () => {
  console.log('[TabTracker] Browser started.');
  await initTracking('startup');
});

// SW woke up due to an event (not install/startup) – ensure state is loaded
// This self-invoking async IIFE runs every time the SW script executes
(async () => {
  try {
    await restoreState();
    // If we have a stale sessionStartTime from before SW was killed, reset it
    if (state.activeTabId && state.sessionStartTime) {
      const age = Date.now() - state.sessionStartTime;
      // If session start is more than 5 minutes old and SW just woke, it's stale
      // Reset to now to avoid crediting idle time
      if (age > 5 * 60 * 1000) {
        console.log('[TabTracker] Stale session detected (age %dms), resetting start time', age);
        state.sessionStartTime = Date.now();
        await saveState();
      }
    }
    chrome.idle.setDetectionInterval(IDLE_THRESHOLD_SEC);
  } catch {}
})();

// ── Message Handler ────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_TODAY_DATA') {
    (async () => {
      await restoreState();
      await commitSession();
      const dayKey = getTodayKey();
      const data   = await getDayData(dayKey);
      sendResponse({ success: true, data, dayKey });
    })();
    return true;
  }

  if (message.type === 'GET_ALL_DAYS') {
    (async () => {
      // Also flush today's session first
      await restoreState();
      await commitSession();
      const keys    = await getAllDayKeys();
      const allData = [];
      for (const key of keys) {
        allData.push(await getDayData(key));
      }
      sendResponse({ success: true, days: allData });
    })();
    return true;
  }

  if (message.type === 'GET_DAY_DATA') {
    (async () => {
      const data = await getDayData(message.dayKey);
      sendResponse({ success: true, data });
    })();
    return true;
  }

  if (message.type === 'CLEAR_DAY') {
    (async () => {
      await chrome.storage.local.remove(message.dayKey);
      sendResponse({ success: true });
    })();
    return true;
  }

  if (message.type === 'CLEAR_ALL') {
    (async () => {
      const keys = await getAllDayKeys();
      await chrome.storage.local.remove(keys);
      sendResponse({ success: true });
    })();
    return true;
  }
});
