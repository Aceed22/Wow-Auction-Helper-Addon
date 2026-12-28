# WoW Auction Helper

A desktop app for World of Warcraft: Forever that shows what auction items cost over time, which crafts make money, and how patches moved prices.

- **Crafts:** profit per craft now and at usual prices, with a suggestion such as "Buy materials now" or "Wait to sell".
- **Materials:** which materials are cheap or expensive compared with the last 14 days.
- **Item pages:** price history with patch dates marked, the cheapest day of the week, and the full material cost.
- **Patch notes:** Blizzard's hotfixes that mention items, with the price change around each one.
- **Watchlist:** the items you care about in one place.

## Run it

Install [Node.js](https://nodejs.org) 22 or newer, then in this folder:

```
npm install
npm start
```

Every push also builds a Windows installer. Open the latest run under Actions and download `windows-installer`. It isn't code-signed, so Windows will warn you before it runs.

## How the numbers work

- **Prices** come from [Umbral Market](https://umbralmarket.com/forever), which reads Blizzard's auction API about once an hour. No Blizzard key is needed. Their terms require the "Data by Umbral Market" link to stay visible.
- **Price** is the feed's market value for one unit, not the single cheapest listing.
- **Usual** is the middle daily price over the last 14 days. If a patch affected the item in that time, only days after the patch count.
- **Low / High** means the price is at least 5% away from usual and beyond at least 80% of those days.
- **Sold per day** is an estimate. Blizzard doesn't publish sales.
- **Profit** takes off the auction house cut (5%, or 15% at Blackwater). It leaves out deposits, crafting cooldowns and recipes whose materials aren't listed.
- **Patch changes** compare three days after with three days before. They show timing, not proof of cause.

The app keeps only the latest download of each house in its data folder and replaces it on every update.

## Patch notes address

Hotfixes are read from one Blizzard news page. If Blizzard starts a new page, set `patchUrl` in `settings.json` in the app's data folder (`%APPDATA%\WoW Auction Helper` on Windows).

## Development

`npm test` runs the tests. `npm run check:live` loads a real auction house and prints a summary, which is the quickest way to see whether the price feed has changed.

`src/core` holds the calculations, `src/main` downloads and saves data, and `src/ui` is the window.
