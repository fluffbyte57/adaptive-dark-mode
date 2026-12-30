// Keyboard shortcut: flip dark mode for the current site.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-site' || !tab?.url || !/^(https?|file):/.test(tab.url)) return;
  const host = new URL(tab.url).hostname || 'local-files';
  const status = await chrome.tabs.sendMessage(tab.id, 'status', { frameId: 0 }).catch(() => null);
  const { sites } = await chrome.storage.local.get({ sites: {} });
  if (status?.active) sites[host] = 'off';
  else if (sites[host] === 'off') delete sites[host];
  else sites[host] = 'on';
  await chrome.storage.local.set({ sites });
});
