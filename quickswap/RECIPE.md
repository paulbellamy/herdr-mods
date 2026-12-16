# Quick swap

A `cmd-k` switcher that drops from the top of the window: type a few letters and jump to any tab, or straight to a sub-agent running under one. It is Herdr's `picker` (v0.1.10) with fzf-style fuzzy ranking instead of substring matching, sub-agents listed and searchable as their own rows, a 60ms typing debounce, and a faster focus. Press `cmd-k` again to close it.

![Quick swap](preview.png)

## What you see

A popup 640px wide, up to 0.8 of the window tall, 40px below the top edge, on `t.popover` with 18px padding and 10px gaps, 13px text.

- **Header:** "Go to…" (15px, semibold, `t.foreground`) on the left, a static "Esc" hint (11px, `t.dim`) on the right.
- **Search box:** 36px tall, 9px radius, 1px `t.accent` border on `t.background`, a 15px search icon (`mods/workspace-chrome/search.svg`), input at 12.8px with placeholder "Go to a tab, space or agent…".
- **List**, at most 320px tall with a scrollbar, top to bottom:
  - **Space header** per space: 18px rounded (5px) avatar in the space color with the name's first letter uppercased in white bold 10.5px, then the space name in 11px semibold `t.dim`.
  - **Tab rows** (32px, 7px radius): status glyph, tab name (semibold if it is the current tab), "needs you" in `t.blocked` or "finished" in `t.done`, then the agents' program names joined by " · " plus `+N` for live sub-agents, in 11px `t.dim`.
  - **Sub-agent rows** (32px), under their tab, indented `10 + 18 × depth` px: status glyph, `└ name` in `t.muted`, program name on the right in 11px `t.dim`.
  - **"earlier: N quiet spaces ▾/▴"**, 12px `t.dim` with a top border, when any space has no agent status.
  - **"+ new tab"**, **"+ new space"**, and **"+ new space on <machine>"** for each connected, non-temporary machine, in `t.muted`.

Space colors come from shared `space.colors` (theme names `ansi6, ansi3, ansi4, ansi5, ansi2, ansi1` mapped to `#22a99a, #e3814f, #5b8def, #8b7cf6, #3fae6a, #d9649a`, or a picked `#rrggbb`).

## How it behaves

- **Status glyphs:** drawn, not text glyphs, so they're all the same size: working, blocked and done are still 7px dots in `t.working` / `t.blocked` / `t.done` (no spinner, so the list doesn't move); idle is a 7px ring; no status is a 3px `t.dim` dot. A sub-agent with status `error` shows as blocked.
- **Order with no query:** spaces with a status first, blocked spaces above the rest; quiet spaces fold under "earlier" (click toggles). Opens with the current tab highlighted.
- **Typing:** the list rebuilds 60ms after the last keystroke. Every tab and sub-agent is scored fzf-style against its text (space, tab, agent program names; for a sub-agent also its own name and program). Non-subsequence matches drop out, and so does anything under 60% of the best score. Spaces and tabs sort by best score, busy and quiet mixed, quiet spaces shown; listing stops adding spaces past 60 rows. A tab that matched only through a sub-agent is shown but does not take the highlight.
- **Keys:** `↑`/`↓` move the highlight and wrap; `Enter` goes; `ctrl-d` closes the highlighted tab; `Esc` or `cmd-k` closes the popup. `Enter` before the debounce fires scores what is typed now and goes to the first real match.
- **Going:** a tab runs `overlay.close` then `tab.select`; a sub-agent runs `overlay.close` then `terminal.peek` on its address; new tab runs `tab.new`; new space runs `space.new` (with `machine` when chosen).
- **Hover:** rows tint `t.hover`; "earlier" turns `t.foreground`. Clicking a row goes there.

**Changes from `picker`:** fuzzy scoring replaces `includes()`; sub-agent rows and their search; candidates read once per live-data change and narrowed on longer queries instead of rescanning per keystroke; 60ms debounce; input focuses on first draw and after 50ms (picker waits 600ms); an extra `overlay.close` so a peek under the popup closes too; `space.new` passes no `machine` key for this computer. Working shows a still dot instead of picker's spinner. Dropped from picker: the hand-rolled fixed-row scroller (now a plain `overflow_y_scrollbar`), the clickable Esc button, emoji avatars (first letter only), and keyboard selection of "earlier".

## Built from

- `keys.json`: `"global": {"cmd-k": "mod.open:quickswap"}` and `"mod:quickswap": {"cmd-k": "overlay.close"}`.
- `mods/quickswap/mod.json`: `place: "none"`, title "Quick swap", overlay `{kind: "popup", at: "top", offset: 40, width: 640, height: 0.8}`, `cloned_from: {name: "picker", version: "0.1.10"}`.
- `mods/quickswap/main.js`, one `View`. From `herdr`: `agents`, `spaces`, `terminals`, `run`, `hc`, `theme`, `props`, `closeOverlay`, `shared`, `setShared`. From `gpui-base`: `v_flex`, `h_flex`, `InputState`, `Input`. Sub-agents are live `terminals()` with a `parent`, walked depth first from each tab's agent addresses.
- Commands: `overlay.close`, `tab.select`, `terminal.peek`, `tab.new`, `space.new`, `tab.close`.
- Program run: `hc machine ls --json` once on open, to list connected machines.
- Art: `search.svg` borrowed from the shipped `workspace-chrome` mod; no art of its own.
- Scoring: per matched char +16, +8 at a word start (after space, `-`, `_`, `/`, `.` or at index 0), +6 if consecutive; gap chars −3 for the first, −1 after; minus 0.01 × span. Tightest span found forward to the match end, then backward.

## Watch out

- It needs `workspace-chrome` installed for its search icon.
- `cmd-k` must be bound in both `global` and `mod:quickswap`; without the second, pressing it inside the popup does nothing.
- The extra `overlay.close` assumes the popup sits over a peek or nothing. Opened over some other overlay, going to a tab closes that one.
- `this.cand` is cleared on every render that is not triggered by a filter, so live updates refresh candidates; the narrowing cache is keyed on that object, so keep the identity check or a stale set leaks into a longer query.
- The list's height is an estimate summed from row heights (29/35/36/32 + 6); change a row's height and update the sum.
- `ctrl-d` acts only on tab rows, not sub-agents. "earlier" is mouse-only.
- The `space.colors` assignment code is shared with other mods; changing its order makes spaces disagree on colors.

## Done when

- `herdr-app check` passes for `quickswap`.
- `cmd-k` opens "Go to…" at the top with the current tab highlighted and the input focused; `cmd-k` again closes it.
- Typing `fb` ranks a tab named `foo-bar` above one named `fxxxxb`, and a tab with no `f…b` subsequence disappears.
- A tab with a live sub-agent shows `+1`, and typing the sub-agent's name lists it as an indented `└` row; `Enter` on it peeks that terminal.
- Typing fast then `Enter` immediately goes to the first match for the full query, not the stale list.
- `ctrl-d` on a tab closes it; "new space on <machine>" appears for each connected machine.
