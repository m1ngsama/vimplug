# Key reference

[Install](../README.md#install) · [Configure keys](../README.md#configuration) · [Safari](SAFARI.md)

Press `?` to see the keys available on the current site. Use `:` to run an action by name,
including actions with no default key.

Keys are case-sensitive. Type `gg` as two presses. `<A-f>` means Alt+F, or
Option+F on a Mac. Press `Esc` to cancel. In hint and visual modes, Ctrl also
cancels. You can rebind normal-mode actions in **Keys** or **Text**. The controls
inside other modes are fixed.

[Scroll](#scroll) · [Links](#links) · [Navigation](#navigation) · [Tabs](#tabs) ·
[Find](#find) · [Marks](#marks) · [Text](#text) · [Media](#media) · [Commands](#commands)

## Scroll

| Keys | Action |
| --- | --- |
| `j` `k` | Scroll down or up |
| `h` `l` | Scroll left or right |
| `d` `u` | Scroll half a page down or up |
| `gg` `G` | Jump to the top or bottom |
| `%` | Jump to a percentage of the page, as in `50%` |
| `0` `$` | Jump to the left or right edge |

Hold a scroll key to keep moving. Many commands accept a count. For example,
`5j` scrolls five steps, `3K` moves three tabs forward and `2gu` goes up two URL
levels. Counts cannot start with `0` because it has its own action.

Scrolling first tries a scrollable ancestor of the focused element, then the last clicked
element, then the viewport center, before falling back to the document. This lets `j`
work in apps whose page does not itself scroll.

To choose a pane yourself, run **Choose a scroll area by hint** from `:` or add
`map gp hintScroll` in **Text**. Clicking, focusing another element or removing
the pane restores automatic targeting.

## Links

| Keys | Action |
| --- | --- |
| `f` | Show labels on clickable elements |
| `F` | Open a labeled link in a new tab |
| `<A-f>` | Open several links in background tabs |
| `gh` | Hover over an element |
| `yf` | Copy a link URL |
| `gf` `gF` | Focus an iframe by label or return to the page |

With `yf`, only links with an address get hints. `<A-f>` offers only HTTP and HTTPS
links, so picking a hint cannot press a button on the page.

While hints are showing, characters that are not a hint label narrow the hints by link
text. The last candidate left fires once you pause, or at once on Enter, and Backspace
takes back a character. Typing a label in capitals, with Shift held, opens the link in a
background tab. Turn on **Confirm text hints** or add `set hintConfirm = true` to wait
for Enter after a text match. This keeps a pause in the middle of a word from
turning the next letter into a command. Complete hint labels still work immediately.

To copy several links, run **Copy multiple link URLs by hint** from `:` or add
`map yc hintCopyUrls` in **Text**. Pick links in order. Pick one again to
remove it. Finish any partial label and press Enter to copy one URL per line.
Escape cancels without changing the clipboard.

Hints reach inside same-origin iframes and open shadow roots. A hidden checkbox
or radio button gets a hint on its label. `gh` sends hover events to open menus
built with script. CSS-only `:hover` menus require a pointer.

If a pane scrolls and moves a target, the hints disappear. Press `f` again to
refresh them. vimplug checks the target again before acting and cancels if the
page has covered it or changed its text or destination. Switching away from the
window cancels pending hints. Password values never enter the text filter.

In **Text**, use `set hintChars = "fjdkslaghrueiwo"` to choose the letters for
labels. Use at least two distinct letters. Case does not count.

## Navigation

| Keys | Action |
| --- | --- |
| `H` `L` | Go back or forward |
| `r` `R` | Reload normally or bypass the cache |
| `o` `O` | Open a URL or search here or in a new tab |
| `ge` `gE` | Edit the current URL and open it here or in a new tab |
| `b` `B` | Search bookmarks here or in a new tab (Chrome and Edge) |
| `gu` `gU` | Go up one URL level or jump to the site root |
| `[[` `]]` | Follow the previous or next page link |
| `yy` `yl` `ym` | Copy the page URL, title or Markdown link |
| `p` `P` | Open the clipboard URL here or in a new tab |
| `zi` `zo` `z0` | Zoom in, zoom out or reset zoom |
| `gs` | View page source (Chrome) |

`]]` and `[[` follow the page's own next and previous links, and fall back to a
`page=` or `/page/` number in the URL.

`o` includes a row for what you typed alongside matching tabs, bookmarks and
history. In a private Chrome window, `o` skips browsing history. Safari allows
tab search, URL navigation and web searches. It withholds history and bookmarks,
so `b` and `B` explain the restriction.

`z0` resets zoom to 100% in Safari and to the browser default in Chrome.

## Tabs

| Keys | Action |
| --- | --- |
| `T` | Search open tabs |
| `t` `yt` | Open a new tab or duplicate the current one |
| `J` `K` | Go to the previous or next tab in the tab bar |
| `gT` `gt` | Same as `J` and `K` |
| `^` | Return to the tab you were just using |
| `g0` `g$` | Jump to the first or last tab |
| `<` `>` | Move the tab left or right |
| `W` | Move the tab to a new window |
| `<A-p>` `<A-m>` | Toggle pin or mute for the tab |
| `x` `X` | Close the tab or reopen the last closed tab |

`T` and `o` match words in any order across a tab's title and URL. Try `ghpr` for
"GitHub Pull Requests". Title prefixes and whole phrases rank above abbreviations.
With no query, `T` lists recently used tabs first. Both commands show tabs from
the same browsing mode as the current window. Selecting a tab in another window
brings that window forward. Press `^` to return to the previous tab in the same
browsing mode.

Safari withholds the browser’s list of closed tabs. vimplug keeps the last 25
closed tabs for this session. Press `X` to reopen the latest, or press `T` and
type `:closed` followed by an optional URL fragment. For example,
`:closed github` lists closed GitHub URLs. Select a row and press Enter to reopen it.
Normal and private windows see only their own entries. If you dragged a tab
between windows, vimplug uses its position in the last window. If that window
has closed, the tab reopens in the current one. Restoring a URL does not restore
its back history.

In Safari, `W` opens the URL in a new window in the same browsing mode, then
closes the original tab. Unsaved form data does not transfer. The move leaves
the closed tab list unchanged. If Safari lacks `tabs.move`, `<` and `>` report
that the action is unavailable.

## Find

| Keys | Action |
| --- | --- |
| `/` | Search the page |
| `n` `N` | Jump to the next or previous match |
| `*` `#` | Find the selection forward or backward |

`/` searches as you type and counts the matches. Enter closes the panel
and selects the current match so `v` starts there. Use `n` and `N` to step through
the rest. If the page has more than 1,000 matches, vimplug highlights the group of 1,000
that contains the current match. You can still reach every match.

During a search, `<Esc>` restores the original scroll positions of the page and any panes
the search moved. After you commit, `<Esc>` clears the highlights and leaves you in place.
Queries use smartcase. For example, `/error` ignores case and `/Error` matches case.

In the find box, Up and Down recall earlier queries, and a query containing `\r` is a
regular expression. For example, `v\d+\r` finds `v12`. In regular windows, `n` and `N`
repeat the search after a reload. Private searches stay on the page and a
reload clears them.

## Marks

| Keys | Action |
| --- | --- |
| `M` | Set a mark, as in `Ma` |
| `` ` `` | Jump to a mark, as in `` `a `` |
| ``` `` ``` | Return to where the last jump started |

A lowercase mark belongs to its page. An uppercase mark works across tabs.
Jumping to it switches to the tab showing that page or reopens it in the current
window. Private windows keep separate marks in extension session storage.
Restarting the browser clears those marks.

## Text

| Keys | Action |
| --- | --- |
| `gi` | Focus the first text field, or use `2gi` for the second |
| `v` | Enter visual mode |
| `i` | Suspend vimplug until Escape |

`gi` skips hidden, disabled and read-only fields. It includes fields in open shadow roots
and stays inside the active modal dialog.

While you compose text, the input method handles the keys. In a search or command panel,
pressing Enter to choose a candidate leaves the panel open.

`<Esc>` in a text field leaves the field, so the next key is a command again. A field with
its popup open, and a code editor, keep `<Esc>` for themselves.

### Visual mode

| Keys | Action |
| --- | --- |
| `h` `j` `k` `l` | Extend the selection left, down, up or right |
| `w` `b` | Extend by word |
| `0` `$` | Extend to the start or end of the line |
| `V` | Select the current line |
| `o` | Move the cursor to the other end of the selection |
| `(` `)` | Move by sentence |
| `{` `}` | Move by paragraph |
| `y` | Copy the selection |
| `p` `P` | Open the selection here or in a new tab |
| `<Esc>` | Cancel the selection |

Use a count with a motion to extend the selection further, as in `3w`.

## Media

| Keys | Action |
| --- | --- |
| `-` `=` | Lower or raise media volume |
| `m` | Mute or unmute media on the page |

## Commands

| Keys | Action |
| --- | --- |
| `:` | Run an action by name |
| `.` | Repeat the last action |
| `?` | Show keyboard help |
| `<Esc>` | Leave the current mode |

Pause for 450 ms after a prefix such as `g` or `y` to see which sequences work
on this site. Keep typing to finish one, or press Escape to cancel.

Actions without a default key include scrolling a full page, closing other tabs,
closing tabs to either side and sending the next key to the page.

In **Keys**, vimplug warns before saving a key that already runs another action
or starts a longer sequence. In **Text**, put the cursor in a site block to
check its bindings against the global ones.
