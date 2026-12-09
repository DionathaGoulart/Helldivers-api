import { describe, expect, it } from "vitest";
import { NormalizeError } from "../../src/errors.ts";
import { parseFlag, parseLevel } from "../../src/normalize/cosmetics.ts";
import { parseCost } from "../../src/normalize/costs.ts";
import { parseNumber } from "../../src/normalize/numbers.ts";
import {
  normalizeWarbondLabel,
  pageFromAnchor,
  parseReleaseDate,
  WarbondResolver,
  warbondIdFromTitle,
} from "../../src/normalize/warbonds.ts";

const PAGE = "https://helldivers.wiki.gg/wiki/Boosters";

describe("parseNumber", () => {
  it.each([
    ["15", 15],
    ["050", 50],
    ["1,140.3", 1140.3],
    ["2,015", 2015],
    [" 4.55 ", 4.55],
  ])("%s → %s", (text, value) => {
    expect(parseNumber(text, PAGE)).toBe(value);
  });

  it.each(["", "15 Medals", "∞", "1.2.3"])("rejects %j", (text) => {
    expect(() => parseNumber(text, PAGE)).toThrow(NormalizeError);
  });
});

describe("cosmetics cells", () => {
  it("reads emote flags and fails on anything else", () => {
    expect([parseFlag("✅", PAGE), parseFlag(" ❌ ", PAGE)]).toEqual([true, false]);
    // The columns are drawn with the objective icons since 2026-12-09; the cell has no character
    // then, so the parser passes the icon's file name.
    expect([
      parseFlag("HD2_Green_Obj_Check.png", PAGE),
      parseFlag("HD2_Red_Obj_X.png", PAGE),
    ]).toEqual([true, false]);
    expect(() => parseFlag("Yes", PAGE)).toThrow(NormalizeError);
  });

  it("reads whole non-negative levels", () => {
    expect([parseLevel("0", PAGE), parseLevel("300", PAGE)]).toEqual([0, 300]);
    expect(() => parseLevel("2.5", PAGE)).toThrow(NormalizeError);
    expect(() => parseLevel("Level 5", PAGE)).toThrow(NormalizeError);
  });
});

describe("parseCost", () => {
  it.each([
    [
      { text: "15 Medals", currency: "medals" },
      { currency: "medals", amount: 15 },
    ],
    [
      { text: "2,015", currency: "medals" },
      { currency: "medals", amount: 2015 },
    ],
    [
      { text: "4000 Requisition Slips", currency: "requisition" },
      { currency: "requisition", amount: 4000 },
    ],
    [
      { text: "💲20", currency: "usd" },
      { currency: "usd", amount: 20 },
    ],
    [
      { text: "Free", currency: "requisition" },
      { currency: "requisition", amount: 0 },
    ],
    [{ text: "N/A", currency: null }, null],
    [{ text: "❌", currency: null }, null],
    [{ text: "/", currency: null }, null],
    [{ text: "", currency: null }, null],
  ] as const)("%j → %j", (raw, cost) => {
    expect(parseCost(raw, PAGE)).toEqual(cost);
  });

  it("uses the fallback currency only when the cell has no icon", () => {
    expect(
      parseCost({ text: "Free", currency: null }, PAGE, { fallbackCurrency: "requisition" }),
    ).toEqual({
      currency: "requisition",
      amount: 0,
    });
  });

  it.each([
    { text: "15", currency: null },
    { text: "150 45", currency: "super_credits" },
  ] as const)("rejects %j", (raw) => {
    expect(() => parseCost(raw, PAGE)).toThrow(NormalizeError);
  });
});

describe("warbonds", () => {
  it.each([
    ["Helldivers Mobilize Warbond", "helldivers-mobilize"],
    ["Castellan's Creed Legendary Warbond", "castellans-creed"],
    ["Freedom's Flame Premium Warbond", "freedoms-flame"],
    ["Helldrivers Essential Warbond", "helldrivers"],
    [
      "Obedient Democracy Support Troopers Legendary Warbond",
      "obedient-democracy-support-troopers",
    ],
    ["Boosters", null],
  ])("id from title %s → %s", (title, id) => {
    expect(warbondIdFromTitle(title)).toBe(id);
  });

  it.each([
    ["August 12th, 2026", "2026-08-12"],
    ["August 08, 2024", "2024-08-08"],
    ["October 31, 2024", "2024-10-31"],
    ["March 1st, 2025", "2025-03-01"],
  ])("release date %s → %s", (text, date) => {
    expect(parseReleaseDate(text, PAGE)).toBe(date);
  });

  it.each(["February 30th, 2024", "Aug 1, 2024", "TBA"])("rejects release date %s", (text) => {
    expect(() => parseReleaseDate(text, PAGE)).toThrow(NormalizeError);
  });

  it("normalizes labels and anchors", () => {
    expect(normalizeWarbondLabel("Castellan’s  Creed P1")).toBe("Castellan's Creed");
    expect(pageFromAnchor("Page_10")).toBe(10);
    expect(pageFromAnchor("Overview")).toBeNull();
    expect(pageFromAnchor(null)).toBeNull();
  });

  const resolver = new WarbondResolver({
    aliases: {
      "Helldivers Mobilize!": "helldivers-mobilize",
      "Castellan’s Creed": "castellans-creed",
      "Righteous Revenants": "righteous-revenants",
    },
  });

  it("resolves by alias first, then by href target", () => {
    expect(resolver.resolve({ title: "Helldivers Mobilize Warbond" }, "whatever", PAGE)).toBe(
      "helldivers-mobilize",
    );
    expect(resolver.resolve(null, "Helldivers Mobilize!", PAGE)).toBe("helldivers-mobilize");
    expect(resolver.resolve({ title: "Castellans Creed" }, "Castellan's Creed P2", PAGE)).toBe(
      "castellans-creed",
    );
    // A link through a redirect is re-pointed by the alias of its label.
    expect(
      resolver.resolve(
        { title: "Helldivers 2 x Killzone Legendary Warbond" },
        "Righteous Revenants P3",
        PAGE,
      ),
    ).toBe("righteous-revenants");
    // Ids are not checked here: integrity fails on a warbond the collection lacks.
    expect(
      resolver.resolve({ title: "Urban Legends Premium Warbond" }, "Urban Legends", PAGE),
    ).toBe("urban-legends");
  });

  it("fails on a label without alias or warbond link", () => {
    expect(() => resolver.resolve({ title: "Superstore" }, "Superstore", PAGE)).toThrow(
      "unknown warbond; map it in data/overrides/warbond-aliases.json",
    );
    expect(() => resolver.resolve(null, "Halo: ODST", PAGE)).toThrow(NormalizeError);
  });
});
