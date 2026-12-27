const menu = "add-term";
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: menu,
    title: "역자 용어집에 추가",
    contexts: ["selection"],
  });
});
chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== menu || !info.selectionText) return;
  const draft = crypto.randomUUID();
  const domain = info.pageUrl ? new URL(info.pageUrl).hostname : "";
  await chrome.storage.session.set({
    [draft]: { source: info.selectionText.trim(), domain },
  });
  await chrome.tabs.create({
    url: chrome.runtime.getURL("options.html#" + draft),
  });
});
