-- Loads the addon against a small stand-in for the game client and plays through a session.
local addonDir, dataFile = arg[1], arg[2]

-- Any method on a stand-in widget works; the few that matter remember their values.
local widgets = {}
local function Widget(kind, parent)
	local w = { kind = kind, parent = parent, scripts = {}, events = {}, shown = true }
	table.insert(widgets, w)
	return setmetatable(w, { __index = function(_, method)
		local special = {
			SetScript = function(self, name, fn) self.scripts[name] = fn end,
			RegisterEvent = function(self, event) self.events[event] = true end,
			RegisterUnitEvent = function(self, event) self.events[event] = true end,
			CreateFontString = function(self) return Widget("text", self) end,
			CreateTexture = function(self) return Widget("texture", self) end,
			SetShown = function(self, on) self.shown = on end,
			SetSize = function(self, width, height) self.width, self.height = width, height end,
			GetEffectiveScale = function() return 1 end,
			GetLeft = function() return 0 end,
			SetText = function(self, text) self.text = text end,
			Show = function(self) self.shown = true end,
			Hide = function(self) self.shown = false end,
			IsShown = function(self) return self.shown end,
			SetChecked = function(self, on) self.checked = on end,
			GetChecked = function(self) return self.checked end,
			SetEnabled = function(self, on) self.enabled = on end,
			AddLine = function(self, text) table.insert(self.lines, text) end,
			AddDoubleLine = function(self, left, right) table.insert(self.lines, left .. " | " .. right) end,
			SetOwner = function(self) self.lines = {} end,
		}
		return special[method] or (method:match("^[A-Z]") and function() end or nil)
	end })
end

CreateFrame = function(kind, _, parent) return Widget(kind, parent) end
UIParent, GameTooltip = Widget("Frame"), Widget("Tooltip")
UISpecialFrames, SlashCmdList = {}, {}
local timers = {}
C_Timer = { After = function(_, fn) table.insert(timers, fn) end }
local itemNames = { [13463] = "Dreamfoil", [13511] = "Flask" }
C_Item = {
	GetItemCount = function() return 7 end,
	GetItemNameByID = function(id) return itemNames[id] end,
	RequestLoadItemDataByID = function() end,
	DoesItemExist = function() return true end,
	GetItemID = function(location) return location.id end,
}
local vendorDeposit = nil
C_AuctionHouse = {
	CalculateCommodityDeposit = function(_, duration, quantity) return vendorDeposit and vendorDeposit * duration * quantity end,
	CalculateItemDeposit = function() return 777 end,
	PostCommodity = function() end,
	PostItem = function() end,
}
AUCTION_EXPIRED_MAIL_SUBJECT, AUCTION_REMOVED_MAIL_SUBJECT = "Auction expired: %s", "Auction cancelled: %s"
local clock = 1798441200 + 3 * 3600
GetServerTime = function() return clock end
UnitGUID = function() return "Player-1-A" end
UnitName = function() return "Aria" end
UnitFactionGroup = function() return "Alliance", "Alliance" end
local HIDDEN = {}
issecretvalue = function(value) return value == HIDDEN end

local linked, learned, professions = false, { [17636] = true, [999] = true, [1000] = false }, { 1, nil }
GetProfessions = function() return professions[1], professions[2] end
GetProfessionInfo = function(index) return "Name", 0, 300, 300, 0, 0, index == 1 and 171 or 164 end
C_TradeSkillUI = {
	IsTradeSkillReady = function() return true end,
	IsTradeSkillLinked = function() return linked end,
	IsTradeSkillGuild = function() return false end,
	IsTradeSkillGuildMember = function() return false end,
	IsNPCCrafting = function() return false end,
	GetBaseProfessionInfo = function() return { professionID = 171 } end,
	GetAllRecipeIDs = function() return { 17636, 999, 1000, 1001 } end,
	GetRecipeInfo = function(id) if learned[id] ~= nil then return { learned = learned[id] } end end,
	GetProfessionInfoByRecipeID = function() return { professionID = 171 } end,
}

local money, inbox = 1000000, {}
date = os.date
GetMoney = function() return money end
GetCursorPosition = function() return 510, 0 end
GetInboxNumItems = function() return #inbox, #inbox end
GetInboxHeaderInfo = function(i)
	local m = inbox[i]
	return nil, nil, "Auction House", m.subject or "", m.money or 0, 0, (m.expires - clock) / 86400, m.items, true, false, false, m.canReply
end
GetInboxInvoiceInfo = function(i)
	local m = inbox[i]
	return m.kind, m.name, m.who, m.bid, m.bid, m.deposit or 0, m.cut or 0, 0, 0, 0, m.count, true
end
GetInboxItem = function(i, slot)
	local m = inbox[i]
	if m.subject and slot == 1 then return m.name, 13511, nil, m.count end
end
TakeInboxMoney = function() end
hooksecurefunc = function(place, name, hook)
	if type(place) == "string" then place, name, hook = _G, place, name end
	local original = place[name]
	place[name] = function(...) original(...) hook(...) end
end

local ns = {}
for _, file in ipairs({ dataFile, addonDir .. "Core.lua", addonDir .. "Ledger.lua", addonDir .. "Deposits.lua", addonDir .. "Crafted.lua", addonDir .. "History.lua", addonDir .. "Results.lua", addonDir .. "Window.lua" }) do
	assert(loadfile(file))("WowAuctionHelper", ns)
end

local function Fire(event, ...)
	for _, w in ipairs(widgets) do
		if w.events[event] then w.scripts.OnEvent(w, event, ...) end
	end
	local due = timers
	timers = {}
	for _, fn in ipairs(due) do fn() end
end
local function Visible(w)
	while w do
		if not w.shown then return false end
		w = w.parent
	end
	return true
end
local function Shows(text)
	for _, w in ipairs(widgets) do
		if Visible(w) and type(w.text) == "string" and w.text:find(text, 1, true) then return true end
	end
	return false
end
local function Expect(ok, what) if not ok then error("failed: " .. what, 2) end end

local function Click(text)
	for _, w in ipairs(widgets) do
		if w.text == text and w.scripts.OnClick and Visible(w) then return w.scripts.OnClick(w) end
	end
	error("no button says " .. text, 2)
end

Fire("ADDON_LOADED", "SomethingElse")
Expect(WowAuctionHelperDB == nil, "ignores other addons")
Fire("ADDON_LOADED", "WowAuctionHelper")
Fire("PLAYER_LOGIN")
SlashCmdList.WOWAUCTIONHELPER()
Expect(Shows("Open each of your profession windows"), "says how to start")

Fire("TRADE_SKILL_SHOW")
local me = WowAuctionHelperDB.characters["Player-1-A"]
Expect(me.name == "Aria" and me.faction == "Alliance", "stores the character")
Expect(me.recipes[17636] == 171 and me.recipes[1000] == nil, "stores only learned recipes")
Expect(Shows('Flask of "Distilled" Wisdom'), "lists the known recipe")
Expect(Shows("Wait for 16g 00s") and Shows("Wait for 21g 00s"), "shows both targets")
Expect(Shows("3 hours ago"), "shows the age of prices")
Expect(Shows("1 more known recipes"), "counts recipes without prices")

for _, w in ipairs(widgets) do if w.row then w.scripts.OnEnter(w) end end
local tip = table.concat(GameTooltip.lines, "\n")
Expect(tip:find("Dream\\foil  7/20", 1, true) and tip:find("wait for 37s 00c", 1, true), "tooltip lists materials")

learned[1000], linked = true, true
Fire("TRADE_SKILL_LIST_UPDATE")
Expect(me.recipes[1000] == nil, "ignores someone else's profession")
Fire("NEW_RECIPE_LEARNED", 1000)
Expect(me.recipes[1000] == 171, "adds a newly learned recipe")

professions = {}
Fire("SKILL_LINES_CHANGED")
Expect(me.recipes[17636], "keeps recipes while the game is loading")
professions = { nil, 2 }
Fire("SKILL_LINES_CHANGED")
Expect(next(me.recipes) == nil, "forgets a dropped profession")

me.recipes[17636] = 171
WowAuctionHelperData.crafts[17636].cost = 150000
WowAuctionHelperData.crafts[17636].price = 220000
ns.Refresh()
Expect(Shows("Buy now, 15g 00s") and Shows("Now, 22g 00s"), "says when to act now")
me.faction = "Horde"
ns.Refresh()
Expect(Shows("other faction"), "warns about the wrong auction house")

WowAuctionHelperDB.characters.B = { name = "Bram", faction = "Alliance", recipes = {} }
Expect(#ns.Characters() == 1, "hides characters without recipes")
WowAuctionHelperDB.characters.B.recipes[17636] = 171
ns.Refresh()
Click("Aria")
Expect(Shows("Bram"), "switches character")

local prices = WowAuctionHelperData
WowAuctionHelperData = nil
ns.Refresh()
Expect(Shows("No prices yet"), "explains missing prices")

-- Ledger
local MONTH = 30 * 86400
local function Sale(price, arrived)
	return { kind = "seller", name = "Flask", who = "Buyer", bid = price, deposit = 100, cut = price * 0.05, money = price * 0.95 + 100, count = 1, expires = arrived + MONTH }
end
Click("Bram") -- back to the character playing
Click("Ledger")
Expect(Shows("Nothing recorded for this period"), "explains the empty ledger")
Expect(me.ledger == nil, "records nothing without mail")
local bought = { kind = "buyer", name = "Dreamfoil", who = "Seller", bid = 740000, count = 20, items = 1, expires = clock + MONTH }
local unloaded = { kind = "buyer", bid = 5, count = 1, items = 1, expires = clock + MONTH }
inbox = { bought, Sale(200000, clock), Sale(200000, clock), { kind = "seller_temp_invoice", name = "Flask", bid = 1, count = 1, expires = clock + MONTH }, { items = 1, expires = clock + MONTH }, unloaded }
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 3, "records auctions only, keeping identical sales apart")
unloaded.name = "Late"
Fire("NOTHING")
Expect(#me.ledger == 4 and me.ledger[4].name == "Late", "looks again for details that load late")
table.remove(inbox)
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 4, "counts each mail once")
Expect(Shows("Spent 74g 00s, earned 38g 00s"), "adds up both sides, without returned deposits")
Expect(Shows("Bought") and Shows("3g 70s") and Shows("+19g 00s"), "lists each trade")

-- The inbox is briefly empty when it opens, and the countdown can lag.
local full = inbox
inbox = {}
clock = clock + 600
Fire("MAIL_INBOX_UPDATE")
inbox = full
for _, m in ipairs(inbox) do m.expires = m.expires + 500 end
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 4, "recognises the same mail on a later visit")

-- Collect one sale, then an identical one arrives.
TakeInboxMoney(2)
table.remove(inbox, 2)
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 4, "collecting adds nothing")
clock = clock + 60
table.insert(inbox, Sale(200000, clock))
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 5, "counts an identical sale that arrives later")
bought.items, bought.expires = nil, clock + 3 * 86400
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 5, "ignores an emptied mail that now expires sooner")

-- Gold
Click("Gold")
Expect(Shows("No gold recorded yet"), "explains the empty graph")
Fire("PLAYER_ENTERING_WORLD")
Fire("PLAYER_MONEY")
Expect(#me.gold == 1, "stores an amount only when it changes")
money, clock = 1500000, clock + 2 * 86400
Fire("PLAYER_MONEY")
money, clock = 1200000, clock + 60
Fire("PLAYER_MONEY")
Expect(#me.gold == 2 and me.gold[2].copper == 1200000, "keeps the last amount of each hour")
Expect(Shows("120g 00s now, ") and Shows("+20g 00s"), "shows the amount and the change")
for _, w in ipairs(widgets) do
	if w.kind == "texture" and Visible(w) and w.width then
		Expect(w.width >= 0 and w.width <= 510 and w.height >= 0 and w.height <= 270, "draws inside the graph")
	end
	if w.kind == "Frame" and w.width == 510 then
		w.scripts.OnEnter(w)
		w.scripts.OnUpdate(w)
	end
end
Expect(GameTooltip.lines[1] == "120g 00s", "names the amount under the cursor")
WowAuctionHelperDB.characters.B.gold = { { t = clock - 86400, copper = 50000 } }
ns.Refresh()
Click("Aria")
Click("Bram")
Expect(Shows("All characters") and Shows("125g 00s now"), "adds characters together")
Click("Crafts")
Expect(Shows("Aria") and not Shows("125g"), "crafts go back to one character")

for i = 1, 48 do table.insert(me.gold, i, { t = clock - 200 * 86400 + i * 3600, copper = i }) end
Fire("PLAYER_ENTERING_WORLD")
Expect(#me.gold <= 6, "thins out old gold records")
money, clock = 0, clock + 90000
Click("Gold")
WowAuctionHelperDB.characters.B = nil
me.gold = nil
Fire("PLAYER_MONEY")
Expect(Shows("0c now, no change"), "draws a character with no gold")

-- Deposits
WowAuctionHelperData = prices
local flask = prices.crafts[17636]
flask.failed, flask.price, flask.cost = 2, 200000, 100000
me.recipes, me.ledger, me.mail, me.crafts, inbox = { [17636] = 171 }, {}, {}, nil, {}
Click("Crafts")
Fire("AUCTION_HOUSE_SHOW")
Expect(WowAuctionHelperDB.deposits == nil, "keeps no deposit while the item loads")
vendorDeposit = 500
Fire("NOTHING") -- the retry
Expect(ns.Deposit(13511) == 1000, "reads the deposit for 24 hours")
Expect(ns.CraftsFor(ns.playerID)[1].profit == 200000 * 0.95 - 100000 - 2000, "takes off deposits likely to be lost")
C_AuctionHouse.PostCommodity({ id = 13511 }, 3, 10, 200000)
Expect(ns.Deposit(13511) == 1500 and WowAuctionHelperDB.duration == 3, "remembers the deposit paid")
C_AuctionHouse.PostItem({ id = 4 }, 1, 1, nil, 5)
Expect(ns.Deposit(4) == 777, "remembers the deposit for gear")
flask.cooldown = 95
ns.Refresh()
Expect(Shows("(95h)"), "shows a long cooldown")

-- Results
Click("Results")
Expect(Shows("No crafts recorded"), "explains empty results")
local function Craft(spell) Fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", spell) end
inbox = { { kind = "buyer", name = "Dreamfoil", bid = 30000, count = 30, items = 1, expires = clock + MONTH } }
Fire("MAIL_INBOX_UPDATE") -- 30 at 10s each; a craft takes 20
clock = clock + 60
Craft(17636)
Craft(17636)
Craft(12345)
Craft(HIDDEN)
Expect(#me.crafts == 1 and me.crafts[1].count == 2, "keeps a run of crafts together")
Expect(Shows("Not sold yet"), "lists crafts before they sell")
clock = clock + 60
local function Expired(subject, canReply) return { subject = subject, name = "Flask", count = 1, items = 1, canReply = canReply, expires = clock + MONTH } end
inbox = { Expired("Auction expired: Flask"), Expired("Auction expired: Flask", true), Expired("Hello") }
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 2 and me.ledger[2].total == 1500, "records the deposit an expired auction lost")
C_AuctionHouse.PostCommodity({ id = 13511 }, 1, 1, 200000)
Fire("MAIL_INBOX_UPDATE")
Expect(#me.ledger == 2, "counts it once even when the deposit changes")
WowAuctionHelperDB.characters.B = { name = "Bram", recipes = {}, ledger = {
	{ t = clock - 9999, kind = "sale", name = "Flask", count = 1, total = 1, cut = 0 }, -- before any craft
	{ t = clock, kind = "sale", name = "Flask", count = 1, total = 240000, cut = 12000 },
} }
ns.Refresh()
local list, total = ns.ResultsFor(ns.playerID, 0)
local row = list[1]
Expect(#list == 1 and row.made == 2 and row.sold == 1 and row.crafts == 1, "matches a sale on another character")
Expect(row.predicted == 200000 * 0.95 - 100000 - 3000, "keeps the prediction made when crafting")
-- Two crafts used 30 bought at 10s, 10 at the going rate, and 2 vials at theirs.
local materials = (30000 + 10 * 3801 + 2 * 489) / 2
Expect(row.actual == 228000 - materials - 1500 and total.actual == row.actual, "works out the real profit")
Expect(Shows("+" .. ns.Money(row.actual - row.predicted)), "shows the difference")
for _, w in ipairs(widgets) do if w.row and Visible(w) then w.scripts.OnEnter(w) end end
Expect(table.concat(GameTooltip.lines, "\n"):find("Received | 19g 00s, 22g 80s", 1, true), "tooltip compares each part")
Expect(#ns.ResultsFor("B", 0) == 0, "shows results on the character that crafted")
Click("Ledger")
Expect(Shows("Unsold") and Shows("lost 15s 00c in deposits"), "shows lost deposits in the ledger")

UnitGUID = function() return HIDDEN end
Fire("PLAYER_LOGIN") -- a hidden id must not raise an error
