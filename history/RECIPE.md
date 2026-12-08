# Back / forward

Mouse buttons 4 and 5 work like a browser's back and forward buttons, but over what you were just looking at in Herdr: spaces, tabs, panes and agents. Two arrow buttons at the left of the tab bar do the same. It keeps a trail of every stop.

![Back / forward](preview.png)

## What you see

Two arrow buttons at the left of the tab bar, before the first tab: a 13px chevron left (back) and right (forward), each in a 26px button on a 68px block with the tab bar's chrome background. They dim when there is nothing that way. Hovering tints the button.

`mod.json` says `place: "none"` on purpose: the app's autodock wraps the whole personal layout in a new column, which moves root-only fields (`titlebar`, `traffic_lights`, `theme`) off the root. Add the block by hand instead, beside the tab mod in a row:

```json
{ "id": "tabbar", "type": "row", "size": { "px": 42 }, "children": [
  { "id": "history", "type": "block", "content": { "mod": "history" }, "size": { "px": 68 } },
  { "id": "tabs", "type": "block", "content": { "mod": "paul-tabs" }, "size": { "weight": 1 } }
] }
```

Replace the old `tabs` block in the `work` column with that row. The buttons live in the row; the block also hears side-button releases anywhere in the window.

There is no window, no overlay, no keys file, and nothing to start. The command palette gains **Back**, **Forward** and **Clear history**, which walk and reset the trail.

## How it behaves

- **What counts as a stop:** the focused space, tab, pane and terminal, plus any `terminal.show` replacement, read from `focused()`. A change in any of those records one stop. Switching space and then tab records two stops, because the app focused twice.
- **Peeks are not stops.** A peeked terminal has no pane, and its window takes input for itself. `focused()` gives `pane: null`, so the render records nothing; closing the peek returns to the same pane stop, which is deduplicated. A layout terminal block is skipped the same way. Agents in their own pane are ordinary stops.
- **Mouse:** releasing `back` (button 4) moves one stop back; `forward` (button 5) moves one forward. The handler is a passive window observer, so a program that tracks the mouse still receives the buttons too.
- **Browser rules:** going back and then navigating somewhere new drops the stops that were ahead. Each stop is recorded once; repeats do not stack. The trail keeps the last 100 stops.
- **Restoring a stop:** it closes a peek window if one is somehow open (`closeOverlay("layout")`), selects the space and tab if they are not shown, then focuses the recorded pane. A `terminal.show` stop re-shows its replacement in that pane; a normal pane stop returns that pane to its own terminal; a layout terminal block focuses the terminal.
- **Gone stops:** if a space, tab, terminal or pane no longer exists, that stop is skipped in the direction pressed. A skip does not rewrite the trail.
- **Settling:** the trail's index moves at once; if the window does not land on the expected stop within 400ms (a pane command was refused), the index rolls back so the trail does not claim a place the window never went.
- **State:** kept in `shared("history")` as `{entries, index}`, so it survives an app restart and a mod reload.

## Built from

- `mod.json`: `place: "none"` (no autodock; it would wrap the personal layout), title, and palette entries **Back** / **Forward** / **Clear history**. No overlay, no keys.
- Installation: the 68px block above, beside the tab block in a 42px row. The app leaves the rest of the layout, including its root, alone.
- `mods/history/main.js`, one `View`. From `herdr`: `focused`, `spaces`, `panes`, `terminals`, `run`, `checking`, `theme`, `shared`, `setShared`, `closeOverlay`, `nextCommand`. From `gpui-kit`: `div`, `View`; from `gpui-base`: `h_flex`.
- Commands: `space.select`, `tab.select`, `pane.focus`, `terminal.show`.
- `on_window_mouse_up("back" | "forward", ...)` from `gpui-kit` is the listener; it observes releases without taking them from the terminal.
- Art: `mods/workspace-chrome/chevron-left.svg` and `chevron-right.svg`, tinted by the button's text color at 13px.
- Shared key `"history"`: `{entries: [{space, tab, pane, shown, terminal}], index}`. `pane`, `shown` and `terminal` may be null.
- Palette entries use the mod's own `history.back` / `history.forward` / `history.clear` commands, which `nextCommand()` reads. The arrow buttons call the same methods directly.
- No network and no programs run. It keeps no files of its own: the trail lives in Herdr's shared state (`shared.json`) as real space, tab, pane and terminal ids, readable by every mod, so clear it there if that matters.
- The preview is a diagram of the trail and the tab-bar buttons, not a screenshot.

## Watch out

- **Add the block once per layout.** Two blocks means two copies, and both hear the same release. **The block is per layout.** A layout without the block does not mount the mod, so the side buttons do nothing there; add the block to those layouts if the buttons should follow. Do not use `place: "top"` to install it: autodock wraps the personal layout in a new column, and the root-only fields move off the root.
- **A peek window takes input for itself.** While `terminal.peek` is open, its window holds the mouse and the keyboard: side-button releases, the arrow buttons and the palette's Back/Forward do not reach the mod (verified). Close the peek (its ✕ or a left click outside), then use the buttons. The peek was never a stop, so nothing is lost.
- `closeOverlay("layout")` is how the palette's Back/Forward leave a peek if one is open. It assumes the app's layout-overlay id; another layout overlay opened by something else would be closed too. It is a no-op when no such window is open.
- With the sidebar hidden on macOS the work column starts under the window controls, so the strip keeps its chrome background but hides both buttons; mouse 4/5 and the palette still work. Show the sidebar for the arrows.
- It needs `workspace-chrome` installed for its two chevron SVGs (`herdr-app check` reports the missing file).
- The passive hook does not stop the event, so a mouse-tracking program in the focused terminal also sees buttons 4 and 5. A program that uses them (some scroll them) will react as well as the history.
- The block is 68×42 to match the tab bar. If the layout gives it a smaller height, the buttons clip; widen the block or reduce the row height instead. Its chrome background and bottom border match the tab bar; a theme that styles the tab bar differently needs those colors changed in `main.js`.
- Focus changes made by a restore are filtered by the 400ms settle window. A slow or refused `pane.focus` past 400ms can record the intermediate stop as a new one.
- The trail follows focus, not history inside terminals: scrolling or running commands in a terminal does not add stops.
- A terminal with no pane (a peek, or a kept block) is never recorded, so replay never opens a window.

## Done when

- `herdr-app check history/mods/history` passes.
- After the block is added and the layout reloads, the `←` and `→` buttons sit at the left of the tab bar. Going from one space, tab or agent to another and pressing mouse button 4 (or `←`) returns to the previous stop; button 5 (or `→`) goes forward again. Left clicks in the window still work.
- Going back twice and then navigating somewhere new drops the forward stops; more presses do not walk past either end.
- Opening a peek adds no stop: Back still goes to the pane you were in before the peek, and closing the peek leaves the trail at that same stop.
- A terminal shown with `terminal.show` is restored by a back or forward press, replacement included, and a normal pane stop clears a replacement left on that pane.
- Quitting and reopening Herdr (terminals keep running) leaves the trail and the block in place. The root keeps its `titlebar`, `traffic_lights` and `theme` fields.
