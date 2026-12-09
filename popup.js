const STATUS_LABEL = {
  pending: { text: "Pending", cls: "badge-pending" },
  running: { text: "Running", cls: "badge-running" },
  done: { text: "Done", cls: "badge-done" },
  idle: { text: "Idle", cls: "badge-idle" }
};

async function renderTabs() {
  const container = document.getElementById("tab-list");
  const tabs = await chrome.tabs.query({ url: "https://gemini.google.com/*" });
  const { tabStates = {} } = await chrome.storage.local.get("tabStates");

  if (!tabs.length) {
    container.innerHTML = '<div class="empty-state">暂无打开的 Gemini 标签页</div>';
    return;
  }

  container.innerHTML = "";
  for (const tab of tabs) {
    const state = tabStates[String(tab.id)] || { status: "idle" };
    const badge = STATUS_LABEL[state.status] || STATUS_LABEL.idle;
    const cleanTitle = (tab.title || "Gemini 对话").replace(/\s*-\s*Google Gemini$/i, "").trim();

    const card = document.createElement("div");
    card.className = "tab-card";
    card.innerHTML = `
      <span class="tab-title" title="${cleanTitle}">${cleanTitle}</span>
      <span class="badge ${badge.cls}">${badge.text}</span>
    `;
    card.addEventListener("click", () => {
      chrome.runtime.sendMessage({
        type: "FOCUS_TAB",
        tabId: tab.id,
        windowId: tab.windowId
      });
    });
    container.appendChild(card);
  }
}

async function initSettings() {
  const keys = ["notifyRunning", "notifyPending", "notifyDone"];
  const { settings = {} } = await chrome.storage.local.get("settings");
  const current = {
    notifyRunning: true,
    notifyPending: true,
    notifyDone: true,
    ...settings
  };

  for (const key of keys) {
    const el = document.getElementById(key);
    el.checked = Boolean(current[key]);
    el.addEventListener("change", async () => {
      current[key] = el.checked;
      await chrome.storage.local.set({ settings: current });
    });
  }
}

document.getElementById("testPending").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "TEST_NOTIFICATION", status: "pending" });
});

document.getElementById("testRunning").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "TEST_NOTIFICATION", status: "running" });
});

renderTabs();
initSettings();
