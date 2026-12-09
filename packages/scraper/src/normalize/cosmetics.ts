import { NormalizeError } from "../errors.ts";
import { parseNumber } from "./numbers.ts";

// Cosmetics index cells (arch §4.5): emote flags and level columns.

const FLAGS: Readonly<Record<string, boolean>> = {
  "✅": true,
  "❌": false,
  // The wiki draws the columns with the in-game objective icons since 2026-12-09; the parser
  // passes the icon's file name when the cell has no character.
  "HD2_Green_Obj_Check.png": true,
  "HD2_Red_Obj_X.png": false,
};

/** `✅` or the green check icon → true, `❌` or the red X icon → false (Cosmetics "Emote" /
 *  "Victory Pose" columns). */
export function parseFlag(text: string, page: string): boolean {
  const flag = FLAGS[text.trim()];
  if (flag === undefined) {
    throw new NormalizeError(page, text, "expected ✅, ❌ or an objective icon");
  }
  return flag;
}

/** `10`, `0` → a non-negative whole level ("Level Earned", "Level Needed"). */
export function parseLevel(text: string, page: string): number {
  const level = parseNumber(text, page);
  if (!Number.isInteger(level) || level < 0) {
    throw new NormalizeError(page, text, "expected a whole level");
  }
  return level;
}
