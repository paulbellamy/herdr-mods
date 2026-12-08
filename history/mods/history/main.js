// Back and forward through what you were looking at: spaces, tabs, panes and
// agents. Mouse buttons 4 and 5 (back/forward) walk a browser-like history,
// like the side buttons in a browser. Peeks are not stops: their window takes
// input for itself and they have no pane to stand for them.
//
// The two arrow buttons sit at the left of the tab bar, like a browser's; the
// same block hears the mouse's side buttons window-wide for the whole layout.
// It opens no window. While the app's peek window is open it takes input for
// itself, so close the peek before using the buttons.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  focused, spaces, panes, terminals, run, checking, theme, layout, window,
  shared, setShared, closeOverlay, nextCommand,
} from "herdr";

const KEY = "history";
const LIMIT = 100;
const SETTLE_MS = 400;
// The app opens terminal.peek's live terminal as a layout window with this id.
const PEEK = "layout";

const safe = (name, args) => {
  try {
    run(name, args);
  } catch {}
};

function find(node, test) {
  if (!node) return null;
  if (test(node)) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, test);
    if (hit) return hit;
  }
  return null;
}

const keyOf = (e) =>
  e ? [e.space, e.tab, e.pane ?? "", e.shown ?? "", e.terminal ?? ""].join("\u0001") : "";

function snapshot() {
  const f = focused();
  // A peek and a layout terminal block have no pane. They are not stops: a peek
  // takes input for itself, and neither can be shown again without a window.
  if (!f?.pane) return null;
  return { space: f.space, tab: f.tab, pane: f.pane, shown: f.shown ?? null, terminal: f.terminal ?? null };
}

function history() {
  const s = shared(KEY);
  const entries = (Array.isArray(s?.entries) ? s.entries : []).filter(
    (e) => e && typeof e.space === "string" && typeof e.tab === "string",
  );
  let index = Number(s?.index);
  if (!Number.isInteger(index)) index = entries.length - 1;
  index = Math.min(Math.max(index, -1), entries.length - 1);
  return { entries, index };
}

// Can this stop still be shown? Its space and tab must exist, and so must the
// terminal or pane it was looking at.
function reachable(e, all = spaces()) {
  const sp = all.find((s) => s.id === e.space);
  if (!sp || !sp.tabs.some((t) => t.id === e.tab)) return false;
  if (e.shown)
    return (
      Boolean(e.pane) &&
      terminals().some((t) => t.address === e.shown) &&
      panes().some((p) => p.pane === e.pane)
    );
  if (e.terminal) return panes().some((p) => p.terminal === e.terminal);
  if (e.pane) return panes().some((p) => p.pane === e.pane);
  return true;
}

// Show a stop. A peek window on top would keep the keyboard, so it goes first;
// terminal.peek opened it and closeOverlay(PEEK) is the only way back to the tab.
function apply(e) {
  try {
    closeOverlay(PEEK);
  } catch {}
  const sp = spaces().find((s) => s.id === e.space);
  const tab = sp?.tabs.find((t) => t.id === e.tab);
  if (!sp || !tab) return;
  const switched = !sp.active;
  if (switched) safe("space.select", { id: sp.id });
  if (switched || !tab.active) safe("tab.select", { id: tab.id });
  if (e.shown) {
    // A replacement belongs to a pane; without one there is nowhere safe to show it.
    if (!e.pane) return;
    safe("pane.focus", { pane: e.pane });
    safe("terminal.show", { terminal: e.shown, pane: e.pane });
    return;
  }
  if (e.pane) {
    safe("pane.focus", { pane: e.pane });
    // Return the recorded pane itself to its own terminal; never whichever pane
    // a refused focus left behind. A mod pane has no terminal to show.
    if (panes().some((p) => p.pane === e.pane && p.terminal)) safe("terminal.show", { pane: e.pane });
    return;
  }
  // A layout terminal block: focus the terminal itself, no replacement to clear.
  if (e.terminal && panes().some((p) => p.terminal === e.terminal)) safe("pane.focus", { terminal: e.terminal });
}

export default class BackForward extends View {
  init(_props, cx) {
    this.last = null;
    this.seed = false;
    this.expect = null;
    this.pending = null;
    this.queued = null;
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "back") this.go(-1, cx);
        else if (c === "forward") this.go(1, cx);
        else if (c === "clear") this.clear();
        cx.notify();
      }
    });
  }

  // Record where the person is whenever focus lands somewhere new. Runs from
  // render, which Herdr calls on focus changes; a restore's intermediate steps
  // are ignored until the expected stop arrives.
  watch(cx) {
    const loc = snapshot();
    if (!loc) return;
    const k = keyOf(loc);
    if (this.expect) {
      if (k === this.expect) {
        this.expect = null;
        this.pending = null;
        this.last = k;
      }
      return;
    }
    if (k === this.last) return;
    this.last = k;
    const st = history();
    if (!this.seed) {
      this.seed = true;
      // A reload starts on the stored stop; that is not a new visit.
      if (st.index >= 0 && keyOf(st.entries[st.index]) === k) return;
    }
    // Commit before any navigation reads the trail: a spawned write can land
    // after the person has already pressed Back.
    this.queued = loc;
    cx.spawn(async () => this.flush());
  }

  // Write the stop a render queued, unless a restore owns the trail right now.
  flush() {
    if (this.expect || !this.queued) return;
    const loc = this.queued;
    this.queued = null;
    this.record(loc);
  }

  record(loc) {
    // A stop that lands while a restore is settling is that restore's step.
    if (this.expect) return;
    const st = history();
    if (st.index >= 0 && keyOf(st.entries[st.index]) === keyOf(loc)) return;
    let entries = st.entries.slice(0, st.index + 1);
    entries.push(loc);
    if (entries.length > LIMIT) entries = entries.slice(entries.length - LIMIT);
    setShared(KEY, { entries, index: entries.length - 1 });
  }

  // Take the live stop into history first, so a navigation the mod missed is
  // not lost and going back still returns to it.
  sync() {
    if (this.expect) return;
    this.flush();
    const loc = snapshot();
    if (!loc) return;
    const k = keyOf(loc);
    if (k === this.last) return;
    this.last = k;
    this.record(loc);
  }

  go(delta, cx) {
    if (this.expect) return;
    this.sync();
    const st = history();
    let i = st.index + delta;
    while (i >= 0 && i < st.entries.length && !reachable(st.entries[i])) i += delta;
    if (i < 0 || i >= st.entries.length) return;
    const e = st.entries[i];
    const k = keyOf(e);
    this.expect = k;
    this.pending = { from: st.index, key: k };
    setShared(KEY, { entries: st.entries, index: i });
    apply(e);
    const p = this.pending;
    cx.timer.after(SETTLE_MS, (cx) => {
      // A later restore has its own timer; this one is stale.
      if (this.pending === p) this.settle(cx);
    });
  }

  // Forget the trail and start again where the person is now.
  clear() {
    this.queued = null;
    this.expect = null;
    this.pending = null;
    const loc = snapshot();
    if (loc) {
      this.last = keyOf(loc);
      setShared(KEY, { entries: [loc], index: 0 });
    } else {
      setShared(KEY, { entries: [], index: -1 });
    }
  }

  // The stop never arrived (its pane or tab was refused): put the index back,
  // so the trail does not claim a place the window never went.
  settle(cx) {
    if (!this.pending) return;
    const p = this.pending;
    this.pending = null;
    this.expect = null;
    if (keyOf(snapshot()) !== p.key) {
      const st = history();
      setShared(KEY, { entries: st.entries, index: p.from });
    }
    this.last = keyOf(snapshot());
    cx.notify();
  }

  can(delta, st = history()) {
    let i = st.index + delta;
    while (i >= 0 && i < st.entries.length && !reachable(st.entries[i])) i += delta;
    return i >= 0 && i < st.entries.length;
  }

  btn(t, id, glyph, on, click) {
    return h_flex()
      .id(`history-${id}`)
      .size(26)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_color(on ? t.muted : t.dim)
      .when(on, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(click))
      .child(glyph);
  }

  render(cx) {
    this.watch(cx);
    const t = theme();
    const st = history();
    const root = layout(), w = window();
    const sidebar = find(root, (n) => n.id === "sidebar");
    // With the sidebar hidden the work column starts at x=0, under the macOS
    // window controls. Keep the block's background but hide the buttons there.
    const covered =
      w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights && (!sidebar || sidebar.hidden);
    if (covered)
      return div()
        .size_full()
        .bg(t.chrome)
        .on_window_mouse_up("back", (_e, cx) => this.go(-1, cx))
        .on_window_mouse_up("forward", (_e, cx) => this.go(1, cx));
    return h_flex()
      .size_full()
      .items_center()
      .justify_center()
      .gap(2)
      .px(4)
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .on_window_mouse_up("back", (_e, cx) => this.go(-1, cx))
      .on_window_mouse_up("forward", (_e, cx) => this.go(1, cx))
      .child(this.btn(t, "back", svg("mods/workspace-chrome/chevron-left.svg").size(13).flex_none(), this.can(-1, st), (_e, cx) => this.go(-1, cx)))
      .child(this.btn(t, "forward", svg("mods/workspace-chrome/chevron-right.svg").size(13).flex_none(), this.can(1, st), (_e, cx) => this.go(1, cx)));
  }
}
