# Safari

## Requirements

Safari 16.4+ (macOS 13.3+). `scripting.registerContentScripts` landed in 16.4 and the
engine depends on it. iOS and iPadOS are not supported.

## Installing

For the prebuilt app, follow the [Safari install steps](../README.md#safari).
To build the host app yourself, install Xcode and run these commands in the repository.

```sh
pnpm install --frozen-lockfile
pnpm build:app
```

The build produces `dist/vimplug.app`, a universal app signed ad hoc with the
version from `package.json`. Copy it to Applications and open it once to register
the extension with Safari.

The signing step embeds the sandbox entitlement that Safari requires. macOS can
still block an app downloaded through a browser or AirDrop because the release
build is unnotarized. Review [Apple’s guidance](https://support.apple.com/en-us/102445)
if you see a security warning.

To sign with an [Apple Development certificate](https://developer.apple.com/help/account/certificates/certificates-overview)
on your Mac, create the certificate in **Xcode → Settings → Accounts**. Replace
`YOUR_TEAM_ID` below with the `OU` value from the certificate subject. Safari
then keeps the extension across restarts without “Allow Unsigned Extensions”.

```sh
security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject
DEVELOPMENT_TEAM=YOUR_TEAM_ID pnpm build:app
```

`pnpm package:app` zips the app as `dist/vimplug-safari.zip`. The Release workflow runs it
on a macOS runner and attaches the zip to each published release.

## Distribution and signing

Safari resets "Allow Unsigned Extensions" each time it quits. The project’s
[signing discussion](https://github.com/m1ngsama/vimplug/issues/10) covers the
current release policy.

- **Public distribution** through the Mac App Store or with a notarized Developer ID
  build requires Apple Developer Program membership.
- **Developer ID works outside the App Store as of Safari 18.4** (macOS 15.4). Before that,
  App Store distribution was the only route that avoided the unsigned-extensions toggle, so
  older answers saying otherwise are out of date. This matters here: it means shipping a
  signed `.app` from a GitHub release, with no App Store review and no GPL conflict.
- **An Apple Development certificate works only on the Mac that holds it.** Safari accepts
  the build as signed, but Gatekeeper rejects it everywhere else.

### Opt-in Developer ID builds

The public release remains ad-hoc signed. To build with an existing Developer ID
Application certificate, provide its full name and matching team:

```sh
DEVELOPMENT_TEAM=ABCDE12345 \
DEVELOPER_ID_APPLICATION="Developer ID Application: Example Company (ABCDE12345)" \
pnpm build:app
```

This enables secure timestamps and explicit distribution entitlements without
`get-task-allow`. It does not notarize the app. Only adding `NOTARY_PROFILE` submits it to
Apple, using credentials already stored with `notarytool store-credentials`:

```sh
DEVELOPMENT_TEAM=ABCDE12345 \
DEVELOPER_ID_APPLICATION="Developer ID Application: Example Company (ABCDE12345)" \
NOTARY_PROFILE=vimplug-release pnpm package:app
```

The command uploads a temporary zip, waits for `Accepted`, staples and validates the
ticket, then creates the release zip. Rejection or tool failure stops the build. The script
does not import certificates or create credentials; signing may still prompt for Keychain
access. A distributable build needs Safari 18.4 or later. The default release workflow does
not enable this path.

## Generating the Xcode project

The project is generated once and committed. It is only regenerated when the set of
files in `dist/safari` changes (adding a new entry point, for example).

```sh
pnpm build:safari
xcrun safari-web-extension-converter dist/safari \
  --project-location xcode \
  --app-name vimplug \
  --bundle-identifier space.m1ng.vimplug \
  --swift --macos-only --no-prompt --no-open
```

**Do not pass `--copy-resources`.** Without it the project *references* `dist/safari`
(`path = ../../../dist/safari/content.js` in `project.pbxproj`) instead of copying it, so
a `pnpm build:safari` is picked up by the next Xcode build with no sync step. Passing
`--copy-resources` snapshots the files and you get stale extension code that looks like a
caching bug.

Adding a new file to `dist/safari` means adding it to the Xcode project too — the project
enumerates the files it references at generation time.

Regenerating also resets `MACOSX_DEPLOYMENT_TARGET` to whatever macOS the generator ran on,
which silently narrows the supported range. Set it back to 13.3 to match Safari 16.4.

## Building the app

`pnpm build:app` runs `scripts/build-app.ts`, which builds `dist/safari`, then drives
`xcodebuild` into `dist/xcode` and copies the result to `dist/vimplug.app`. Extension
resources land at `vimplug.app/Contents/PlugIns/vimplug Extension.appex/Contents/Resources/`.

Three things in there are load-bearing.

`MARKETING_VERSION` is passed on the command line from `package.json`, because the project
file holds a `1.0` placeholder that would otherwise ship as the app's version.

The ad-hoc and Apple Development builds rely on generated entitlements. Do not add
`CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO` to those paths: it drops the sandbox entitlement,
and Safari refuses the extension. Developer ID builds instead supply complete
`Distribution.entitlements` files for both targets before disabling base injection.

Both build products are unregistered from LaunchServices at the end. `xcodebuild` registers
whatever it builds, so without that step every build adds another vimplug to Safari's
extension list, identical in name, version and icon to the installed one and offering the
same Uninstall button. Only `/Applications/vimplug.app` should ever be registered. To see
what is:

```sh
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
  -dump | grep -E 'path:.*vimplug.*\.app'
```

## Loading for development

Recent Safari loads an unpacked extension directly, with no host app involved. Prefer this
while developing; the app is for installing.

1. Safari > Settings > Advanced > check "Show features for web developers".
2. Safari > Settings > Developer > check "Allow unsigned extensions". This resets whenever
   Safari restarts.
3. Safari > Settings > Developer > "Add Temporary Extension…", then pick the `dist/safari`
   directory itself, not a file inside it.
4. Safari > Settings > Extensions > enable vimplug and set site access to "Always Allow on
   Every Website". Without site access `registerContentScripts` silently injects nothing,
   which looks identical to a broken build.

To test the packaged form instead, follow "Installing" above. Enable only one at a time: a
temporary extension and an installed app are separate extensions to Safari, and the
`window.__vimplugLoaded` guard is per-extension, so both enabled means every key twice.

Background console: Safari > Develop > Web Extension Background Content > vimplug.

## Manifest fields Safari rejects

`safari-web-extension-converter` warns about unsupported manifest keys. Findings so far,
each pinned by a test in `src/shared/manifest-def.test.ts`:

| Field | Status |
| --- | --- |
| `background.type: "module"` | Rejected. Background is built as IIFE for both targets. |
| `options_ui.open_in_tab` | Ignored. Emitted for Chrome only. |
| `history`, `bookmarks`, `sessions` permissions | Rejected. Requested for Chrome only. |

Without these permissions, `o` can still search open tabs, open a URL or run a web
search. `b` and `B` explain why Safari bookmarks are unavailable. vimplug stores up
to 25 closed tabs in `storage.session`. `X` restores the last one. In `T`, type
`:closed` and an optional search term to select a closed URL. Both actions respect
the boundary between normal and private windows. The tab reopens at its old position
in the window it belonged to when you closed it. If that window is gone, the
tab opens in the current window. Moving a tab with `W` leaves the list unchanged.
The browser does not restore the tab's back history.

`W` requests a new window with the same URL and browsing mode. Before closing
the original tab, vimplug checks its URL, window, index and browsing mode again.
If any have changed, the original stays open. The new page does not carry over
unsaved form data. If the startup request fails, vimplug keeps searches in memory
and avoids reading or writing regular marks.

## `excludeMatches` is ignored

Safari accepts `scripting.registerContentScripts` but silently ignores `excludeMatches`
(FB16590857), so disabled sites cannot be expressed the way they are on Chrome. Safari
instead loads `bootstrap.js`, which confirms the site is enabled before importing the
engine, and does nothing if it cannot confirm. See `src/background/injection.ts`.

## Testing with system WebKit

Run `pnpm test:webkit` on macOS 15.4 or later with Xcode. The command builds
`dist/safari` and loads it through `WKWebExtensionController` in offscreen
`WKWebView` instances. The test uses an in-memory data store and limits website access to
`127.0.0.1`. It leaves Safari and its settings alone.

The test waits for the background worker to register the content script and checks
that the engine starts in both the main page and an iframe. It sends synthetic
keystrokes and checks how WebKit handles each command.

- `Option+f` requests two links in order, both with `shouldBeActive` set to `false`.
  The host records the requests without opening any tabs.
- Moving from a button to a field in the same open shadow root leaves `x` to
  the field. The host inserts the text, moves back to the button and checks
  that `gi` returns to the field containing `x`.
- Snapshots check that `/` highlights text directly under an open shadow root
  and inside a child `div`. Both highlights clear when the query stops matching.
- `MA` saves a position in the first tab. Pressing `` `A `` in a second tab
  activates the first and restores its position without scrolling the second.
- `W` requests the current URL in a private window. The host declines the first
  request and accepts the second. Only the second triggers a close request.
- The host reports a tab opening and closing. Pressing `X` requests that URL in
  the same window at the original index, with the new tab active.
- Pressing `Option+p` twice pins and unpins the host tab. Pressing `Option+m`
  twice mutes and unmutes it.
- `zi`, `zo` and `z0` change page zoom. `gF` returns focus to the main page.
  Two ordinary visits reuse a cached script. Pressing `R` fetches a new copy.

On macOS 15.7.3, bare text next to a block element in the same shadow root
remained uncolored even when the page applied its own highlight. This matches
[WebKit bug 320445](https://bugs.webkit.org/show_bug.cgi?id=320445).

Physical keyboard shortcuts, input method candidates, the Safari tab bar,
audio playback and network caching still need a check in Safari.

## Manual checklist

Run these by hand before a release, with the extension loaded per "Loading for
development" above. Serve fixtures over HTTP — content scripts do not match `about:blank`
or `data:` URLs:

```sh
pnpm build:safari
python3 -m http.server 8000
```

| # | What only Safari can answer | Steps | Expected |
| --- | --- | --- | --- |
| 1 | The background worker runs at all | Open a long page, press `j` | The page scrolls. The background is the only thing that registers content scripts, so if nothing responds anywhere it never started, and `background` must become `{ scripts: ['background.js'], persistent: false }` in `src/shared/manifest-def.ts`. The build already emits IIFE, so no build change is needed. |
| 2 | The fail-closed bootstrap | Add `site <host> { disable }`, reload | `document.documentElement.dataset.vimplug` is undefined and `j` does nothing. This is the check that differs by platform: Chrome never injects, Safari injects `bootstrap.js` and stops there. |
| 3 | The settings page is reachable | Settings > Extensions > vimplug > Settings | The page opens. Safari ignores `open_in_tab`, so this button is the only way in. |
| 4 | Settings reach the page | Rebind "Scroll down" to `d`, then export from Text, edit the file, import it back | The rebind works on any page and the edited configuration is in force |
| 5 | The toolbar button | Click it on any site | The badge reads `off`, the page reloads, keys do nothing; clicking again restores it. No automated counterpart on any platform: Playwright drives pages, not the browser's own toolbar. |
| 6 | Permissions Safari withholds | Press `o` and type part of an open tab's title; then press `b`; then close a tab with `x` and press `X` | The tab is offered and Enter switches to it. `b` explains why bookmarks are unavailable. `X` reopens the closed tab where it was. Close it again, press `T`, type `:closed` and select its URL to restore it. |
| 7 | Storage survives a restart | Scroll down, press `Ma`, quit and reopen Safari, press `` `a `` | The position is restored |
| 8 | The installed app registers the extension | Install the release zip as README describes, open the app once | vimplug appears under Settings > Extensions without any temporary extension loaded. This is the path README sends people down, and only an ad-hoc signed bundle in Safari can confirm it. |

Find highlighting depends on the CSS Custom Highlight API, which Safari has from 17.2. On
anything older the panel still opens and still scrolls to matches, and only the painting
is skipped; `pnpm test:engine` covers that fallback.
