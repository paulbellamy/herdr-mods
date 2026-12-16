# Sub-agents

A side panel listing the sub-agents (terminals an agent started with `hc run`) of the current tab, the current space, or every space. Click one to peek at it. The same mod opens as a popup from the [status-spaces](../status-spaces/RECIPE.md) robot badge, listing one space's sub-agents.

![Sub-agents](preview.png)

## What you see

As a panel, on `t.background`, 13px text:

- **Header** (48px, bottom border): "Sub-agents" in 14px semibold, a bordered count of the rows shown, and a Tab / Space / All toggle on the right (11.5px; the chosen one on `t.raised` in `t.foreground`, the others `t.dim`). The choice is kept in shared `children.scope` (default `tab`).
- **Rows** (30px, 7px radius, `t.hover` on hover): status mark, name (or program name, or address), program name in 11px `t.dim` on the right. Nested sub-agents indent 16px per level.
- **Headers** (24px, 6px above, 11px semibold `t.dim`, same hover as rows): in Space, one per tab with sub-agents; in All, one per space and one per tab under it. A named tab shows its name; an unnamed one shows its first agent's program name, not its position. Each header level indents what's under it by 16px, so the list reads as a tree.
- **Empty:** one dim line, "No sub-agents in this tab." (or space, or window).

As a popup (`props.space` set): just the list for that space on `t.popover` with 6px padding, no header bar; a space with sub-agents in only one tab gets no tab header.

Status marks are drawn, not text glyphs, so they're all the same size: working, blocked and done are still 7px dots in `t.working` / `t.blocked` / `t.done` (no spinner); idle is a 7px ring; none is a 3px `t.dim` dot. `error` shows as blocked.

## How it behaves

- **Order:** within each group, blocked first, then working, done, idle. Ties keep the order rows were first seen, so a new sub-agent lands at the bottom instead of reshuffling the list.
- **Click a row:** `terminal.peek` on its address (closing the popup first).
- **Click a header:** `tab.select` for a tab (switching space if needed), `space.select` for a space.
- **Live:** redraws whenever `terminals()` or `agents()` change. A sub-agent leaves the list as soon as it stops being live.

## Install

Copy `mods/children` into `~/.config/herdr-app/mods/`. `mod.json` says `place: "none"`. Add it to your layout's right panel stack beside the others:

```json
{ "id": "children", "type": "block", "content": { "mod": "children" } }
```

and give your tab bar a button that runs `layout.select {stack: "panel-body", child: "children"}` then `layout.show {id: "panel"}`.

## Built from

- `mods/children/main.js`, one `View`. From `herdr`: `agents`, `spaces`, `terminals`, `run`, `theme`, `shared`, `setShared`, `props`, `closeOverlay`.
- Sub-agents are live `terminals()` with a `parent`, walked depth first from each tab's agent addresses (the same walk as quickswap).
- The Tab / Space / All toggle copies the one in the revUI panel.
- No art, no programs run, no network.

## Watch out

- **Mods can auto-dock.** When this mod first appears, Herdr may add it to the window root as its own column (a block with a generated id). Remove that block if it shows up next to your panel.
- **Popup height lives elsewhere.** status-spaces sizes the popup from these row heights (`kidsPopupHeight`); change a row or header height here and change it there.
- Sub-agents under a plain shell (not an agent) aren't listed; the walk starts from `agents()`.

## Done when

- `herdr-app check children/mods/children` passes.
- With an agent that has run `hc run`, the panel lists the helper under Tab, groups it under its tab name in Space, and under its space and tab in All; clicking it peeks.
- Clicking the robot badge in status-spaces opens a popup listing that space's sub-agents without scrolling.
