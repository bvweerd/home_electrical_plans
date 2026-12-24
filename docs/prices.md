# Following the prices

`npm run prices` reads the product pages of the offers in `catalog/materials_se.yaml` at **Bauhaus** and **Byggmax**,
compares them with the catalogue and prints a report. It takes about a minute.

```bash
npm run prices                                         # report only
npm run prices -- --apply                              # write the changes into the catalogue
npm run prices -- --apply --accept brandvarnare-nexa   # and this one, held for review (a part of its url)
```

`--apply` changes only `price`, `ord` (the ordinary price during a sale) and `seen`. Look at the diff and accept the new
totals with `npm run snapshot -- --update`, in a commit of its own.

| In the report | Meaning |
|---|---|
| Changed | a step of at most 25 % in the ordinary price; written by `--apply` |
| To review | a larger step, or a first price: open the page, then `--accept`. It may be a pack instead of a piece |
| Another unit | the page of Byggmax says another unit than the offer; never written |
| Not read | the page is gone, moved, or is a list of products: look up a new link |
| Older than 90 days | offers of the other shops, to check by hand |

The report and the price of each day are kept in `prices/` (`report.md`, `history.jsonl`), on your computer only: the
repository is public and a copy of a shop's price history does not belong in it.

**Timber of other projects.** `tools/prices/watch.yaml` follows the Byggmax timber of timber_frame_construction and
Buildplans. A change is reported here; correct it in their catalogues by hand, `--apply` updates only the watch list.

## The shops

- One page at a time per shop, at most one every two seconds, only products in our lists, and only what `robots.txt`
  allows. A bot check or a refusal ends the run for that shop; it is not worked around.
- **Hornbach** and **Jula** refuse automatic reading (seen 2026-12-24): their prices stay handwork.
- **Kjell** can be read, but is not built in.
- The shops gave no permission. Keep it to our own list, about once a week.
- A shop that changes its pages shows up as "no price of one product on this page" (`tools/prices/page.mjs`).
