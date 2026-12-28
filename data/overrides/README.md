# Overrides

Hand-maintained inputs of `pnpm scrape` (plus the generated id lock). Every file is
validated when the scraper starts.

Known `event` source labels also accept a trailing four-digit year, with or without
parentheses: `Liberty Day 2186`, `Liberty Day 2187` and `Liberty Day (2187)` all use
the existing `Liberty Day` mapping. Warbond links, exact source mappings and warbond
aliases take precedence. This fallback does not apply to other source types,
unknown event names, partial matches or malformed years.

A `Source` cell that links the `Campaigns` page (`/wiki/Campaigns#Serene_Guardian`)
is an `event`, whatever the wiki writes as its label: `Blazing Electorate`,
`Serene Guardian Campaign`. Campaign and Major Order rewards therefore need no
mapping, and a new campaign never fails the run. Warbond links, exact source
mappings and warbond aliases still take precedence, and a label that links any
other page — or nothing — keeps failing closed.

For future source failures, inspect `.reports/run.json` in the Actions artifact
and reproduce the exact wiki label in a regression test. Formatting changes to a
known event should reuse its base mapping; a genuinely new source needs an explicit
mapping below. Keep unknown sources rejected rather than defaulting them to `other`.
Run the affected tests and full suite before a controlled online verification;
the original failed run may have stopped before reaching other changed pages.

| File | Shape | Purpose |
| --- | --- | --- |
| `ids.lock.json` | `{ <collection>: { <wiki title, or Title#Anchor for index-only rows>: <id> } }` | Written by the scraper on publish. Weapon patterns have neither a page nor a row anchor and are keyed `Cosmetics#Patterns/<name>`. Published ids never change, even when the wiki renames a page. Do not edit by hand unless an id must be re-pointed. |
| `warbond-aliases.json` | `{ <label as written on the wiki>: <warbond id> }` | Warbond names that do not match their page title, e.g. `Helldivers Mobilize!`, or labels whose link goes through a redirect (`Righteous Revenants` → `Helldivers 2 x Killzone Legendary Warbond` on the Cosmetics titles table). Curly apostrophes and trailing page markers (`P1`) are normalized before lookup. An alias wins over the link, and its labels become aliases of the warbond. A label with neither an alias nor a warbond link fails the run; a warbond id the warbonds collection lacks fails integrity. |
| `source-labels.json` | `{ <source label>: <source type> }` | Non-warbond acquisition labels (`Starter Equipment` → `default`, `Liberty Day` → `event`, campaign and Major Order rewards such as `Census Thunder`, `Void Piercer` or `Social Media MO` → `event`, account gifts such as `Anniversary Gift` → `event`, `Downloadable Content` → `edition`, ship departments → `requisition`, `N/A` → `other`, `Minor Places of Interest` → `other`). Civilian weapons have no Source row and take the first Procurement link whose label is mapped here. Matched after the same normalization as warbond aliases. An unknown label fails the run, forcing a mapping, unless its cell links the `Campaigns` page (then `event`). Mission stratagems have no source label at all and always get `other`. |
| `trait-aliases.json` | `{ <heading id on the Equipment Traits page>: <weapon trait id> }` | Misspelled trait headings. The wiki sometimes tables a new item under a typo (`Anti Tank`, `One-Handed`, `Heavy Armour Penetrating`, `Heavy Armor Pentrating`) and links the item page to that heading. An aliased table is no trait of its own: item-page links to it resolve to the named trait, its rows count for that trait in the rule 7 check, and it is left out of the index coverage count. Without an alias, the typo collides with the real trait id and fails the run (`slugifies to "anti-tank", already locked to …`). A trait id the collection lacks fails the run. Remove an entry once the wiki fixes the heading. |
| `armor-sets.json` | `{ <armor set id>: { "capeId": <cape id> \| null, "evidence": <why> } }` | Capes the scraper cannot prove belong to a set (rule 6). Without an entry, a set takes the cape of the Superstore tab or warbond page that offers exactly its armor and one cape, else none. An entry wins over that evidence: a cape id links it with `capeLink.method` `override` and this `evidence`; `null` removes a wrong link. An id that is not an armor set, or a cape that does not exist, fails the run. Empty on purpose until a set needs it. |
