import { Booster, type Cost, slugify } from "@hd2/schemas";
import { z } from "zod";
import { NormalizeError } from "../errors.ts";
import type { ImageRequest } from "../images/attach.ts";
import { parseCost } from "../normalize/costs.ts";
import { pageFromAnchor } from "../normalize/warbonds.ts";
import { parseBoosterPage } from "../parsers/booster-page.ts";
import {
  BOOSTERS_INDEX,
  parseBoostersIndex,
  type RawBoosterRow,
} from "../parsers/boosters-index.ts";
import type { RawCost } from "../parsers/raw.ts";
import { findItem, parseWarbondPage, type RawWarbondPage } from "../parsers/warbond-page.ts";
import { flagsFromCategories, isUpcoming } from "../wiki/page.ts";
import { wikiUrl } from "../wiki/title.ts";
import type { CollectionPipeline, ScrapeContext } from "./types.ts";

// `/wiki/Boosters` rows + each booster's lead paragraph (arch §4.3, §5.4).

/** `?? Medals`: the cell names the currency but not the amount yet (FRV Support boosters,
 *  2026-12-09). An empty cell, `N/A` or `Free` are amounts parseCost reads. */
const priceUnknown = (cost: RawCost) => cost.currency !== null && !/\d|free/i.test(cost.text);

export const boostersPipeline: CollectionPipeline<"boosters"> = {
  collection: "boosters",
  indexPages: [BOOSTERS_INDEX],

  async scrape({ source, idLock, warbonds, logger }: ScrapeContext) {
    const index = await source.page(BOOSTERS_INDEX);
    const rows = parseBoostersIndex(index.html, { url: index.url });
    const warbondPages = new Map<string, RawWarbondPage>();
    const warnings: string[] = [];

    /** The warbond page table row that lists the booster, read once per warbond page. */
    const listedOn = async (row: RawBoosterRow, titles: readonly string[]) => {
      let warbond = warbondPages.get(row.warbond.title);
      if (!warbond) {
        const page = await source.page(row.warbond.title);
        warbond = parseWarbondPage(page.html, { url: page.url });
        warbondPages.set(row.warbond.title, warbond);
      }
      for (const title of titles) {
        const found = findItem(warbond, title, "Booster");
        if (found) {
          return { url: wikiUrl(warbond.title), ...found };
        }
      }
      return null;
    };

    /**
     * Rule 3 page order: the href anchor, then the warbond page table that lists the booster.
     * That table is also rule 1's second account of the price, and the one the index falls back
     * on while it still says `?? Medals`; an upcoming booster neither prices gets a null cost
     * and a warning, a released one fails.
     */
    const sourceOf = async (
      row: RawBoosterRow,
      titles: readonly string[],
      item: { id: string; upcoming: boolean },
    ): Promise<{ page: number; cost: Cost | null }> => {
      const anchorPage = pageFromAnchor(row.warbond.anchor);
      const unknown = priceUnknown(row.price);
      if (anchorPage !== null && !unknown) {
        return { page: anchorPage, cost: parseCost(row.price, index.url) };
      }
      const listed = await listedOn(row, titles);
      const page = anchorPage ?? listed?.page ?? null;
      if (page === null) {
        throw new NormalizeError(index.url, row.name, `no page lists it on ${row.warbond.title}`);
      }
      if (!unknown) {
        return { page, cost: parseCost(row.price, index.url) };
      }
      if (listed && !priceUnknown(listed.item.cost)) {
        return { page, cost: parseCost(listed.item.cost, listed.url) };
      }
      if (item.upcoming) {
        warnings.push(`boosters/${item.id}: price not announced`);
        return { page, cost: null };
      }
      // Nothing prices a released booster: fail on the index cell the wiki left unknown.
      return { page, cost: parseCost(row.price, index.url) };
    };

    const entities: Booster[] = [];
    const images: ImageRequest[] = [];
    for (const row of rows) {
      const page = await source.page(row.page.title);
      const raw = parseBoosterPage(page.html, { url: page.url });
      const id = idLock.resolve("boosters", raw.title, row.name);
      const upcoming = isUpcoming(raw.categories);
      const resolved = await sourceOf(row, [raw.title, row.page.title], { id, upcoming });
      const draft = {
        id,
        slug: slugify(row.name),
        name: row.name,
        upcoming,
        aliases: [...new Set([row.page.title, raw.title])].filter((t) => t !== row.name).sort(),
        description: raw.lead,
        image: null, // attached in step 7
        wiki: {
          title: raw.title,
          url: wikiUrl(raw.title),
          flags: flagsFromCategories(raw.categories),
        },
        effect: row.effect,
        source: {
          type: "warbond",
          label: row.warbond.label,
          warbondId: warbonds.resolve(row.warbond, row.warbond.label, index.url),
          page: resolved.page,
          cost: resolved.cost,
          rotating: null,
        },
      };
      const booster = Booster.safeParse(draft);
      if (!booster.success) {
        throw new NormalizeError(page.url, row.name, z.prettifyError(booster.error));
      }
      if (raw.lead === null) {
        warnings.push(`boosters/${id}: no description on ${page.url}`);
      }
      entities.push(booster.data);
      if (row.icon) images.push({ id, variant: null, image: row.icon });
    }

    logger.info("collection parsed", { collection: "boosters", count: entities.length });
    return {
      collection: "boosters",
      entities,
      indexCount: rows.length,
      warnings,
      conflicts: [],
      images,
    };
  },
};
