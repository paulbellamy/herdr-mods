# Live grep

Press `cmd-shift-f` and a popup drops from the top of the window: type a regex and it searches, as you type, the focused terminal's git repo (ripgrep, else `git grep`), the scrollback of every open terminal, and the session logs of any Claude, Codex or omp agent running in them. Results list on the left, a highlighted excerpt of the selected match on the right. Enter opens a file match in nvim in a new tab, or jumps to the terminal where the match was seen.

![Live grep](preview.png)

## What you see

A popup overlay at the top of the window, 1100px wide, 70% of the window tall, 40px down, on the theme's `popover` background with 18px padding and 10px gaps, 13px text.

- **Header row:** "Live grep" in 15px semibold; "searching…" in 11px dim while a search runs; on the right, the match count in 11px dim ("N matches", or "200+ matches"), then the repo folder's basename.
- **Search field:** 36px tall, 9px radius, accent-colored border, theme background, 12.8px text, placeholder "Search (regex, smart case)…".
- **Results (440px tall), split in two:**
  - **List, 420px wide, scrolls.** Each row: a 14px icon (the agent's icon for an agent terminal, else a terminal icon for terminal hits or a file icon for files), the matched line in foreground, and under it in 11.5px dim either `path:line`, `address · where · screen`, or `address · where · Agent log`. The selected row and hovered rows get the theme `hover` background, 7px radius.
  - **Preview, fills the rest, 8px radius, bordered.** For a file or scrollback hit: a dim header (path, or `address · where`) with "lines A–B · match at N" on the right, then a read-only, syntax-colored excerpt at 12px, 9 lines either side of the match, with the match line under a translucent accent bar (accent + `55` alpha). For a log hit: `address · where · Agent session log` and the matched snippet as text.
- **Empty state:** one dim line: "Type at least 2 characters.", "Searching…", "No matches.", or the search tool's error in the `blocked` color (e.g. a half-typed regex).

## How it behaves

- Search starts at 2 characters, debounced 150ms; a newer keystroke discards older results.
- Smart case: all-lowercase is case-insensitive, any uppercase makes it case-sensitive.
- Order: scrollback hits (up to 100), then agent log hits (deduplicated per terminal, total terminal + log hits capped at 200), then file hits (up to 200, at most 5 per file, lines cut at 200 columns).
- `up` / `down` move the selection (wrapping) and update the preview. `escape` closes. `cmd-shift-f` again closes.
- Enter or click on a file hit: closes and opens a new tab named `file:line` in the repo root running `sh -c 'exec ${VISUAL:-${EDITOR:-nvim}} "$@"' editor +line ./path`. `+line` works in vim, nvim, nano, emacs, micro and kakoune; editors that don't take it open at the top.
- Enter or click on a scrollback hit: closes, focuses the terminal's pane (or peeks it over the tab if it has no pane, e.g. a sub-agent), scrolls to top, then down to 9 lines above the match.
- Enter or click on a log hit: closes and focuses or peeks the terminal, no scroll.
- The wheel over the preview does nothing, so the highlight bar stays on the match.
- Terminal scrollback and logs are snapshotted once per open; reopen to pick up new output.

## Built from

- Files: `mods/livegrep/mod.json`, `mods/livegrep/main.js`, and `keys.json` at the root.
- `mod.json`: `title: "Live grep"`, `place: "none"`, `overlay: { kind: "popup", at: "top", width: 1100, height: 0.7, offset: 40 }`.
- `keys.json`: `global` `cmd-shift-f` -> `mod.open:livegrep`; `mod:livegrep` `cmd-shift-f` -> `overlay.close`.
- `main.js`: one `View` class using `gpui-kit` (`View`, `div`, `image`, `svg`) and `gpui-base` (`v_flex`, `h_flex`, `InputState`, `Input`, `EditorState`, `Editor`). From `herdr`: `exec`, `hc`, `home`, `terminals`, `panes`, `focused`, `spaces`, `run`, `theme`, `settings`, `props`, `closeOverlay`, `readTextFile`.
- Repo root: `focused().cwd` (or the active space's folder), then `git rev-parse --show-toplevel`; falls back to the cwd.
- Scrollback: for each live terminal, `hc read <address> --lines 100000`, searched in JS with the same regex.
- Agent session log per terminal, found from `hc get <address> --json` foreground `argv[0]`:
  - `claude`: reads `~/.claude/sessions/<pid>.json` for `sessionId` and `cwd`, log at `~/.claude/projects/<cwd with non-alphanumerics as ->/<sessionId>.jsonl`.
  - `codex`: `sqlite3 ~/.codex/state_5.sqlite` for the newest top-level thread's `rollout_path` in that cwd.
  - `omp`: `lsof -Fn -p <pid>`, the open `.jsonl` not starting with `__`.
- Logs searched with `rg --only-matching` (else `grep -o -H --null -E`) and a pattern that grabs up to 80 chars either side of the match inside one JSON string; `\n`, `\t`, `\"` unescaped for display.
- Files: `rg --vimgrep --null --smart-case --max-count 5 --max-columns 200 --max-columns-preview -e <q> -- .` in the repo root, else `git grep -z -n -I --untracked --max-count 5 -E [-i] -e <q>` (smart case done by hand: `-i` when the query has no capitals). The parser takes both `line:col:text` and `line\0text`. The log pattern uses plain `(...)` groups, since `grep -E` has no `(?:...)`. Preview reads the file with `readTextFile`, language from the extension via the Files panel's table (`ts/tsx/mts/cts/jsx/mjs` -> `js`, `toml` -> `yaml`, `jsonc` -> `json`, `svelte/vue` -> `html`). Syntax colors from theme ANSI slots (keyword `ansi5`, string `ansi2`, comment `dim`, function `ansi4`, type `ansi3`, number `ansi1`, constant `ansi6`).
- Commands: `tab.new`, `pane.focus`, `terminal.peek`, `terminal.scroll`.
- Icons: `mods/workspace-chrome/terminal.svg`, `mods/files/file.svg` (shipped), or the pane program's own icon.

## Watch out

- **Runs programs and reads outside its folder.** It runs `rg` or `git grep`/`grep`, `git`, `sqlite3`, `lsof` and `hc`, reads the scrollback of every live terminal, `~/.claude/sessions/*.json`, Claude/Codex/omp session logs, and the Codex state DB at `~/.codex/state_5.sqlite`. No network.
- **ripgrep is optional.** `rg` is used when `command -v rg` finds it (checked once, on first search); otherwise `git grep` and `grep`, which take POSIX ERE, not rg's regex syntax. Codex logs need `sqlite3`, omp logs need `lsof` (both stock on macOS).
- The Codex query string-interpolates the cwd into SQL. Single quotes are doubled, which covers the obvious case, but a parameterized query would be safer. Two Codex sessions in one folder both resolve to the newest one.
- Claude's project folder name is derived by replacing every non-alphanumeric character in the cwd with `-`; if Claude changes that scheme, Claude logs silently drop out. Codex depends on the private `threads` / `thread_spawn_edges` schema and the `state_5` file name.
- The query is passed raw into the log regex `(?:q)`, so a regex that differs between JS and Rust syntax can match in one source and error in another. Scrollback search silently returns nothing on an invalid JS regex.
- The highlight bar's position is hardcoded: 19px line height, 0px top offset, measured at font size 12. Change the font size and the bar drifts. The excerpt is kept to 19 lines so it never scrolls.
- On some failures an `exec` rejects instead of returning a code (e.g. `sqlite3` or `lsof` missing); those are caught per terminal, so that terminal's log is just skipped.
- `hc read --lines 100000` per terminal is held in memory for the open popup.
- File hit count shown as "200+" uses total rows, so it can read "200+ matches" from terminal hits alone.

## Done when

- `cmd-shift-f` opens the popup with the cursor in the field; `cmd-shift-f` or `escape` closes it.
- Typing one character shows "Type at least 2 characters."; typing a word in the repo lists `path:line` hits and the preview shows the match line under the accent bar.
- `up` / `down` wrap and the preview follows.
- Enter on a file hit opens a tab named `file:line` with the editor (`$VISUAL`, else `$EDITOR`, else `nvim`) at that line.
- Text printed earlier in another terminal appears as a `screen` hit; Enter focuses that pane scrolled near it.
- With a Claude session running, words from its conversation appear as `Claude log` hits.
- Typing `(` shows the search tool's error in the blocked color.
- `herdr-app check` passes.
