import { describe, expect, it } from "vitest";
import {
  initial,
  intro,
  matchAll,
  type Program,
  setMedia,
  type ThemeMedia,
} from "@/harness/programs/types";

const asset: ThemeMedia = { key: "local", fit: "contain" };

describe("per-application media", () => {
  it("shares a source and keeps opening duration, fit and pet choices independent", () => {
    const start = { ...initial("codex", false), guest: "petdex-guest" };
    const opened = setMedia(start, "opening", asset, 8);
    const both = setMedia(opened, "background", asset);
    const changed = setMedia(both, "background", { ...asset, fit: "cover" });
    expect(start.openingMedia).toBeUndefined();
    expect(changed.openingMedia?.fit).toBe("contain");
    expect(changed.backgroundMedia?.fit).toBe("cover");
    expect(changed.openingSeconds).toBe(8);
    expect(changed.guest).toBe(start.guest);
    expect(setMedia(changed, "background")).toEqual(opened);
    expect(setMedia(both, "opening")).toEqual(setMedia(start, "background", asset));
    expect(matchAll(changed, "deepseek")).toEqual(initial("deepseek", false));
  });

  it("enables only the layer edited and sends only the opening to the overlay", () => {
    const start = initial("antigravity");
    start.opening.enabled = start.background.enabled = false;
    const opened = setMedia(start, "opening", asset);
    expect(opened.opening.enabled).toBe(true);
    expect(opened.background.enabled).toBe(false);
    const app: Program = {
      id: "app",
      name: "Reader",
      builtin: null,
      windows: 1,
      live: 1,
      attached: 0,
      guestMissing: false,
      pending: false,
      design: setMedia(opened, "background", { key: "other", fit: "cover" }),
    };
    expect(intro(app)).toEqual({
      id: "app",
      title: "Reader",
      compact: true,
      role: "antigravity",
      media: asset,
      seconds: 4,
    });
    expect(JSON.stringify(initial("codex"))).not.toContain("Media");
  });
});
