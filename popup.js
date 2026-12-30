const $ = id => document.getElementById(id);

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const usable = /^(https?|file):/.test(tab?.url || '');
  const host = usable ? new URL(tab.url).hostname || 'local-files' : null;
  const settings = await chrome.storage.local.get({ enabled: true, brightness: 1, sites: {} });

  async function render() {
    const mode = settings.sites[host] || 'auto';
    $('enabled').checked = settings.enabled;
    $('controls').inert = !settings.enabled;
    $('brightness').value = settings.brightness;
    $('host').textContent = host || 'This page';
    $('modes').inert = !usable;
    for (const b of $('modes').children) b.setAttribute('aria-pressed', usable && b.dataset.mode === mode);

    if (!settings.enabled) return void ($('status').textContent = 'Turned off everywhere.');
    if (!usable) return void ($('status').textContent = 'Edge does not let extensions change this page.');
    const s = await chrome.tabs.sendMessage(tab.id, 'status', { frameId: 0 }).catch(() => null);
    $('status').textContent =
      !s ? 'Reload this page to start using dark mode here.' :
      mode === 'off' ? 'Off for this site.' :
      s.active ? 'Darkening this page.' :
      'Already dark, so it is left alone.';
  }

  async function save(change) {
    Object.assign(settings, change);
    await chrome.storage.local.set(change);
    setTimeout(render, 60);
  }

  $('enabled').onchange = e => save({ enabled: e.target.checked });
  $('brightness').oninput = e => save({ brightness: Number(e.target.value) });
  $('modes').onclick = e => {
    const mode = e.target.dataset.mode;
    if (!mode) return;
    const sites = { ...settings.sites };
    if (mode === 'auto') delete sites[host]; else sites[host] = mode;
    save({ sites });
  };
  render();
})();
