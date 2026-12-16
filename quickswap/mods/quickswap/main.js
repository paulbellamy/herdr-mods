// Go to a tab. Drops from the Terminals layout's space chip (popup, at: "top"). Spaces with
// something that needs you come first, quiet spaces (no agent running)
// fold into "earlier". Type to filter, ↑/↓ and Enter to go, ctrl+d to close
// a tab, Esc to leave. Last rows: new work (a tab here, a space on this
// computer or on each connected machine).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, terminals, run, hc, theme, props, closeOverlay, openOverlay, shared, setShared } from "herdr";

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Space colors, kept by space id in shared "space.colors": a theme
// color name ("ansi6") or a picked #rrggbb. A space seen without one gets
// the theme color fewest spaces use, once; every mod does the same in the
// same order, so they agree, and adding or renaming spaces moves nothing.
const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
function spaceColors() {
  const ids = new Set(spaces().map((p) => p.id));
  const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
  let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
  for (const p of spaces()) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PROJECT_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  if (changed) setShared("space.colors", kept);
  return kept;
}
function spaceColor(t, p, colors) {
  if (p.name === "~") return t.dim;
  const c = colors[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c : (MARK[c] ?? t[c]);
}

// fzf-style (v1) score, or null when q isn't a subsequence of s. Takes the tightest
// span (forward to the match end, back to the latest start), then rewards matched,
// consecutive and word-start characters and charges for gaps.
const DEBOUNCE_MS = 60;

const BOUNDARY = new Set([" ", "-", "_", "/", "."]);
function score(q, s) {
  if (!q) return 0;
  let i = 0, end = -1;
  for (let k = 0; k < s.length; k++) if (s[k] === q[i] && ++i === q.length) { end = k; break; }
  if (end < 0) return null;
  let start = end;
  for (let k = end, j = q.length - 1; j >= 0; k--) if (s[k] === q[j]) { start = k; j--; }
  let total = 0, j = 0, prev = -2, inGap = false;
  for (let k = start; k <= end; k++) {
    if (j < q.length && s[k] === q[j]) {
      total += 16;
      if (k === 0 || BOUNDARY.has(s[k - 1])) total += 8;
      if (prev === k - 1) total += 6;
      prev = k; j++; inGap = false;
    } else {
      total -= inGap ? 1 : 3;
      inGap = true;
    }
  }
  return total - (end - start) * 0.01;
}

// " 3m ago" since the tab's agents last changed state (AgentInfo.since), or "".
const ago = (mine) => {
  const at = Math.max(0, ...mine.map((a) => a.since ?? 0));
  if (!at) return "";
  const m = Math.floor((Date.now() - at) / 60000);
  return m < 1 ? " just now" : m < 60 ? ` ${m}m ago` : ` ${Math.floor(m / 60)}h ago`;
};

export default class Picker extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Go to a tab, space or agent…" });
    // The input draws itself; rebuild the list only once typing pauses.
    this.typed = 0;
    const apply = (cx) => {
      this.filter = this.input.value();
      this.at = 0;
      this.autoPick = true;
      this.fromFilter = true;
      cx.notify();
    };
    this.input.on("change", (_e, cx) => {
      if (!DEBOUNCE_MS) return apply(cx);
      const n = ++this.typed;
      cx.timer.after(DEBOUNCE_MS, (cx) => n === this.typed && apply(cx));
    });
    this.input.on("submit", () => {
      // Enter can beat the debounce: pick from the list for what's typed now.
      if (this.filter !== this.input.value()) {
        this.filter = this.input.value();
        const picks = this.rows().filter((r) => r.kind === "ctx" || r.kind === "sub" || r.kind === "new" || r.kind === "space");
        return this.go(picks[Math.max(0, picks.findIndex((r) => r.kind !== "ctx" || r.self))]);
      }
      this.go(this.pickable?.[this.at]);
    });
    this.input.focus();
    cx.timer.after(50, () => this.input.focus());
    this.at = null;
    this.showEarlier = false;
    this.machines = [];
    this.handle = cx.focus_handle();
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => m.state === "connected" && !m.temporary).map((m) => m.name);
      } catch {}
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  // Everything rows() needs from Herdr, read and lowercased once. Rebuilt when live data
  // changes, not per keystroke (selecta: prepare choices once).
  candidates() {
    const AG = agents();
    const TE = terminals();
    const SP = spaces();
    const byTab = new Map();
    for (const a of AG) {
      if (!byTab.has(a.tab)) byTab.set(a.tab, []);
      byTab.get(a.tab).push(a);
    }
    const kids = new Map();
    for (const x of TE) {
      if (x.state !== "live" || !x.parent) continue;
      if (!kids.has(x.parent)) kids.set(x.parent, []);
      kids.get(x.parent).push(x);
    }
    // Live sub-agents, depth first, with their depth.
    const subsOf = (addrs, depth = 1) => addrs.flatMap((a) => (kids.get(a) ?? []).flatMap((k) => [{ t: k, depth }, ...subsOf([k.address], depth + 1)]));
    return SP.map((w) => ({
      w,
      ctxs: w.tabs.map((ctx) => {
        const mine = byTab.get(ctx.id) ?? [];
        const tree = subsOf(mine.map((a) => a.address)).map((s) => ({
          ...s,
          text: [w.name, ctx.name, s.t.name, s.t.program?.name ?? ""].join(" ").toLowerCase(),
        }));
        const text = [w.name, ctx.name, ...mine.map((a) => a.program?.name ?? "")].join(" ").toLowerCase();
        return { ctx, mine, tree, text };
      }),
    }));
  }

  rows() {
    const f = this.filter.toLowerCase();
    if (!this.cand) this.cand = this.candidates();
    // Selecta: a longer query can only match what the shorter one did, so rescore only those.
    const narrow = this.lastF && f.startsWith(this.lastF) && this.aliveFor === this.cand ? this.alive : null;
    const alive = new Set();
    const groups = this.cand.map(({ w, ctxs: all }) => {
      const ctxs = all
        .filter((c) => !narrow || narrow.has(c.ctx.id))
        .map(({ ctx, mine, tree, text }) => {
          const subs = tree.map((s) => ({ t: s.t, depth: s.depth, score: score(f, s.text) })).filter((s) => s.score !== null);
          const own = score(f, text);
          const best = Math.max(own ?? -Infinity, ...subs.map((s) => s.score));
          return { w, ctx, mine, subs, own, self: own !== null, best, team: tree.length };
        })
        .filter((c) => c.self || c.subs.length);
      for (const c of ctxs) alive.add(c.ctx.id);
      if (f) ctxs.sort((a, b) => b.best - a.best);
      return { w, ctxs, best: Math.max(-Infinity, ...ctxs.map((c) => c.best)) };
    });
    this.lastF = f;
    this.alive = alive;
    this.aliveFor = this.cand;
    if (f) {
      // Drop matches scoring under 60% of the best one (scattered letters).
      const cut = Math.max(...groups.map((g) => g.best)) * 0.6;
      for (const g of groups) {
        g.ctxs = g.ctxs
          .map((c) => ({ ...c, subs: c.subs.filter((s) => s.score >= cut), self: c.own !== null && c.own >= cut }))
          .filter((c) => c.self || c.subs.length);
        g.best = Math.max(-Infinity, ...g.ctxs.map((c) => c.best));
      }
    }
    const busy = groups.filter((p) => p.w.status && p.ctxs.length);
    const quiet = groups.filter((p) => !p.w.status && p.ctxs.length);
    busy.sort((a, b) => (b.w.status === "blocked") - (a.w.status === "blocked"));
    if (f) {
      // Filtering: best match first, regardless of busy/quiet.
      const ranked = [...busy, ...quiet].sort((a, b) => b.best - a.best);
      busy.length = 0;
      busy.push(...ranked);
      quiet.length = 0;
    }
    const out = [];
    const add = (p) => {
      if (f && out.length >= 60) return;
      out.push({ kind: "head", w: p.w });
      for (const c of p.ctxs) {
        out.push({ kind: "ctx", ...c });
        for (const s of c.subs) out.push({ kind: "sub", ...s });
      }
    };
    busy.forEach(add);
    if (quiet.length) {
      out.push({ kind: "earlier", count: quiet.length });
      if (this.showEarlier || f) quiet.forEach(add);
    }
    out.push({ kind: "new" });
    out.push({ kind: "space", machine: null });
    for (const m of this.machines) out.push({ kind: "space", machine: m });
    return out;
  }

  go(r) {
    if (!r) return;
    this.close();
    // cmd-k only sits over a peek or nothing: with this popup gone, the top overlay is that peek.
    if (r.kind === "ctx" || r.kind === "sub") run("overlay.close");
    if (r.kind === "ctx") run("tab.select", { id: r.ctx.id });
    else if (r.kind === "sub") run("terminal.peek", { terminal: r.t.address });
    else if (r.kind === "new") run("tab.new");
    else if (r.kind === "space") run("space.new", r.machine ? { machine: r.machine } : {});
  }

  glyph(t, st) {
    // Drawn, not text glyphs, so every mark is the same size. Still, not a spinner: constant motion distracts.
    const s = st === "error" ? "blocked" : st;
    const mark = s === "idle" ? div().size(7).rounded(4).border(1.5).border_color(t.idle ?? t.dim)
      : s ? div().size(7).rounded(4).bg(t[s] ?? t.dim)
      : div().size(3).rounded(2).bg(t.dim);
    return h_flex().w(12).flex_none().justify_center().child(mark);
  }

  render() {
    const t = theme();
    // Focus once drawn; init's focus can land before the input exists.
    if (!this.focusedOnce) {
      this.focusedOnce = true;
      this.input.focus();
    }
    const colors = spaceColors();
    if (!this.fromFilter) this.cand = null;
    this.fromFilter = false;
    const rows = this.rows();
    const pickable = rows.filter((r) => r.kind === "ctx" || r.kind === "sub" || r.kind === "new" || r.kind === "space");
    this.pickable = pickable;
    // Opens on where you are.
    if (this.at === null) this.at = Math.max(0, pickable.findIndex((r) => r.kind === "ctx" && r.w.active && r.ctx.active));
    // A tab listed only for its sub-agent's match shouldn't take the highlight.
    if (this.autoPick) {
      this.autoPick = false;
      this.at = Math.max(0, pickable.findIndex((r) => r.kind !== "ctx" || r.self));
    }
    this.at = Math.min(this.at, pickable.length - 1);
    const sel = pickable[this.at];

    const row = (r) => {
      if (r.kind === "head") {
        return h_flex()
          .px(10)
          .pt(10)
          .pb(3)
          .gap(8)
          .items_center()
          .text_size(11)
          .font_semibold()
          .text_color(t.dim)
          .child(h_flex().size(18).rounded(5).bg(spaceColor(t, r.w, colors)).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child([...r.w.name][0]?.toUpperCase() ?? "?"))
          .child(r.w.name);
      }
      if (r.kind === "earlier") {
        return h_flex()
          .id("pk-earlier")
          .mt(6)
          .px(10)
          .py(6)
          .border_t(1)
          .border_color(t.border)
          .text_size(12)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => {
            this.showEarlier = !this.showEarlier;
            cx.notify();
          })
          .child(`earlier: ${r.count} quiet space${r.count > 1 ? "s" : ""} ${this.showEarlier ? "▴" : "▾"}`);
      }
      const on = r === sel;
      if (r.kind === "new" || r.kind === "space") {
        const label = r.kind === "new" ? "new tab" : r.machine ? `new space on ${r.machine}` : "new space";
        return h_flex()
          .id(r.kind === "new" ? "pk-new" : `pk-space-${r.machine ?? "here"}`)
          .mx(4)
          .when(r.kind === "new", (el) => el.mt(4))
          .px(10)
          .h(32)
          .items_center()
          .rounded(7)
          .gap(8)
          .text_color(t.muted)
          .cursor_pointer()
          .when(on, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover))
          .on_click(() => this.go(r))
          .child(div().w(12).child("+"))
          .child(label);
      }
      if (r.kind === "sub") {
        return h_flex()
          .id(`pk-sub-${r.t.address}`)
          .mx(4)
          .pl(10 + 18 * r.depth)
          .pr(10)
          .h(32)
          .rounded(7)
          .gap(10)
          .items_center()
          .cursor_pointer()
          .when(on, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover))
          .on_click(() => this.go(r))
          .child(this.glyph(t, r.t.status === "error" ? "blocked" : r.t.status))
          .child(div().flex_1().truncate().text_color(t.muted).child(`└ ${r.t.name || r.t.program?.name || r.t.address}`))
          .child(div().text_size(11).text_color(t.dim).child(r.t.program?.name ?? ""));
      }
      const who = r.mine.map((a) => a.program?.name ?? "agent").join(" · ");
      const here = r.w.active && r.ctx.active;
      return h_flex()
        .id(`pk-${r.ctx.id}`)
        .mx(4)
        .px(10)
.h(32)
        .rounded(7)
        .gap(10)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(r))
        .child(this.glyph(t, r.ctx.status))
        .child(div().flex_1().truncate().text_color(t.foreground).when(here, (d) => d.font_semibold()).child(r.ctx.name))
        .when(r.ctx.status === "blocked", (el) => el.child(div().text_size(11).text_color(t.blocked).child(`needs you${ago(r.mine)}`)))
        .when(r.ctx.status === "done", (el) => el.child(div().text_size(11).text_color(t.done).child(`finished${ago(r.mine)}`)))
        .child(div().text_size(11).text_color(t.dim).child(who + (r.team ? `  +${r.team}` : "")));
    };

    return v_flex()
      .id("picker")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down") this.at = (this.at + 1) % pickable.length;
        else if (k === "up") this.at = (this.at + pickable.length - 1) % pickable.length;
        else if (k === "d" && e.modifiers.control) {
          if (sel?.kind === "ctx") {
            this.close();
            run("tab.close", { id: sel.ctx.id });
          }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…")).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(v_flex().h(Math.min(320, 6 + rows.reduce((h, r) => h + (r.kind === "head" ? 29 : r.kind === "earlier" ? 35 : r.kind === "new" ? 36 : 32), 0))).min_h(0).flex_shrink(1).pb(6).overflow_y_scrollbar().children(rows.map(row)));

  }
}
