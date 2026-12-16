# Status spaces

The Spaces sidebar with each space's agent status where its colored letter (or a worktree's branch icon) was. You can see which spaces are working, need you or are done at a glance, so the Agents panel can go. A robot badge at the end of each row counts the space's live sub-agents; click it to list them.

![Status spaces](preview.png)

## What you see

The shipped `spaces` list, with two changes: the mark before each name shows that space's status, and a sub-agent badge replaces the ahead/behind counts.

| Status | Mark |
|---|---|
| working | filled dot in the `working` color (still, not a spinner, so the list doesn't move) |
| blocked (needs you) | `!` badge in the `blocked` color |
| done (finished while you weren't looking) | filled dot in the `done` color |
| idle | hollow ring |
| no agent (shells only) | dim `>_` |

A space's status is the most urgent of its agents: blocked > done > working > idle. Everything else (worktrees under their checkout, machine groups, branch, drag to reorder, right-click menu, the collapsed rail) is the shipped mod's.

### Sub-agent badge

At the right of each row, a 28px slot holds a robot icon (`icons/agent.svg`, 12px) and the number of live sub-agents under that space's agents, counting nested ones. The slot is there even when empty, so names don't shift as sub-agents come and go. Icon and number take the color of the most urgent sub-agent, in the same order as space status (blocked > done > working > idle; `error` counts as blocked; idle is `t.muted`).

Clicking the badge opens the `children` mod as a popup at the pointer, listing that space's sub-agents; it is sized to fit them, so it doesn't scroll. Pressing the badge doesn't select or drag the row.

## Install

Copy `mods/status-spaces` into `~/.config/herdr-app/mods/`, and install [children](../children/RECIPE.md) for the badge's popup. `mod.json` says `place: "none"`, so it doesn't add itself. In your own layout (clone `main` first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`), point the spaces block at it and remove the `agents` block:

```json
{ "id": "sidebar-lists", "type": "column", "children": [
  { "id": "spaces", "type": "block", "content": { "mod": "status-spaces" }, "size": { "weight": 1 }, "min": 90 }
] }
```

No keys, no overlay, nothing to start.

## Built from

- A `mod.clone` of the shipped `spaces` mod (Herdr 0.1.21), with a `statusIcon(t, status)` function in place of the avatar in `row()`. It reads `spaces()[i].status`.
- `kidsBadge(w, t)` in `row()`, fed by `countKids()` once per render: live `terminals()` with a `parent`, walked down from each of `agents()`. The ahead/behind `git rev-list` call is gone.
- `kidsPopupHeight(n, tabs)` mirrors the `children` popup's row sizes (6px padding, 30px rows, a 30px header per tab when more than one); change one, change both.
- Art: `mods/workspace-chrome/terminal.svg`, and Herdr's `icons/agent.svg`.
- No network, no programs run, no state of its own beyond the shipped mod's (`space.colors` in shared state, now unused for drawing).

## Watch out

- **Sub-agents don't count toward the status mark.** Herdr builds a space's status only from agents with a pane. A space whose shell started a helper with `hc run` shows `>_` even while the helper works; the badge shows the helper, but only for helpers under an agent, not under a plain shell.
- **Agent navigation order.** `agent.next` / `agent.prev` follow the order the Agents panel publishes. Without the panel, Herdr keeps the last published order until restart, then falls back to model order.
- **A shell where an agent was.** When an agent exits in a terminal Herdr started as `shell -c "agent"; exec shell`, the terminal stays as a shell and the space shows `>_`.
- It's a fork: shipped `spaces` fixes don't reach it. Re-clone and re-apply the `statusIcon` change after a Herdr update that changes `spaces`.
- It needs `workspace-chrome` installed for its SVGs.

## Done when

- `herdr-app check status-spaces/mods/status-spaces` passes.
- With the layout edited, each space and worktree row shows a status mark instead of a colored letter or branch icon, and starting an agent in a shell-only space turns its `>_` into a yellow dot.
- A space with a live sub-agent shows the robot badge with its count in the sub-agent's status color; clicking it opens a popup that lists the sub-agent without scrolling.
