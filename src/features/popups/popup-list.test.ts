import { describe, expect, it } from "vitest";
import { CONTENT } from "./popup-contents";
import { POPUP_KEYS, POPUPS } from "./popup-list";

describe("popup list in Super Admin", () => {
  it("has every popup", () => {
    expect([...POPUP_KEYS].sort()).toEqual(Object.keys(CONTENT).sort());
  });

  it("names each popup's own option lists", () => {
    for (const key of POPUP_KEYS) {
      const content = CONTENT[key];
      const lists = [...(content.switches ? [content.switches.list] : []), ...content.choices.map((choice) => choice.list)];
      expect([...POPUPS[key].lists].sort(), key).toEqual(lists.sort());
    }
  });
});
