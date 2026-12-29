<h1 align="center"><img src="assets/icon-128.png" width="72" alt=""><br>vimplug</h1>

<p align="center">
  <strong>Vim keys for Safari and Chrome</strong><br>
  Press <kbd>f</kbd> to follow links, <kbd>/</kbd> to find text and <kbd>T</kbd> to search open tabs.
</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a> ·
  <a href="#keys">Keys</a> ·
  <a href="#configuration">Settings</a> ·
  <a href="https://github.com/m1ngsama/vimplug/releases/latest">Latest release</a>
</p>

<p align="center">
  <img src="docs/demo.webp" width="820" alt="A browser session with a live key log. Press j and k to scroll, f to label links, / to search and n to jump to the next match.">
</p>

## Install

| Setup | Download |
| --- | --- |
| [Safari](#safari) | [Mac app (.zip)](https://github.com/m1ngsama/vimplug/releases/latest/download/vimplug-safari.zip) |
| [Chrome or Edge](#chrome-or-edge) | [Extension (.zip)](https://github.com/m1ngsama/vimplug/releases/latest/download/vimplug-chrome.zip) |

Updates are manual. See the [changelog](CHANGELOG.md) for what's new.

### Safari

Requires Safari 16.4 or later on macOS 13.3 or later. The release app is signed
ad hoc and has not been notarized by Apple.

Safari resets **Allow Unsigned Extensions** when it quits. Turn it back on
after each restart, or [sign a local build with Xcode](docs/SAFARI.md#installing).

1. Unzip `vimplug-safari.zip`, move **vimplug.app** to Applications and open it once.
   If macOS blocks the app, review [Apple’s guidance](https://support.apple.com/en-us/102445)
   before deciding whether to open it.
2. In Safari, go to **Settings → Advanced** and turn on **Show features for web developers**.
   Under **Developer**, turn on **Allow Unsigned Extensions**. In older Safari versions,
   look in the **Develop** menu.
3. In **Settings → Extensions**, enable **vimplug** and grant access to the sites
   where you want to use it.

### Chrome or Edge

1. Unzip `vimplug-chrome.zip` into a folder you plan to keep.
2. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.

To update, export your configuration from **Text** first. Replace the files in
the same folder and click **Reload** on the extensions page. A different folder
can give the extension a new ID and leave your settings behind.

## Keys

Open or reload a web page, click outside any text field and press <kbd>?</kbd>
to see the shortcuts for that site. Press <kbd>Esc</kbd> to close the list.
If nothing happens, check site access and look for an `off` badge on the
[toolbar button](#configuration).

Press <kbd>f</kbd> and type the letters beside a link to follow it.
Start with <kbd>F</kbd> to open it in a new tab. Press <kbd>Esc</kbd> to cancel.

| Keys | What they do |
| --- | --- |
| `j` `k` | Scroll down or up. Hold to keep scrolling. |
| `gg` `G` | Jump to the top or bottom. |
| `/` `n` `N` | Find text, then jump to the next or previous match. |
| `T` `^` | Search open tabs or return to the previous tab. |
| `x` `X` | Close the tab or reopen the last one you closed. |
| `gi` | Focus the first text field. Use `2gi` for the second. |
| `yy` `ym` | Copy the page URL or a Markdown link. |

Pause after `g` or `y` to see which keys can follow. See the
[full key reference](docs/KEYS.md) for more shortcuts.

**In Safari**, vimplug can search open tabs but cannot search bookmarks or
browsing history. `X` reopens a URL from the current session. Press `T` and
type `:closed github` to [find a recently closed GitHub tab](docs/KEYS.md#tabs).

## Configuration

In Safari, open **Settings → Extensions → vimplug → Settings**. In Chrome or Edge,
right-click the toolbar button and choose **Options**. A click on the button itself
toggles vimplug for the current site. The badge reads `off` when disabled.

In **Keys**, click a shortcut and press a key or key combination. Use **Text**
for sequences like `gg` and to import or export your configuration. Both views
edit the same settings and preserve your comments and formatting.

<details>
<summary>See the settings page</summary>

<img src="docs/settings.webp" alt="The Keys view lists actions alongside editable keyboard shortcuts." width="720">

</details>

For example, append these lines in **Text** to scroll half a page with Ctrl+D,
leave `j` and `k` to YouTube and disable vimplug in Gmail.

```
map <C-d> scrollHalfDown

site www.youtube.com {
  unmap j
  unmap k
}

site mail.google.com {
  disable
}
```

Site rules match the exact host. Use `*.youtube.com` to cover subdomains.
If two rules set the same option, the more specific rule wins. A tie goes to
the last rule. By default, keys follow their physical positions across keyboard
layouts. Use `set keyMatching = logical` to match the character you type.

### Colours

The default theme, `system`, follows your desktop. You can pick a theme, override
individual colours or change the theme for one site.

```
set theme = nord
set themeAccent = "#ff5f5f"

site github.com {
  set theme = gruvbox-light
}
```

Other themes include `default-dark`, `default-light`, `gruvbox-dark`,
`catppuccin-mocha`, `catppuccin-latte`, `tokyo-night`, `solarized-dark` and
`solarized-light`.

## Why this exists

vimplug started as an open-source replacement for vimkey on Safari. The same
configuration works in Chrome. You can keep your bindings in version control,
give a site its own shortcuts and leave text fields to the page.

## Engine invariants

Regression tests cover four rules for handling keystrokes.

1. In insert mode, the engine listens only for `Esc`.
2. Modified shortcuts such as Cmd+K go to the page unless explicitly bound.
3. On disabled sites, Chrome skips injection. Safari checks the host before
   starting the engine and stops if it cannot confirm access.
4. Each frame runs one engine, even when a settings change registers the
   content script a second time.

Hints and panels use a shadow root. Find highlights use the CSS Custom Highlight
API so searches leave the page’s markup intact.

## Development

Use Node.js 26 and pnpm. Building the Safari app also requires macOS and Xcode.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Load `dist/chrome` as an unpacked extension, or follow the
[Safari development instructions](docs/SAFARI.md#loading-for-development) for
`dist/safari`. To build `dist/vimplug.app`, run `pnpm build:app`.

<details>
<summary>Tests, benchmarks and build tools</summary>

```sh
pnpm check
pnpm test
pnpm exec playwright install chromium webkit
pnpm test:engine
pnpm test:e2e
```

Unit tests run on Node’s built-in test runner. Browser tests use build artifacts.
`pnpm test:engine` injects `dist/safari/content.js` into WebKit and Chromium with a
small `chrome.*` shim. `pnpm test:e2e` loads the extension in Chromium.

With Xcode on macOS 15.4 or later, `pnpm test:webkit` runs the Safari extension
in an offscreen web view. See [system WebKit tests](docs/SAFARI.md#testing-with-system-webkit)
for coverage and the remaining manual checks.

Before a release, run `pnpm sweep` against live sites. It needs network access.
`pnpm build` enforces a 30 KiB gzip limit on `content.js` for each browser.

`pnpm benchmark --suite held --samples 5 --warmup 1` compares held `j`/`k` on idle pages
and with three 80 ms main-thread blocks after an 800 ms cruise warmup. The default
`--suite latency` keeps the first-scroll, hint-host and find-query metrics. Both use the
existing `dist/safari/content.js` without rebuilding; `--engine chromium` selects Chromium.
JSON records raw callback observations and environment, revision, artifact and fixture
provenance in an OS temporary directory, or a new file given by `--output /tmp/result.json`.
Held steps and callback gaps do not measure actual paint or real Safari. See `--help`.

`pnpm icons` regenerates the extension icons. To capture the repository card,
open [docs/og.html](docs/og.html) locally at 1280 × 640.

</details>

## License

[GPL-3.0-or-later](LICENSE).
