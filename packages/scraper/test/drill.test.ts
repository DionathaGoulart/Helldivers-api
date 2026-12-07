import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type { Collection } from "@hd2/schemas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DrillSource, drillBackend, drillFetch } from "../src/drill.ts";
import { HttpClient } from "../src/http/client.ts";
import type { ImageBackend } from "../src/images/attach.ts";
import { silentLogger } from "../src/log.ts";
import { runScrape } from "../src/run.ts";
import { FixtureSource, type WikiSource } from "../src/source.ts";
import { FIXTURES_DIR } from "./fixtures.ts";
import { fakeBackend } from "./images/fake-backend.ts";

// The drills of plan phase 7: each one fails the run it is meant to fail and leaves the published
// dataset untouched. The real rehearsal runs on Actions; this proves the wiring offline, over a
// copy of the published `data/`, which is what a drill run on a branch works on too.

const repoData = join(import.meta.dirname, "..", "..", "..", "data");
/** Hand-kept overrides a run reads; the rest of data/ is scraper output. */
const INPUT_OVERRIDES = [
  "warbond-aliases.json",
  "source-labels.json",
  "trait-aliases.json",
  "armor-sets.json",
];

let dir: string;
let dataDir: string;

async function readTree(root: string): Promise<Record<string, string>> {
  const tree: Record<string, string> = {};
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      tree[relative(root, path)] = await readFile(path, "utf8");
    }
  }
  return tree;
}

const run = (
  source: WikiSource = new FixtureSource(FIXTURES_DIR),
  images: ImageBackend | null = fakeBackend(),
  only: Collection[] | null = ["boosters"],
) =>
  runScrape({
    dataDir,
    source,
    http: null,
    images,
    only,
    allowDrop: false,
    fullRefresh: false,
    baseUrl: "https://helldivers.wiki.gg",
    userAgent: "helldivers2-api-scraper (+https://github.com/DionathaGoulart/Helldivers-api)",
    now: () => new Date("2026-09-17T21:07:00Z"),
    logger: silentLogger,
  });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "hd2-drill-"));
  dataDir = join(dir, "data");
  await cp(repoData, dataDir, { recursive: true });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("SCRAPER_DRILL", () => {
  it("passes targeted fresh requests through the drill source", async () => {
    let received: { fresh?: boolean } | undefined;
    const source: WikiSource = {
      offline: false,
      robotsTxt: async () => "",
      page: async (title, options) => {
        received = options;
        return {
          title,
          url: `https://helldivers.wiki.gg/wiki/${title}`,
          html: "<html>",
          fromCache: false,
          lastModified: null,
        };
      },
    };
    await new DrillSource(source, "count-drop").page("SA-7 Headfirst", { fresh: true });
    expect(received).toEqual({ fresh: true });
  });

  it("count-drop still targets the index after the Superstore preflight", async () => {
    const fixtures = new FixtureSource(FIXTURES_DIR);
    const source = new DrillSource(fixtures, "count-drop");
    const published = await readTree(join(dataDir, "v1"));
    const report = await run(source, fakeBackend(), ["boosters", "warbonds"]);
    expect(report.failure?.kind).toBe("count-drop");
    expect(await readTree(join(dataDir, "v1"))).toEqual(published);
  }, 15_000); // Parses two collections and validates the complete dataset on disk.

  it.each(["parser-broken", "count-drop", "robots-changed"] as const)(
    "%s fails the run and publishes nothing",
    async (kind) => {
      const published = await readTree(join(dataDir, "v1"));
      const report = await run(new DrillSource(new FixtureSource(FIXTURES_DIR), kind));
      expect(report.failure?.kind).toBe(kind);
      expect(report.changed).toBe(false);
      expect(await readTree(join(dataDir, "v1"))).toEqual(published);
    },
  );

  it("images fails when the bucket refuses the uploads", async () => {
    // The live data/ moves with the wiki and the fixtures do not (new boosters would trip
    // count-drop), so this drill starts from a dataset published from the fixtures.
    await rm(dataDir, { recursive: true, force: true });
    await mkdir(join(dataDir, "overrides"), { recursive: true });
    for (const file of INPUT_OVERRIDES) {
      await copyFile(join(repoData, "overrides", file), join(dataDir, "overrides", file));
    }
    const baseline = await run(new FixtureSource(FIXTURES_DIR), fakeBackend(), null);
    expect(baseline.failure).toBeNull();
    // The published manifest now holds every booster picture: a plain run uploads nothing,
    // so the drill has to get past the manifest to reach the refused PUT.
    const plain = await run(new FixtureSource(FIXTURES_DIR), fakeBackend());
    expect(plain.images?.reused).toBeGreaterThan(0);
    expect(plain.images?.uploaded).toBe(0);
    const published = await readTree(join(dataDir, "v1"));
    const report = await run(new FixtureSource(FIXTURES_DIR), drillBackend(fakeBackend()));
    expect(report.failure?.kind).toBe("images");
    expect(report.failure?.messages.join(" ")).toContain("drill: upload refused");
    expect(await readTree(join(dataDir, "v1"))).toEqual(published);
  }, 120_000); // A full fixture run, two dataset validations and a recoverable publication.

  it("blocked stops the client after three refusals in a row", async () => {
    const http = new HttpClient({
      baseUrl: "https://helldivers.wiki.gg",
      userAgent: "test",
      pacing: { delayMs: 0, jitterMs: 0, pauseEvery: 1_000, pauseMs: 0 },
      cache: null,
      fullRefresh: false,
      retryDelaysMs: [0, 0, 0],
      fetch: drillFetch(),
    });
    await expect(http.get("/wiki/Boosters")).rejects.toThrow(
      /blocked while fetching .*3 consecutive/,
    );
    expect(http.stats.requests).toBe(3);
  });
});
