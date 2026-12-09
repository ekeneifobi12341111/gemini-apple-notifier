(() => {
  let lastStatus = "idle";
  let debounceTimer = null;

  function detectStatus() {
    const actionButtons = Array.from(document.querySelectorAll("button, [role='button']"));
    const hasPending = actionButtons.some((btn) => {
      if (btn.disabled || btn.offsetParent === null) return false;
      const text = (btn.innerText || btn.getAttribute("aria-label") || "").trim();
      return /^(Confirm|Approve|Allow|Continue|Run|Accept|确认|允许|批准|继续|运行)$/i.test(text);
    });
    if (hasPending) return "pending";

    const isRunning = actionButtons.some((btn) => {
      if (btn.offsetParent === null) return false;
      const label = (btn.getAttribute("aria-label") || btn.innerText || "").trim();
      return /Stop|停止生成|停止响应|停止/i.test(label);
    });
    if (isRunning) return "running";

    if (lastStatus === "running") return "done";
    return "idle";
  }

  function reportStatus() {
    const nextStatus = detectStatus();
    if (nextStatus === lastStatus) return;

    lastStatus = nextStatus;
    chrome.runtime.sendMessage({
      type: "GEMINI_STATUS_UPDATE",
      status: nextStatus,
      title: document.title
    }).catch(() => {});
  }

  const observer = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(reportStatus, 350);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-label", "disabled", "class"]
  });

  setTimeout(reportStatus, 800);
})();
