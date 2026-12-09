const DEFAULT_SETTINGS = {
  notifyRunning: true,
  notifyPending: true,
  notifyDone: true
};

async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function getTabStates() {
  const { tabStates } = await chrome.storage.local.get("tabStates");
  return tabStates || {};
}

async function saveTabState(tabId, data) {
  const tabStates = await getTabStates();
  tabStates[String(tabId)] = { ...data, updatedAt: Date.now() };
  await chrome.storage.local.set({ tabStates });
}

async function removeTabState(tabId) {
  const tabStates = await getTabStates();
  if (tabStates[String(tabId)]) {
    delete tabStates[String(tabId)];
    await chrome.storage.local.set({ tabStates });
  }
}

async function updateBadge() {
  const { notifMap = {} } = await chrome.storage.local.get("notifMap");
  const count = Object.keys(notifMap).length;
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  if (count > 0) {
    await chrome.action.setBadgeBackgroundColor({ color: "#FF9F0A" });
  }
}

async function focusTabAndWindow(tabId, windowId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const targetWinId = tab.windowId || windowId;
    if (targetWinId) {
      await chrome.windows.update(targetWinId, { focused: true, drawAttention: false });
    }
    await chrome.tabs.update(tabId, { active: true });
  } catch (err) {
    console.warn("无法定位原标签页，可能已关闭:", err);
  }
}

async function clearNotificationsForTab(tabId) {
  const { notifMap = {} } = await chrome.storage.local.get("notifMap");
  let changed = false;
  for (const [nid, info] of Object.entries(notifMap)) {
    if (info.tabId === tabId) {
      chrome.notifications.clear(nid);
      delete notifMap[nid];
      changed = true;
    }
  }
  if (changed) {
    await chrome.storage.local.set({ notifMap });
    await updateBadge();
  }
}

async function sendDesktopNotification({ tabId, windowId, status, title, url, isTest = false }) {
  const settings = await getSettings();

  if (!isTest) {
    if (status === "running" && !settings.notifyRunning) return;
    if (status === "pending" && !settings.notifyPending) return;
    if (status === "done" && !settings.notifyDone) return;

    try {
      const tab = await chrome.tabs.get(tabId);
      const win = await chrome.windows.get(tab.windowId);
      if (tab.active && win.focused) return;
    } catch {
      return;
    }
  }

  const cleanTitle = (title || "Gemini 对话")
    .replace(/\s*-\s*Google Gemini$/i, "")
    .trim() || "Gemini 对话";

  let notifTitle = "";
  let notifMessage = "";
  const contextMessage = "Gemini · 点击查看后才会消失";

  if (status === "pending") {
    notifTitle = "⏳ Pending · 等待你的操作";
    notifMessage = `「${cleanTitle}」需要你确认或输入，任务已暂停。`;
  } else if (status === "running") {
    notifTitle = "⚡ Running · Gemini 正在执行任务";
    notifMessage = `「${cleanTitle}」正在后台处理中，点击查看进度。`;
  } else {
    notifTitle = "✅ Done · Gemini 任务已完成";
    notifMessage = `「${cleanTitle}」已生成完毕，点击进入对应窗口。`;
  }

  const notifId = `gemini_${status}_${tabId}_${Date.now()}`;

  const { notifMap = {} } = await chrome.storage.local.get("notifMap");
  notifMap[notifId] = { tabId, windowId, url };
  await chrome.storage.local.set({ notifMap });
  await updateBadge();

  chrome.notifications.create(notifId, {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: notifTitle,
    message: notifMessage,
    contextMessage,
    priority: 2,
    requireInteraction: true,
    buttons: [{ title: "点击查看并进入窗口" }]
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "GEMINI_STATUS_UPDATE" && sender.tab) {
    const tabId = sender.tab.id;
    const windowId = sender.tab.windowId;
    const payload = {
      tabId,
      windowId,
      status: msg.status,
      title: msg.title || sender.tab.title,
      url: sender.tab.url
    };

    (async () => {
      const prevStates = await getTabStates();
      const prev = prevStates[String(tabId)];
      await saveTabState(tabId, payload);

      if (!prev || prev.status !== msg.status) {
        if (msg.status === "pending" || msg.status === "running" || msg.status === "done") {
          await sendDesktopNotification(payload);
        }
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "FOCUS_TAB") {
    (async () => {
      await focusTabAndWindow(msg.tabId, msg.windowId);
      await clearNotificationsForTab(msg.tabId);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "TEST_NOTIFICATION") {
    (async () => {
      const tabs = await chrome.tabs.query({ url: "https://gemini.google.com/*" });
      const target = tabs[0] || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
      if (target) {
        await sendDesktopNotification({
          tabId: target.id,
          windowId: target.windowId,
          status: msg.status || "pending",
          title: target.title || "测试会话窗口",
          url: target.url,
          isTest: true
        });
      }
      sendResponse({ ok: true });
    })();
    return true;
  }
});

async function handleNotificationClick(notifId) {
  const { notifMap = {} } = await chrome.storage.local.get("notifMap");
  const target = notifMap[notifId];
  if (target) {
    await focusTabAndWindow(target.tabId, target.windowId);
    delete notifMap[notifId];
    await chrome.storage.local.set({ notifMap });
    await updateBadge();
  }
  chrome.notifications.clear(notifId);
}

chrome.notifications.onClicked.addListener(handleNotificationClick);
chrome.notifications.onButtonClicked.addListener((notifId) => handleNotificationClick(notifId));

chrome.notifications.onClosed.addListener(async (notifId, byUser) => {
  // 只有用户手动关闭时才清除记录；系统超时收起时保留未读计数
  if (!byUser) return;
  const { notifMap = {} } = await chrome.storage.local.get("notifMap");
  if (notifMap[notifId]) {
    delete notifMap[notifId];
    await chrome.storage.local.set({ notifMap });
    await updateBadge();
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await removeTabState(tabId);
  await clearNotificationsForTab(tabId);
});

updateBadge();
