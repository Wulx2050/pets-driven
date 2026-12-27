/** Screen-space labels are laid out as a batch, independently of body physics. */
export interface Label {
  x: number;
  top: number;
  width: number;
  height: number;
}
const gap = 5;
const edge = 4;
const bound = (v: number, low: number, high: number) => Math.max(low, Math.min(v, high));

// Project the desired centers onto an ordered row with minimum spacing.
// Adjacent labels share the displacement instead of pushing just one away.
function spread(items: Label[], screen: number) {
  const lanes: { first: number; sum: number; count: number }[] = [];
  const offsets: number[] = [];
  let span = 0;
  for (const [i, box] of items.entries()) {
    const offset = span + box.width / 2;
    offsets.push(offset);
    span += box.width + gap;
    let next = { first: i, sum: box.x - offset, count: 1 };
    while (lanes.length) {
      const last = lanes[lanes.length - 1];
      if (last.sum / last.count <= next.sum / next.count) break;
      lanes.pop();
      next = { first: last.first, sum: last.sum + next.sum, count: last.count + next.count };
    }
    lanes.push(next);
  }
  const limit = screen - edge - span + gap;
  for (const lane of lanes) {
    const origin = bound(lane.sum / lane.count, edge, limit);
    for (let i = lane.first; i < lane.first + lane.count; i++) {
      items[i].x = origin + offsets[i];
    }
  }
}

export function arrange(labels: Label[], width: number, height: number) {
  const order = [...labels].sort((a, b) => b.top - a.top);
  let row: Label[] = [];
  let rowWidth = 0;
  let boundY = Infinity;
  const finish = () => {
    row.sort((a, b) => a.x - b.x);
    spread(row, width);
    row = [];
    rowWidth = 0;
  };
  for (const label of order) {
    label.top = bound(label.top, edge, height - edge - label.height);
    if (
      row.length &&
      (label.top + label.height + gap <= boundY || rowWidth + label.width > width - edge * 2)
    ) {
      finish();
    }
    row.push(label);
    rowWidth += label.width + gap;
    boundY = label.top;
  }
  finish();
  // A small screen or a mid-air group may need several rows. Choose the
  // closest free vertical slot while keeping the cluster on the work area.
  const placed: Label[] = [];
  for (const box of order) {
    const hits = placed.filter(
      (o) => Math.abs(o.x - box.x) < (o.width + box.width) / 2 + gap - 0.01,
    );
    const fits = (t: number) =>
      t >= edge &&
      t + box.height <= height - edge &&
      hits.every((o) => t + box.height + gap <= o.top + 0.01 || t >= o.top + o.height + gap - 0.01);
    if (!fits(box.top)) {
      const choices = hits.flatMap((o) => [o.top - box.height - gap, o.top + o.height + gap]);
      box.top =
        choices.filter(fits).sort((a, b) => Math.abs(a - box.top) - Math.abs(b - box.top))[0] ??
        box.top;
    }
    placed.push(box);
  }
}

export class Caption {
  private width = 0;
  private height = 0;
  private value = "";
  private left = "";
  private top = "";
  constructor(readonly el: HTMLDivElement) {}
  get(position: number, baseline: number, above = false) {
    if (this.el.hidden) return;
    if (!this.width || this.value !== this.el.textContent) {
      this.width = this.el.offsetWidth;
      this.height = this.el.offsetHeight;
      this.value = this.el.textContent ?? "";
    }
    return {
      caption: this,
      x: position,
      top: baseline - (above ? this.height : 0),
      width: this.width,
      height: this.height,
    };
  }
  place({ x, top }: Label) {
    const nextX = `${Math.round(x)}px`,
      nextY = `${Math.round(top)}px`;
    if (nextX !== this.left) {
      this.el.style.left = nextX;
      this.left = nextX;
    }
    if (nextY !== this.top) {
      this.el.style.top = nextY;
      this.top = nextY;
    }
  }
}
export type CaptionBox = NonNullable<ReturnType<Caption["get"]>>;
