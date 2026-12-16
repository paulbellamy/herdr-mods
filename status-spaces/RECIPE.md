# Status spaces

The Spaces sidebar with each space's agent status where its colored letter (or a worktree's branch icon) was. You can see which spaces are working, need you or are done at a glance, so the Agents panel can go.

![Status spaces](preview.png)

## What you see

The shipped `spaces` list, with one change: the mark before each name shows that space's status, using the same marks as the Agents panel.

| Status | Mark |
|---|---|
| working | spinning ring, in the theme's `working` color |
| blocked (needs you) | `!` badge in the `blocked` color |
| done (finished while you weren't looking) | filled dot in the `done` color |
| idle | hollow ring |
| no agent (shells only) | dim `>_` |

A space's status is the most urgent of its agents: blocked > done > working > idle. Everything else (worktrees under their checkout, machine groups, branch and ahead/behind, drag to reorder, right-click menu, the collapsed rail) is the shipped mod's.

## Install

Copy `mods/status-spaces` into `~/.config/herdr-app/mods/`. `mod.json` says `place: "none"`, so it doesn't add itself. In your own layout (clone `main` first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`), point the spaces block at it and remove the `agents` block:

```json
{ "id": "sidebar-lists", "type": "column", "children": [
  { "id": "spaces", "type": "block", "content": { "mod": "status-spaces" }, "size": { "weight": 1 }, "min": 90 }
] }
```

No keys, no overlay, nothing to start.

## Built from

- A `mod.clone` of the shipped `spaces` mod (Herdr 0.1.21), with a `statusIcon(t, status)` function in place of the avatar in `row()`. It reads `spaces()[i].status`.
- Art: `mods/workspace-chrome/spinner.svg` and `terminal.svg`.
- No network, no programs run, no state of its own beyond the shipped mod's (`space.colors` in shared state, now unused for drawing).

## Watch out

- **Sub-agents don't count.** Herdr builds a space's status only from agents with a pane. A space whose shell started a helper with `hc run` shows `>_` even while the helper works. The Agents panel listed helpers; this doesn't.
- **Agent navigation order.** `agent.next` / `agent.prev` follow the order the Agents panel publishes. Without the panel, Herdr keeps the last published order until restart, then falls back to model order.
- **A shell where an agent was.** When an agent exits in a terminal Herdr started as `shell -c "agent"; exec shell`, the terminal stays as a shell and the space shows `>_`.
- It's a fork: shipped `spaces` fixes don't reach it. Re-clone and re-apply the `statusIcon` change after a Herdr update that changes `spaces`.
- It needs `workspace-chrome` installed for its SVGs.

## Done when

- `herdr-app check status-spaces/mods/status-spaces` passes.
- With the layout edited, each space and worktree row shows a status mark instead of a colored letter or branch icon, and starting an agent in a shell-only space turns its `>_` into a spinner.
