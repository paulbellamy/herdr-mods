# Todos

A per-space todo list that you and the agents in a Herdr space share. You add, edit, cross off, delete and drag items in a side panel; agents do the same from their terminal with the `todo` CLI, and every change shows up live on both sides. An item you add is delivered to the space's first agent as soon as it is idle. Crossing one off sets off a short confetti burst.

![Todos](preview.png)

## What you see

The panel fills its block, on the theme `background`, base text 13px. Top to bottom:

- **Header**, 48px tall, 14px side padding, 1px `border` line below: "Todos" (14px semibold, `foreground`), a pill with the open count ("3 open": 11px `muted`, 1px `border`, radius 5), and the active space's name pushed right (11px `dim`).
- **Add form**, 10px padding, 6px gap, 1px `border` line below: a 32px title input ("Add a todo…") and an auto-growing description textarea (1 to 6 lines, 12.5px, "Description (optional) · Shift-Enter for a new line"). Both on `surface`, 1px `input` border, radius 8.
- **List**, scrolls, 6px padding. Each row: radius 8, 10px by 6px padding.
  - a `⋮⋮` grip (12px `dim`, `accent` while dragged),
  - a 15px checkbox, radius 4, `input` border; done = filled `accent` with a `✓` in `background`,
  - the title (`foreground`; done = `dim` and struck through), an optional one-line truncated description (12px `muted`), and a meta line (11px `dim`): `#12 · claude-code t7 · done by you`.
  - URLs in titles and descriptions render as links.
  - Open items first in file order, crossed-off items sink below them.
- **Empty state**: "Nothing yet. Add one above, or agents can run `todo add`." (`dim`, 16px padding).

## How it behaves

- **Follows the active space.** Switching spaces swaps to that space's list. Agent status (working, blocked, done, idle) is not shown in the panel; it only matters for delivery (below).
- **Add:** Enter in either field adds the item (`by: "you"`), clears both fields and refocuses the title. Shift-Enter adds a line to the description. Tab / Shift-Tab move between title and description.
- **Delivery:** after you add an item the panel runs `todo notify ID --space SPACE`. That waits until the space's first agent is not working, then sends it `<todo-added space=… id=… from=…>title\n\ndescription</todo-added>`. It skips blocked agents (retries every 30s), stops if the item is done or gone, and gives up after a day.
- **Cross off:** click the checkbox. Records `doneBy` / `doneAt`; clicking again reopens it. A new completion, yours or an agent's, plays a 1.8s celebration in place: an `accent` flash (0.6 to 0 opacity over 1.2s), 10 colored sparks (`ansi1` to `ansi6`) fanning out of the checkbox, and the meta line becomes `🎉 Done by claude-code t7!` cycling 🎉✨🎊⭐. Then the row slides below the open items.
- **Edit:** click the title or the hover pencil. The row turns into a title input and a description textarea (both `accent` bordered) with Save / Cancel. Enter saves, Shift-Enter adds a line, Esc cancels. An empty title is not saved.
- **Hover:** row background `hover`; pencil and `×` icons float top-right (14px, `dim`; pencil turns `foreground`, `×` turns `blocked`).
- **Delete:** `×` slides the row 120px right and fades it (280ms), then removes it.
- **Reorder:** drag the grip onto another row. A 2px `accent` line marks where it lands (above the target moving up, below moving down). Releasing outside any row cancels.
- **Live updates:** changes from the CLI animate too: new items slide in from 24px left, edited items pulse `accent` at 0.3 fading over 900ms, deleted items slide out, moved rows glide to their new spot (320ms).

## Built from

- **Files:** `mods/todos/main.js`, `mods/todos/mod.json` (`{"place": "none", "title": "Todos"}`), plus `bin/todo` (Python 3 CLI) and `install.sh` outside `mods/`.
- **Placement:** no `props`. Put it in any block with `"content": {"mod": "todos"}`. It suits a side panel column about 368px wide (min 280, max 900), hidden by default.
- **Imports:** `View`, `div`, `svg` from `gpui-kit`; `v_flex`, `h_flex`, `InputState`, `Input`, `TextareaState`, `Textarea`, `TextView` from `gpui-base`; `spaces`, `theme`, `home`, `readTextFile`, `writeTextFile`, `watchFolder`, `exec` from `herdr`.
- **Data:** one JSON file per space at `~/.config/herdr-app/data/todos/<space-id>.json`: `{"next": N, "items": [{id, title, description, done, by, created, doneBy, doneAt, from?, delivered?}]}`. File order is priority. The mod loops on `watchFolder(DIR)` and reloads on every change.
- **Writes:** `writeTextFile(path, text, expected)` with the text it last read, so a concurrent CLI write fails the call; it reloads and reapplies the change, up to 3 tries. The CLI writes a temp file then renames.
- **Programs it runs:** `exec("todo", ["notify", id, "--space", space])` after an add; on a link click, `open <url>` on macOS, else `xdg-open <url>`. The CLI calls `herdr-app ls` to find the space and its first agent, and `hc get`, `hc wait`, `hc send` to deliver.
- **CLI:** `todo ls [--all]`, `add TITLE [DESC] [--to T] [--no-notify]`, `notify ID [--to T]`, `show ID`, `done ID`, `undo ID`, `edit ID [--title T] [--desc D]`, `rm ID`, `mv ID TO_ID`, `--skill` (usage brief for agents); `--space ID|NAME` on any of them (an unknown space is an error). Space comes from `HC_TERMINAL_ID`. `by` is `"<app> <terminal>"` for an agent, `$USER` otherwise. `todo add` delivers only with `--to` or into another space.
- **Icons:** the shipped `mods/workspace-chrome/square-pen.svg` and `mods/workspace-chrome/x.svg`.

## Watch out

- **The `todo` CLI is part of the mod and must be on `PATH`** for the panel's delivery and for agents. `install.sh` copies `mods/todos` into `${HERDR_APP_HOME:-~/.config/herdr-app}/mods/` (refuses if it exists) and symlinks `bin/todo` into `${BIN_DIR:-~/.local/bin}`, warning if that is not on `PATH`. Or copy `bin/todo` there by hand. Without it, adding still works; the `notify` failure is swallowed and nothing is delivered.
- It runs programs (`exec` of `todo` and `open`) and reads and writes files outside its own folder (`~/.config/herdr-app/data/todos/`). The CLI runs `herdr-app` and `hc` and starts a detached background deliverer.
- Links need `xdg-open` on Linux.
- Only shipped SVGs: Herdr doesn't load SVGs added after it starts.
- `InputState` / `TextareaState` must be created in handlers, never in `render`; release edit states on cancel.
- The textarea always inserts the newline on Enter; the mod watches Shift through `on_modifiers_changed` and strips the newline back out on a plain Enter.
- Row heights aren't exposed, so the reorder glide estimates them (`2 + 12 + 18 + 21 if description + 19` px).
- A space's existing done items don't celebrate when you switch to it; only new completions do.
- No limits on item count; titles wrap, descriptions show one truncated line in the list.

## Done when

- `herdr-app check` passes for `todos`, and `todo --help` runs from a Herdr terminal.
- Adding "Fix login" in the panel writes it to `~/.config/herdr-app/data/todos/<space-id>.json` with `by: "you"`, and the space's idle agent receives a `<todo-added …>` message.
- `todo add "Bump deps"` in an agent terminal makes the row slide into the panel without a reload; `todo ls` lists both items.
- Checking a box plays the confetti, then the item sinks below open ones; `todo ls` hides it and `todo ls --all` shows it as `[x]` with `done by`.
- `todo done ID` from an agent celebrates in the panel with "Done by <agent>!".
- Dragging an item above another changes the file order and `todo ls` order; `todo mv` glides the rows in the panel.
- Editing a title and pressing Enter saves it; Esc discards. `todo edit ID --title X` pulses the row.
- Clicking a URL in a title opens the browser without starting an edit.
- Switching spaces shows the other space's list and name.
