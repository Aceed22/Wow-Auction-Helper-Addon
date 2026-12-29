-- Records which recipes each character knows and works out what to show for them.
local addonName, ns = ...

ns.title = "WoW Auction Helper"

-- Some values are hidden from addons by the game; using one in a comparison raises an error.
local function Readable(value)
	if issecretvalue and issecretvalue(value) then return nil end
	return value
end

function ns.Money(copper)
	local sign = copper < 0 and "-" or ""
	copper = math.floor(math.abs(copper) + 0.5)
	local gold = math.floor(copper / 10000)
	local silver = math.floor(copper / 100) % 100
	if gold >= 1000 then return ("%s%dg"):format(sign, gold) end
	if gold > 0 then return ("%s%dg %02ds"):format(sign, gold, silver) end
	if silver > 0 then return ("%s%ds %02dc"):format(sign, silver, copper % 100) end
	return ("%s%dc"):format(sign, copper)
end

-- Characters ------------------------------------------------------------------

local character

local function StartCharacter()
	local id = Readable(UnitGUID("player"))
	if not id then return end
	local all = WowAuctionHelperDB.characters
	character = all[id] or { recipes = {} }
	all[id] = character
	character.name = Readable(UnitName("player")) or character.name or "This character"
	character.faction = Readable((UnitFactionGroup("player"))) or character.faction
	ns.playerID = id
end

function ns.Character() return character end

-- Reads the open profession. Each recipe is stored with its profession so that
-- dropping a profession can forget its recipes.
local function ScanProfession()
	local ui = C_TradeSkillUI
	if not character or not ui.IsTradeSkillReady() then return end
	-- Someone else's profession, opened from a chat link or the guild list.
	if ui.IsTradeSkillLinked() or ui.IsTradeSkillGuild() or ui.IsTradeSkillGuildMember() or ui.IsNPCCrafting() then return end
	local info = ui.GetBaseProfessionInfo()
	local profession = info and info.professionID or 0
	for _, recipeID in ipairs(ui.GetAllRecipeIDs() or {}) do
		local recipe = ui.GetRecipeInfo(recipeID)
		if recipe then
			character.recipes[recipeID] = recipe.learned and profession or nil
		end
	end
	ns.Refresh()
end

local PRIMARY = { [164] = true, [165] = true, [171] = true, [182] = true, [186] = true, [197] = true, [202] = true, [333] = true, [393] = true }

local function ForgetDroppedProfessions()
	if not character then return end
	local first, second = GetProfessions()
	-- The game reports none for a moment while it loads, which must not wipe the list.
	if not first and not second then return end
	local current = {}
	for _, index in pairs({ first or false, second or false }) do
		if index then current[select(7, GetProfessionInfo(index))] = true end
	end
	for recipeID, profession in pairs(character.recipes) do
		if PRIMARY[profession] and not current[profession] then character.recipes[recipeID] = nil end
	end
	ns.Refresh()
end

-- What to show ----------------------------------------------------------------

-- The recipes one character knows that have prices, best profit first, and how many had none.
function ns.CraftsFor(id, profitableOnly)
	local data, who = WowAuctionHelperData, WowAuctionHelperDB.characters[id]
	local list, unpriced = {}, 0
	if not data or not who then return list, unpriced end
	for recipeID in pairs(who.recipes) do
		local craft = data.crafts[recipeID]
		if craft then
			local keep = craft.makes * (1 - data.cut)
			local lost = ns.LostDeposits(craft)
			local row = {
				recipeID = recipeID,
				craft = craft,
				profit = craft.price * keep - craft.cost - lost,
				targetProfit = craft.sellAt * keep - craft.buyAt - lost,
				lost = lost,
				days = math.max(1, (craft.cooldown or 0) / 24), -- how long one craft uses up
				buyNow = craft.cost <= craft.buyAt,
				sellNow = craft.price >= craft.sellAt,
			}
			row.worthIt = row.profit > 0 or row.targetProfit > 0
			if row.worthIt or not profitableOnly then list[#list + 1] = row end
		else
			unpriced = unpriced + 1
		end
	end
	table.sort(list, function(a, b)
		local x, y = a.targetProfit / a.days, b.targetProfit / b.days
		if x ~= y then return x > y end
		return a.craft.name < b.craft.name
	end)
	return list, unpriced
end

-- Characters worth offering: those with recipes, or for the ledger and gold those with any record.
function ns.Characters(forHistory)
	local list = {}
	for id, who in pairs(WowAuctionHelperDB.characters) do
		local has = next(who.recipes)
		if forHistory then has = who.gold or who.ledger end
		if id == ns.playerID or has then list[#list + 1] = { id = id, name = who.name } end
	end
	table.sort(list, function(a, b)
		if a.name ~= b.name then return a.name < b.name end
		return a.id < b.id
	end)
	return list
end

-- Prices belong to one faction's auction house, so say so when it isn't this character's.
function ns.WrongHouse(id)
	local data, who = WowAuctionHelperData, WowAuctionHelperDB.characters[id]
	if not data or not who or not who.faction or data.faction == "neutral" then return false end
	return who.faction:lower() ~= data.faction
end

-- Events ----------------------------------------------------------------------

ns.Refresh = function() end -- replaced by Window.lua

local scanWaiting = false
local function ScanSoon()
	if scanWaiting then return end
	scanWaiting = true
	C_Timer.After(0.5, function()
		scanWaiting = false
		ScanProfession()
	end)
end

local handlers = {}

function handlers.ADDON_LOADED(name)
	if name ~= addonName then return end
	WowAuctionHelperDB = WowAuctionHelperDB or {}
	WowAuctionHelperDB.characters = WowAuctionHelperDB.characters or {}
end

handlers.PLAYER_LOGIN = StartCharacter
handlers.SKILL_LINES_CHANGED = ForgetDroppedProfessions
handlers.TRADE_SKILL_SHOW = ScanSoon
handlers.TRADE_SKILL_LIST_UPDATE = ScanSoon
handlers.TRADE_SKILL_DATA_SOURCE_CHANGED = ScanSoon

function handlers.NEW_RECIPE_LEARNED(recipeID)
	if not character then return end
	local info = C_TradeSkillUI.GetProfessionInfoByRecipeID(recipeID)
	character.recipes[recipeID] = info and (info.parentProfessionID or info.professionID) or 0
	ns.Refresh()
end

local frame = CreateFrame("Frame")
for event in pairs(handlers) do frame:RegisterEvent(event) end
frame:SetScript("OnEvent", function(_, event, ...) handlers[event](...) end)
