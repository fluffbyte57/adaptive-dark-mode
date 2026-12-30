# Adaptive Dark Mode

A small Microsoft Edge extension that darkens websites with no dark mode and leaves already-dark sites alone. Photos and videos keep their normal colors.

## Install

1. Click **Code > Download ZIP** on this page and unzip it somewhere permanent.
2. Open `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that contains `manifest.json`.
4. Reload any tabs that were already open.

## Use

Click the toolbar icon to choose a mode for the current site:

- **Auto**: darken the page only if it is light.
- **Always**: darken it even if Auto thinks it is already dark. On a page that really is dark, this turns it light.
- **Off**: leave the site alone.

The popup also has a brightness slider and a switch that turns the extension off everywhere. `Alt+Shift+D` toggles the current site.

## Limits

- Some black logos loaded from other sites can be hard to see.
- Edge does not allow extensions on its own pages, such as settings.

## Privacy

Settings are stored in your browser. The extension makes no network requests.

## License

[MIT](LICENSE)
