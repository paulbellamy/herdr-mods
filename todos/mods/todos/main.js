// This space's todo list, shared with its agents through the `todo` CLI (same file).
// Click the box to cross an item off or back on; click a title to edit; hover for edit/delete icons;
// drag the grip to reorder. Shift-Enter adds a line to a description.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, TextView } from "gpui-base";
import { spaces, theme, home, readTextFile, writeTextFile, watchFolder, exec, props } from "herdr";

const DIR = `${home()}/.config/herdr-app/data/todos`;
const URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g;

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Text with its URLs as links, or plain text when it has none. A link click opens the
// browser and doesn't reach the row (which would start editing).
function linked(id, text, strike) {
  if (!text.match(URL_RE)) return text;
  const html = escape(text).replace(URL_RE, (u) => `<a href="${u}">${u}</a>`);
  return TextView.html(id, strike ? `<del>${html}</del>` : html).on_link_click((url, cx) => {
    cx.stop_propagation();
    exec("sh", ["-c", '[ "$(uname)" = Darwin ] && exec open "$1"; exec xdg-open "$1"', "open", url]);
  });
}
const LEAVE_MS = 280;
const MOVE_MS = 320;
const PULSE_MS = 900;
const PARTY_MS = 1800; // a just-finished item holds its place this long before sinking
const SPARKS = ["✦", "★", "✸", "●", "✶", "♦", "✦", "★", "✸", "●"];

// A multi-line description field where Enter submits and Shift-Enter adds a line. The
// textarea always inserts the newline, so a plain Enter's newline is taken back out.
function descField(view, placeholder, value, onSubmit) {
  const state = TextareaState.new({ placeholder, value });
  state.set_auto_grow(1, 6);
  let prev = value;
  state.on("change", (_e, cx) => {
    const next = state.value();
    const added = next.split("\n").length > prev.split("\n").length && next.length === prev.length + 1;
    if (added && !view.shift) {
      state.set_value(prev);
      return onSubmit(cx);
    }
    prev = next;
  });
  state.on("submit", (_e, cx) => onSubmit(cx));
  state.clear = () => {
    prev = "";
    state.set_value("");
  };
  return state;
}

export default class Todos extends View {
  init(_props, cx) {
    this.space = null;
    this.data = { next: 1, items: [] };
    this.raw = null; // file text as last read: the expected value for writes
    this.editing = null; // { id, title: InputState, desc: InputState }
    this.title = InputState.new({ placeholder: "Add a todo…" });
    this.desc = descField(this, "Description (optional) · Shift-Enter for a new line", "", (cx) => this.add(cx));
    this.title.on("submit", (_e, cx) => this.add(cx));
    this.dragging = null; // id of the item being dragged
    this.over = null; // id of the item under the pointer while dragging
    this.leaving = new Map(); // id -> 0 (start pose) | 1 (gone): items animating out before delete
    this.party = new Map(); // id -> 0 (start pose) | 1 (burst): items being celebrated
    this.doneSeen = null; // ids already done, so only new completions (yours or an agent's) celebrate
    this.prevItems = null; // last seen items, to spot deletes made elsewhere (todo rm)
    this.ghosts = new Map(); // id -> { it, at }: deleted elsewhere, drawn while they slide out
    this.removedHere = new Set(); // deleted from this panel, already animated
    this.arriving = new Map(); // id -> 0 (start pose) | 1 (in): new items fading in
    this.pulsing = new Map(); // id -> 0 | 1: edited items, a soft highlight that fades
    this.offsets = new Map(); // id -> px back to where the row was drawn before a reorder
    this.lastYs = null; // id -> estimated top of each row as last drawn
    this.title.on("focus", () => (this.inDesc = false));
    this.desc.on("focus", () => (this.inDesc = true));
    // Opened as a popup (palette, mod.open): type straight into the title. Not as a panel,
    // which would grab focus at startup. Retried once the popup has the keyboard, as in findfile.
    if (props()?.overlay) {
      this.title.focus();
      cx.timer.after(50, () => this.title.focus());
    }
    // The CLI writes the same files: reload whenever the folder changes.
    cx.spawn(async (cx) => {
      for (;;) {
        await watchFolder(DIR).catch(() => null);
        await this.load();
        this.noticeDone(cx);
        this.flip(cx);
        cx.notify();
      }
    });
  }

  path() {
    return `${DIR}/${this.space}.json`;
  }

  async load() {
    if (!this.space) return;
    const text = await readTextFile(this.path()).catch(() => null);
    this.raw = text;
    try {
      this.data = text ? JSON.parse(text) : { next: 1, items: [] };
    } catch {
      this.data = { next: 1, items: [] };
    }
  }

  // Apply a change to the latest file; if the CLI wrote meanwhile, reload and reapply.
  save(change, cx, then) {
    cx.spawn(async (cx) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        change(this.data);
        const text = JSON.stringify(this.data, null, 2) + "\n";
        try {
          await writeTextFile(this.path(), text, this.raw);
          this.raw = text;
          then?.();
          break;
        } catch {
          await this.load();
        }
      }
      this.noticeDone(cx);
      this.flip(cx);
      cx.notify();
    });
  }

  add(cx) {
    const title = this.title.value().trim();
    if (!title) return;
    const description = this.desc.value().trim();
    this.title.set_value("");
    this.desc.clear();
    this.title.focus();
    let id;
    const space = this.space;
    this.save(
      (d) => {
        id = d.next;
        d.items.push({ id, title, description, done: false, by: "you", created: Math.floor(Date.now() / 1000) });
        d.next += 1;
      },
      cx,
      () => exec("todo", ["notify", String(id), "--space", space]).catch(() => null),
    );
  }

  noticeDone(cx) {
    const done = new Set(this.data.items.filter((x) => x.done).map((x) => x.id));
    if (this.doneSeen) for (const id of done) if (!this.doneSeen.has(id)) this.celebrate(id, cx);
    this.doneSeen = done;
    const ids = new Set(this.data.items.map((x) => x.id));
    const prev = new Map((this.prevItems ?? []).map((x) => [x.id, x]));
    this.prevItems?.forEach((it, at) => {
      if (!ids.has(it.id) && !this.removedHere.delete(it.id)) this.ghost(it, at, cx);
    });
    if (this.prevItems)
      for (const it of this.data.items) {
        const was = prev.get(it.id);
        if (!was) this.pose(this.arriving, it.id, LEAVE_MS, cx);
        else if (was.title !== it.title || (was.description ?? "") !== (it.description ?? "")) this.pose(this.pulsing, it.id, PULSE_MS, cx);
      }
    this.prevItems = [...this.data.items];
  }

  // Start pose now, end pose next frame so the native transition runs, then forget it.
  pose(map, id, ms, cx) {
    map.set(id, 0);
    cx.timer.after(30, (cx) => {
      if (map.has(id)) map.set(id, 1);
      cx.notify();
    });
    cx.timer.after(ms, (cx) => {
      map.delete(id);
      cx.notify();
    });
  }

  // File order is the order you dragged them into; crossed-off items sink below open ones.
  shown() {
    const sunk = (x) => x.done && !this.party.has(x.id);
    const all = [...this.data.items];
    for (const { it, at } of this.ghosts.values()) all.splice(Math.min(at, all.length), 0, it);
    return all.sort((a, b) => sunk(a) - sunk(b));
  }

  // FLIP: layout can't animate, so a moved row is drawn at its old spot and glides home.
  // Row heights aren't exposed; estimated from the row's parts (close enough for a glide).
  flip(cx) {
    const ys = new Map();
    let y = 0;
    for (const it of this.shown()) {
      ys.set(it.id, y);
      y += 2 + 12 + 18 + (it.description ? 21 : 0) + 19;
    }
    if (this.lastYs)
      for (const [id, now] of ys) {
        const was = this.lastYs.get(id);
        if (was !== undefined && Math.abs(was - now) > 1) this.offsets.set(id, was - now);
      }
    this.lastYs = ys;
    if (!this.offsets.size) return;
    cx.timer.after(30, (cx) => {
      this.offsets.clear();
      cx.notify();
    });
  }

  ghost(it, at, cx) {
    this.ghosts.set(it.id, { it, at });
    this.leaving.set(it.id, 0);
    cx.timer.after(30, (cx) => {
      this.leaving.set(it.id, 1);
      cx.notify();
    });
    cx.timer.after(LEAVE_MS, (cx) => {
      this.ghosts.delete(it.id);
      this.leaving.delete(it.id);
      this.flip(cx);
      cx.notify();
    });
  }

  // Draw once in the start pose, then flip to the burst so the native transitions run.
  celebrate(id, cx) {
    this.party.set(id, 0);
    cx.timer.after(30, (cx) => {
      if (this.party.has(id)) this.party.set(id, 1);
      cx.notify();
    });
    cx.timer.after(PARTY_MS, (cx) => {
      this.party.delete(id);
      this.flip(cx);
      cx.notify();
    });
  }

  // Slide the row out first (start pose, then gone pose, so the transition runs), then delete.
  remove(id, cx) {
    this.cancelEdit();
    if (this.leaving.has(id)) return;
    this.leaving.set(id, 0);
    cx.notify();
    cx.timer.after(30, (cx) => {
      this.leaving.set(id, 1);
      cx.notify();
    });
    cx.timer.after(LEAVE_MS, (cx) => {
      this.leaving.delete(id);
      this.removedHere.add(id);
      this.save((d) => {
        d.items = d.items.filter((x) => x.id !== id);
      }, cx);
    });
  }

  // InputState needs a live host call: made here in a handler, never in render.
  startEdit(it, cx) {
    this.cancelEdit();
    const title = InputState.new({ placeholder: "Title" });
    const desc = descField(this, "Description (optional)", it.description ?? "", (cx) => this.saveEdit(cx));
    title.set_value(it.title);
    title.on("submit", (_e, cx) => this.saveEdit(cx));
    title.on("focus", () => this.editing && (this.editing.inDesc = false));
    desc.on("focus", () => this.editing && (this.editing.inDesc = true));
    this.editing = { id: it.id, title, desc, inDesc: false };
    title.focus();
    cx.notify();
  }

  saveEdit(cx) {
    const e = this.editing;
    if (!e) return;
    const title = e.title.value().trim();
    const description = e.desc.value().trim();
    this.cancelEdit();
    if (title) {
      this.save((d) => {
        const it = d.items.find((x) => x.id === e.id);
        if (it) Object.assign(it, { title, description });
      }, cx);
    }
    cx.notify();
  }

  cancelEdit() {
    this.editing?.title.release();
    this.editing?.desc.release();
    this.editing = null;
  }

  // Put the dragged item where the target is (before it when moving up, after when down).
  move(from, to, cx) {
    this.save((d) => {
      const a = d.items.findIndex((x) => x.id === from);
      const b = d.items.findIndex((x) => x.id === to);
      if (a < 0 || b < 0 || a === b) return;
      const [it] = d.items.splice(a, 1);
      d.items.splice(b, 0, it);
    }, cx);
  }

  // Rows with a fixed 2px slot above the first and below each one; the slot where the
  // dragged item will land lights up, so nothing shifts. Over the item itself, the slot
  // below it lights ("stays here"). Matches move(): up = above the target, down = below.
  withDropLine(items, row, t) {
    const from = items.findIndex((x) => x.id === this.dragging);
    const to = items.findIndex((x) => x.id === this.over);
    const lit = from < 0 || to < 0 ? null : from > to ? to - 1 : to; // slot index; -1 = above first
    const slot = (k) => div().mx(10).h(2).flex_none().rounded(1).when(k === lit, (el) => el.bg(t.accent));
    const out = [slot(-1)];
    items.forEach((it, i) => out.push(row(it), slot(i)));
    return out;
  }

  toggle(id, cx) {
    this.save((d) => {
      const it = d.items.find((x) => x.id === id);
      if (!it) return;
      it.done = !it.done;
      it.doneBy = it.done ? "you" : null;
      it.doneAt = it.done ? Math.floor(Date.now() / 1000) : null;
    }, cx);
  }

  render(cx) {
    const t = theme();
    const space = spaces().find((s) => s.active);
    if (space && space.id !== this.space) {
      this.space = space.id;
      this.data = { next: 1, items: [] };
      this.raw = null;
      this.doneSeen = null; // a new space's done items are history, not news
      this.prevItems = null;
      this.lastYs = null;
      cx.spawn(async (cx) => {
        await this.load();
        this.noticeDone(cx);
        this.flip(cx);
        cx.notify();
      });
    }
    const items = this.shown();
    const openCount = items.filter((x) => !x.done).length;

    const field = (state, size) =>
      h_flex().h(30).px(8).items_center().rounded(7).border_1().border_color(t.accent).bg(t.surface).child(Input.new(state).flex_1().h_full().text_size(size));

    const action = (label, color, fn) =>
      div()
        .id(`act-${label}`)
        .px(8)
        .py(2)
        .rounded(5)
        .cursor_pointer()
        .text_size(12)
        .text_color(color)
        .hover((x) => x.bg(t.raised))
        .on_click((_e, cx) => fn(cx))
        .child(label);

    // Shipped icons only: Herdr doesn't load SVGs added after it starts.
    const icon = (id, path, hoverColor, fn) =>
      div()
        .id(id)
        .flex_none()
        .p(3)
        .rounded(5)
        .cursor_pointer()
        .text_color(t.dim)
        .hover((x) => x.bg(t.raised).text_color(hoverColor))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          fn(cx);
        })
        .child(svg(path).size(14));

    const row = (it) => {
      if (this.editing?.id === it.id) {
        return v_flex()
          .px(10)
          .py(6)
          .gap(6)
          .rounded(8)
          .bg(t.hover)
          .child(field(this.editing.title, 13))
          .child(h_flex().px(8).py(4).rounded(7).border_1().border_color(t.accent).bg(t.surface).child(Textarea.new(this.editing.desc).flex_1().text_size(12.5)))
          .child(
            h_flex()
              .gap(2)
              .items_center()
              .child(action("Save", t.foreground, (cx) => this.saveEdit(cx)))
              .child(action("Cancel", t.dim, (cx) => { this.cancelEdit(); cx.notify(); }))
              .child(div().flex_1())
              .child(div().text_size(11).text_color(t.dim).child("Enter saves · Shift-Enter new line · Esc cancels")),
          );
      }
      return v_flex()
        .id(`row-${it.id}`)
        .relative()
        .left(this.leaving.get(it.id) === 1 ? 120 : this.arriving.get(it.id) === 0 ? -24 : 0)
        .opacity(this.leaving.get(it.id) === 1 || this.arriving.get(it.id) === 0 ? 0 : 1)
        .transition("left", { duration: LEAVE_MS - 30, easing: this.leaving.has(it.id) ? "ease-in" : "ease-out" })
        .transition("opacity", { duration: LEAVE_MS - 30, easing: this.leaving.has(it.id) ? "ease-in" : "ease-out" })
        .top(this.offsets.get(it.id) ?? 0)
        // No transition on the frame the offset appears, so the row jumps back, then glides.
        .when(!this.offsets.has(it.id), (el) => el.transition("top", { duration: MOVE_MS, easing: "ease-out" }))
        .px(10)
        .py(6)
        .gap(4)
        .rounded(8)
        .when(this.dragging === null, (el) => el.hover((x) => x.bg(t.hover)))
        .on_hover((hovered, cx) => {
          if (hovered) this.hoverId = it.id;
          else if (this.hoverId === it.id) this.hoverId = null;
          if (this.dragging !== null) {
            if (hovered) this.over = it.id;
            else if (this.over === it.id) this.over = null;
          }
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => {
          const from = this.dragging;
          this.dragging = null;
          this.over = null;
          if (from !== null && from !== it.id) this.move(from, it.id, cx);
          cx.notify();
        })
        .child(
          h_flex()
            .gap(10)
            .items_start()
            .child(
              div()
                .id(`grip-${it.id}`)
                .ml(-6)
                .mr(-6)
                .w(10)
                .flex_none()
                .text_size(12)
                .text_color(this.dragging === it.id ? t.accent : t.dim)
                .cursor_grab()
                .on_mouse_down("left", (_e, cx) => {
                  this.dragging = it.id;
                  cx.stop_propagation();
                  cx.notify();
                })
                .child("⋮⋮"),
            )
            .child(
              div()
                .id(`box-${it.id}`)
                .mt(2)
                .w(15)
                .h(15)
                .flex_none()
                .rounded(4)
                .border_1()
                .border_color(it.done ? t.accent : t.input)
                .when(it.done, (el) => el.bg(t.accent))
                .cursor_pointer()
                .on_click((_e, cx) => this.toggle(it.id, cx))
                .text_size(11)
                .text_color(t.background)
                .flex()
                .items_center()
                .justify_center()
                .child(it.done ? "✓" : ""),
            )
            .child(
              v_flex()
                .id(`title-${it.id}`)
                .flex_1()
                .min_w(0)
                .pr(40) // room for the hover icons, so they never cover the title
                .gap(1)
                .cursor_text()
                .on_click((_e, cx) => this.startEdit(it, cx))
                .child(
                  div()
                    .text_color(it.done ? t.dim : t.foreground)
                    .when(it.done, (el) => el.line_through())
                    .child(linked(`title-text-${it.id}`, it.title, it.done)),
                )
                .when(Boolean(it.description), (el) =>
                  el.child(div().truncate().text_size(12).text_color(t.muted).child(linked(`desc-text-${it.id}`, it.description, false))),
                )
                // The celebration takes the meta line's place, so the row never changes height.
                .child(
                  this.party.has(it.id)
                    ? h_flex()
                        .gap(4)
                        .items_center()
                        .text_size(11)
                        .font_semibold()
                        .text_color(t.accent)
                        .child(div().id(`party-emoji-${it.id}`).frames(["🎉", "✨", "🎊", "⭐"], 90))
                        .child(`Done${it.doneBy && it.doneBy !== "you" ? ` by ${it.doneBy}` : ""}!`)
                    : div()
                        .text_size(11)
                        .text_color(t.dim)
                        .child(`#${it.id} · ${it.by ?? "?"}${it.done && it.doneBy ? ` · done by ${it.doneBy}` : ""}`),
                ),
            ),
        )
        .when(this.pulsing.has(it.id), (el) =>
          el.child(
            div()
              .id(`pulse-${it.id}`)
              .absolute()
              .inset_0()
              .rounded(8)
              .bg(t.accent)
              .opacity(this.pulsing.get(it.id) === 1 ? 0 : 0.3)
              .transition("opacity", { duration: PULSE_MS - 30, easing: "ease-out" }),
          ),
        )
        .when(this.party.has(it.id), (el) => {
          const burst = this.party.get(it.id) === 1;
          const colors = [t.ansi1, t.ansi2, t.ansi3, t.ansi4, t.ansi5, t.ansi6];
          return el
            .child(
              div()
                .id(`flash-${it.id}`)
                .absolute()
                .inset_0()
                .rounded(8)
                .bg(t.accent)
                .opacity(burst ? 0 : 0.6)
                .transition("opacity", { duration: 1200, easing: "ease-out" }),
            )
            .children(
              // Sparks fan out of the checkbox, then fade.
              SPARKS.map((glyph, i) => {
                const angle = -Math.PI * 0.85 + (i / (SPARKS.length - 1)) * Math.PI * 1.2;
                const dist = 40 + (i % 3) * 28;
                return div()
                  .id(`spark-${it.id}-${i}`)
                  .absolute()
                  .text_size(10 + (i % 3) * 3)
                  .text_color(colors[i % colors.length])
                  .left(burst ? 22 + Math.cos(angle) * dist * 1.8 : 22)
                  .top(burst ? 8 + Math.sin(angle) * dist * 0.5 : 8)
                  .opacity(burst ? 0 : 1)
                  .transition("left", { duration: 700, easing: "ease-out" })
                  .transition("top", { duration: 700, easing: "ease-out" })
                  .transition("opacity", { duration: 600, delay: 500, easing: "ease-in" })
                  .child(glyph);
              }),
            );
        })
        // Floated over the row so showing them doesn't narrow the title and rewrap it.
        .when(this.hoverId === it.id && this.dragging === null, (el) =>
          el.child(
            h_flex()
              .absolute()
              .top(4)
              .right(6)
              .rounded(6)
              .bg(t.hover)
              .child(icon(`edit-${it.id}`, "mods/workspace-chrome/square-pen.svg", t.foreground, (cx) => this.startEdit(it, cx)))
              .child(icon(`del-${it.id}`, "mods/workspace-chrome/x.svg", t.blocked, (cx) => this.remove(it.id, cx))),
          ),
        );
    };

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_size(13)
      .on_modifiers_changed((e) => {
        this.shift = Boolean(e.modifiers?.shift);
      })
      .on_mouse_up("left", (_e, cx) => {
        // Released outside any row: drop nothing.
        if (this.dragging === null) return;
        this.dragging = null;
        this.over = null;
        cx.notify();
      })
      .on_key_down((e, cx) => {
        this.shift = Boolean(e.modifiers?.shift);
        if (e.key === "escape" && this.editing) {
          this.cancelEdit();
          cx.stop_propagation();
          return cx.notify();
        }
        // Tab / shift-tab move between the title and description fields (add form or edit).
        if (e.key !== "tab") return;
        const toDesc = !e.modifiers.shift;
        const pair = this.editing ?? { title: this.title, desc: this.desc, inDesc: this.inDesc };
        if (toDesc === Boolean(pair.inDesc)) return;
        (toDesc ? pair.desc : pair.title).focus();
        cx.stop_propagation();
      })
      .child(
        h_flex()
          .flex_none()
          .px(14)
          .h(48)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Todos"))
          .child(div().px(6).py(1).rounded(5).border_1().border_color(t.border).text_size(11).text_color(t.muted).child(`${openCount} open`))
          .child(div().flex_1())
          .child(div().text_size(11).text_color(t.dim).child(space?.name ?? "")),
      )
      .child(
        v_flex()
          .flex_none()
          .p(10)
          .gap(6)
          .border_b(1)
          .border_color(t.border)
          .child(h_flex().h(32).px(10).items_center().rounded(8).border_1().border_color(t.input).bg(t.surface).child(Input.new(this.title).flex_1().h_full()))
          .child(h_flex().px(10).py(6).rounded(8).border_1().border_color(t.input).bg(t.surface).child(Textarea.new(this.desc).flex_1().text_size(12.5))),
      )
      .child(
        items.length
          ? v_flex().id("todo-list").flex_1().min_h(0).p(6).overflow_y_scrollbar().children(this.withDropLine(items, row, t))
          : div().p(16).text_color(t.dim).child("Nothing yet. Add one above, or agents can run `todo add`."),
      );
  }
}
