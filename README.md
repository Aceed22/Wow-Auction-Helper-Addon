# WoW Auction Helper

A desktop app for World of Warcraft: Forever that shows what auction items cost over time, which crafts make money, and how patches moved prices.

- **Crafts:** for the recipes your characters know, when to buy the materials, when to sell the result, and the profit now and at those prices.
- **Materials:** which materials are cheap or expensive compared with the last 14 days.
- **Item pages:** price history with patch dates marked, and the full material cost.
- **Patch notes:** which prices a new patch is likely to move and what to do about it, with a desktop notification while the app is running. Below that, Blizzard's past hotfixes that mention items, with the price change around each one.
- **Watchlist:** the items you care about in one place.
- **Price alerts:** a notification when a material drops to its buy price or a craft reaches its sell price.
- **In-game addon:** the same buy and sell advice inside the game, for each character's own recipes, plus a shopping list for what you plan to craft, a ledger of your auction purchases and sales, a graph of your gold, and what each craft really earned.

## Run it

Install [Node.js](https://nodejs.org) 22 or newer, then in this folder:

```
npm install
npm start
```

Every push also builds a Windows installer. Open the latest run under Actions and download `windows-installer`. It isn't code-signed, so Windows will warn you before it runs.

## The in-game addon

Open **In-game addon** in the app and press **Install addon**. Restart the game, then on each character open every profession window once so the addon can read your recipes. Type `/wah` to open it.

Addons can't go online, so the app writes prices into the addon's folder and the addon saves your recipes for the app. Both happen on `/reload` or when you log out: type `/reload` to see newer prices, or to make new recipes appear in the app.

The **Shopping** tab adds up the materials for what you plan to craft. On the Crafts tab, click a recipe to add one, right-click to take one off, and hold Shift for five; you can also type a number on the Shopping tab. It takes off what is in your bags, bank and mailbox, and shows how many are left to buy and the most to pay for each, which is the same buy target as everywhere else. Each craft you make comes off the list. Materials you buy are counted straight away for stackable goods; anything else is counted once you open your mailbox.

The **Ledger** tab lists what you bought and sold, read from your auction mail. An auction is added when you open a mailbox with its mail in it, so open your mail with the addon on before collecting. A sale is added when its gold arrives, not at the "sale pending" mail. Expired and cancelled auctions show the deposit you lost.

The **Results** tab compares what your crafts earned with what the app predicted at the moment you made them.

- It covers crafts made with the addon on and prices loaded. Making something records its prediction.
- Sales are matched to crafts by item name, oldest craft first, across all your characters, so selling on another character works. If you also sell that item from another source, those sales are counted too.
- Materials cost what you paid at the auction house, oldest purchase first. Any you didn't buy there count at their price when you crafted.
- Only the part you have sold is compared.

The **Gold** tab graphs each character's gold, or all of them together, from the first login with the addon on. It keeps one amount per hour, and one per day after 90 days.

All three can only cover the time since the addon was installed, because the game keeps no history to read. Deleting the addon's file in `WTF/Account/.../SavedVariables` deletes them.

Enchants and items that can't be sold have no price, so they aren't listed.

## Price alerts

The **Alerts** screen shows what is at its target now and lets you choose what to be told about: items on your watchlist, and recipes your characters know along with their main materials.

- By default a recipe must make at least 1 gold at its targets, and sell at least 5 a day. Watched items always count.
- The app checks every 15 minutes, though the prices only change about once an hour. Alerts found together share one notification.
- A price is announced once. It can be announced again after moving 5% away from its target, or after a day off it.
- Items a patch has just affected stay quiet until they have five days of new prices. Prices more than three hours old don't trigger alerts.
- Closing the window leaves the app checking from its icon near the clock. Quit from that icon, or turn this off on the Alerts screen. On a Mac, use Quit as usual.

## How the numbers work

- **Prices** come from [Umbral Market](https://umbralmarket.com/forever), which reads Blizzard's auction API about once an hour. No Blizzard key is needed. Their terms require the "Data by Umbral Market" link to stay visible.
- **Price** is the feed's market value for one unit, not the single cheapest listing.
- **Usual** is the middle daily price over the last 14 days. If a patch affected the item in that time, only days after the patch count.
- **Low / High** means the price is at least 5% away from usual and beyond at least 80% of those days.
- **Buy at or below / Sell at or above** are prices reached on about a quarter of those same days: good, but common enough to be worth waiting for. The Crafts screen shows how often such targets were reached within a week in your auction house.
- **Sold per day** is an estimate. Blizzard doesn't publish sales.
- **Profit** takes off the auction house cut (5%, or 15% at Blackwater). It leaves out recipes whose materials aren't listed.
- **Deposits** come back when an item sells, so profit takes off only those you are likely to lose first, from the share of listings that sell across the region. Without that figure, half are assumed to sell. The addon reads each deposit from the game when you visit an auction house, for the recipes your characters know, at the length you last listed for (24 hours until then). Until it has, no deposit is taken off. Gear may only get one after you list it.
- **Cooldowns** over a day spread a craft's profit over the days it takes, for ordering the list. Mooncloth (95 hours) and the transmutes come from a fixed list in `src/core/crafts.js`, because the price feed doesn't have them. Transmutes may share one cooldown, which the order doesn't account for.
- **Patch changes** compare three days after with three days before. They show timing, not proof of cause.
- **Patch warnings** are read from the wording of Blizzard's notes and shown for five days. A price is expected to fall when an item gets cheaper to make or easier to get, or when at least half its material cost does. It may rise when an item needs more materials or becomes harder to get. Materials that recipes now need less of get no warning: after the December 11 flask change, Dreamfoil went up for days because more flasks were made. The Patch notes screen shows how often past warnings would have been right, but only a few patches have changed recipes or gathering, so treat that as an early sign.

The app keeps only the latest download of each house in its data folder and replaces it on every update.

## Where patch notes come from

The app reads Blizzard's Forever hotfix page, and looks on the World of Warcraft news page for newer Forever hotfix or update notes. Changes Blizzard makes without posting notes, and test realm changes, aren't covered. To read a different page first, set `patchUrl` in `settings.json` in the app's data folder (`%APPDATA%\WoW Auction Helper` on Windows).

## Development

`npm test` runs the tests. `npm run check:live` loads a real auction house and prints a summary, which is the quickest way to see whether the price feed has changed.

The addon is in `addon/WowAuctionHelper`. Its test plays a session against a stand-in for the game client and needs `lua5.1`; without it that test is skipped.

`src/core` holds the calculations, `src/main` downloads and saves data, and `src/ui` is the window.
