// Sub-agents of the active tab, the active space, or everything. Click peeks one.
// Rows keep first-seen order within a group so they don't jump as statuses change.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, spaces, terminals, run, theme, shared, setShared, props, closeOverlay } from "herdr";

const RANK = { blocked: 0, error: 0, working: 1, done: 2, idle: 3 };

export default class Children extends View {
  init() {
    this.seen = new Map(); // address -> first-seen order
    this.n = 0;
  }

  order(addr) {
    if (!this.seen.has(addr)) this.seen.set(addr, this.n++);
    return this.seen.get(addr);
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
    // As a popup (the spaces badge), props().space names the space to list.
    const pop = props()?.space ? props() : null;
    const scopeId = pop ? "space" : (shared("children.scope") ?? "tab"); // "tab" | "space" | "all"
    const kids = new Map();
    for (const x of terminals()) {
      if (x.state !== "live" || !x.parent) continue;
      if (!kids.has(x.parent)) kids.set(x.parent, []);
      kids.get(x.parent).push(x);
    }
    const subsOf = (addrs, depth = 0) =>
      addrs.flatMap((a) =>
        (kids.get(a) ?? [])
          // Urgent first; ties keep first-seen order, so new rows land at the bottom.
          .sort((p, q) => (RANK[p.status] ?? 4) - (RANK[q.status] ?? 4) || this.order(p.address) - this.order(q.address))
          .flatMap((k) => [{ t: k, depth }, ...subsOf([k.address], depth + 1)]),
      );

    const byTab = new Map();
    for (const a of agents()) {
      if (!byTab.has(a.tab)) byTab.set(a.tab, []);
      byTab.get(a.tab).push(a.address);
    }
    const space = spaces().find((s) => (pop ? s.id === pop.space : s.active));
    const shown = scopeId === "all" ? spaces() : space ? [space] : [];
    const groups = shown
      .map((s) => ({
        s,
        tabs: s.tabs
          .filter((x) => scopeId !== "tab" || x.active)
          .map((x) => ({ x, subs: subsOf(byTab.get(x.id) ?? []) }))
          .filter((g) => g.subs.length),
      }))
      .filter((g) => g.tabs.length);
    const total = groups.reduce((n, g) => n + g.tabs.reduce((m, x) => m + x.subs.length, 0), 0);

    const scope = (label, value) =>
      div()
        .id(`scope-${value}`)
        .px(8)
        .py(2)
        .rounded(5)
        .text_size(11.5)
        .cursor_pointer()
        .text_color(scopeId === value ? t.foreground : t.dim)
        .when(scopeId === value, (el) => el.bg(t.raised))
        .hover((s) => s.text_color(t.foreground))
        .on_click(() => setShared("children.scope", value))
        .child(label);

    const head = (id, label, indent, go) =>
      h_flex()
        .id(id)
        .mt(6)
        .h(24)
        .pl(indent)
        .pr(10)
        .items_center()
        .rounded(7)
        .text_size(11)
        .font_semibold()
        .text_color(t.dim)
        .truncate()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => {
          if (pop) closeOverlay(pop.overlay);
          go();
        })
        .child(label);

    const row = (base) => ({ t: k, depth }) =>
      h_flex()
        .id(`kid-${k.address}`)
        .h(30)
        .pl(base + 16 * depth)
        .pr(10)
        .gap(8)
        .rounded(7)
        .items_center()
        .cursor_pointer()
        .hover((x) => x.bg(t.hover))
        .on_click(() => {
          if (pop) closeOverlay(pop.overlay);
          run("terminal.peek", { terminal: k.address });
        })
        .child(this.glyph(t, k.status))
        .child(div().flex_1().truncate().text_color(t.foreground).child(k.name || k.program?.name || k.address))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(k.program?.name ?? ""));

    // An unnamed tab is called by its position; its agent says more.
    const tabLabel = (x) => (x.named ? x.name : (agents().find((a) => a.tab === x.id)?.program?.name ?? x.name));

    const body = [];
    for (const g of groups) {
      if (scopeId === "all") body.push(head(`sp-${g.s.id}`, g.s.name, 10, () => run("space.select", { id: g.s.id })));
      for (const x of g.tabs) {
        // Each header level indents what's under it, so the list reads as a tree.
        const tabAt = scopeId === "all" ? 26 : 10;
        const titled = scopeId !== "tab" && !(pop && g.tabs.length === 1);
        if (titled) body.push(head(`tb-${x.x.id}`, tabLabel(x.x), tabAt, () => run("tab.select", { id: x.x.id })));
        body.push(...x.subs.map(row(titled ? tabAt + 16 : 10)));
      }
    }

    if (pop) return v_flex().id("kids").size_full().p(6).bg(t.popover).text_size(13).overflow_y_scrollbar().children(body);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_size(13)
      .child(
        h_flex()
          .flex_none()
          .px(14)
          .h(48)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Sub-agents"))
          .child(div().px(6).py(1).rounded(5).border_1().border_color(t.border).text_size(11).text_color(t.muted).child(`${total}`))
          .child(div().flex_1())
          .child(h_flex().gap(1).child(scope("Tab", "tab")).child(scope("Space", "space")).child(scope("All", "all"))),
      )
      .child(
        v_flex()
          .id("kids")
          .flex_1()
          .min_h(0)
          .p(6)
          .overflow_y_scrollbar()
          .when(!body.length, (el) => el.child(div().p(8).text_color(t.dim).child(`No sub-agents in this ${scopeId === "all" ? "window" : scopeId}.`)))
          .children(body),
      );
  }
}
