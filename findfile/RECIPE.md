# Find file

Press cmd-o and a popup drops from the top of the window listing the files in the focused terminal's git repo. Type a few letters to fuzzy-filter, then Enter opens the file in the editor (`$VISUAL`, else `$EDITOR`, else `nvim`) in a new tab. Type a path starting with `/` or `~` to open any file or folder on disk instead.

![Find file](preview.png)

## What you see

A 720px wide popup, 40px below the top edge, at most 70% of the window tall, on the theme's `popover` color with 18px padding and 10px gaps, 13px text.

- **Header:** "Find file" at 15px semibold in `foreground` on the left; the repo folder's name (last path segment) at 11px in `dim` on the right.
- **Search box:** 36px tall, 9px rounded corners, 1px `accent` border on `background`, placeholder "Find a file…", 12.8px text. Focused on open.
- **Results:** up to 50 rows, each 30px tall, 7px rounded, 4px side margin, 10px padding. File name in `foreground`, then its directory at 11.5px in `dim`, truncated. Folders show as `name/`. The list is `6 + rows × 30` px tall, capped at 420px, and scrolls with a scrollbar.
- **Empty state:** one line in `dim`: "Listing files…" while loading, "No matching files.", or "No such file or folder." for a path. An error (for example "`<cwd>` is not in a git repo") shows in `blocked`.

## How it behaves

- With no query, the first 50 files in `git ls-files` order show.
- Typing filters after a 60ms debounce. Matching is case-insensitive fzf v1 style: the query must be a subsequence of the path. Each matched char scores 16, +8 after a boundary (start, space, `-`, `_`, `/`, `.`), +6 when consecutive; gaps cost 3 then 1 per char; minus 0.01 per span char. A match inside the file name adds 20. Ties go to the shorter path. Rows scoring below 60% of the best are dropped. A query that extends the previous one only rescores the previous matches.
- Up/Down move the highlight (`hover` color) and wrap. Hover also highlights. Click or Enter opens the row. Enter applies the current text even if the debounce has not fired.
- Opening closes the popup and runs `tab.new` named after the file, with folder at the repo root and argv `sh -c 'exec ${VISUAL:-${EDITOR:-nvim}} "$@"' editor ./<path>`. The variables resolve in the new tab's shell, since a mod can't read the environment; `./` keeps a path starting with `-` from reading as a flag, as not every editor takes `--`.
- Path mode: text starting with `/` or `~` (after trimming spaces and one pair of surrounding quotes) shows one row if it exists. `~` expands to home, trailing slashes drop. A file opens the editor on `<path>` in its parent folder; a folder opens the editor on `.` in that folder.
- Esc or cmd-o again closes the popup.

## Built from

- One mod, `mods/findfile/`: `mod.json` sets `place: "none"`, `title: "Find file"`, and an overlay `{ kind: "popup", at: "top", offset: 40, width: 720, height: 0.7 }`. `main.js` is a single `View` (`gpui-kit` `View`, `div`; `gpui-base` `v_flex`, `h_flex`, `InputState`, `Input`).
- `herdr` functions: `exec`, `focused`, `spaces`, `run`, `theme`, `props`, `closeOverlay`, `home`. Command: `tab.new`.
- Runs programs via `exec`: `git rev-parse --show-toplevel` (cwd = `focused().cwd`, else the active space's `folder`), `git ls-files --cached --others --exclude-standard` at the root, and `test -d` / `test -e` for path mode. Opens the editor in the new tab. No network, no file reads outside git.
- Theme tokens: `popover`, `foreground`, `dim`, `accent`, `background`, `hover`, `blocked`.
- `keys.json`: `global` `cmd-o` → `mod.open:findfile`; `mod:findfile` `cmd-o` → `overlay.close`.

## Watch out

- Call `input.focus()` at init and again after a 50ms timer, or the box may not take focus.
- Debounced callbacks and path lookups check a typed counter so a stale result never overwrites a newer one.
- Close via `closeOverlay(props().overlay)`, not by unmounting.
- Up/Down must `stop_propagation` or the input eats them; other keys must pass through.
- Clamp the highlight index on render; results can shrink under it.
- Assumes `git`, `test` and an editor on PATH. Line-less opens work with any terminal editor. Outside a git repo the list is empty with an error, but path mode still works. Untracked, non-ignored files are included. Large repos list everything in memory; only 50 rows render.
- cmd-o may already be bound in the person's `keys.json`; ask before replacing.

## Done when

- cmd-o in a terminal inside a repo opens the popup with the repo name top right and files listed.
- Typing `mainjs` ranks `main.js` files first; Up/Down wrap the highlight.
- Enter opens a new tab named after the file running the editor on it, from the repo root.
- `~/.zshrc` shows one row and opens it; `/tmp` opens the editor on `.` in `/tmp`; a missing path shows "No such file or folder.".
- In a non-repo folder the error line shows in the `blocked` color.
- Esc and a second cmd-o both close it.
