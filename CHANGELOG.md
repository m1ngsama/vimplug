# Changelog

## [0.0.19] - 2026-12-29

### Added

- Pause after a prefix such as `g` or `y` to see the shortcuts available on the
  current site. Settings now warns about conflicting bindings.
- In Safari, press `T` and type `:closed` to search recently closed tabs.
  Add a word such as `:closed github` to filter the list by URL.
- Use `:` to copy several link URLs in order or choose a pane for scrolling.
  To assign shortcuts, add `map yc hintCopyUrls` and `map gp hintScroll` in **Text**.
- Turn on **Confirm text hints** to wait for Enter when filtering links by text.
  Typing a complete label still follows the link immediately.

### Changed

- `T` and `o` match words across titles and URLs. Title prefixes and whole phrases
  rank above abbreviations.
- Private windows keep new marks in session storage and find queries on the page.
  Tab searches stay within the current browsing mode. The update leaves existing
  saved marks and search history untouched.
- On pages with more than 1,000 matches, find highlights the group containing the
  current match. Use `n` and `N` to reach every result.

### Fixed

- Moving focus inside a web component no longer turns typing into commands.
  `gi` skips unavailable fields and stays inside the active dialog.
- Choosing a candidate with an input method leaves the search or command panel open.
- Hints cancel when a target moves, becomes covered or changes its destination.
- Find reveals matches in nested panes. Escape restores the original scroll
  positions when you cancel the search.
- Safari tracks closed tabs across window moves. If a new window request fails,
  `W` leaves the original tab open.

[Earlier releases](https://github.com/m1ngsama/vimplug/releases)

[0.0.19]: https://github.com/m1ngsama/vimplug/compare/v0.0.18...v0.0.19
