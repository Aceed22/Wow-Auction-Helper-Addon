-- Loads the addon against a small stand-in for the game client and plays through a session.
local addonDir, dataFile = arg[1], arg[2]

-- Any method on a stand-in widget works; the few that matter remember their values.
local widgets = {}
local function Widget(kind)
	local w = { kind = kind, scripts = {}, events = {}, shown = true }
	table.insert(widgets, w)
	return setmetatable(w, { __index = function(_, method)
		local special = {
			SetScript = function(self, name, fn) self.scripts[name] = fn end,
			RegisterEvent = function(self, event) self.events[event] = true end,
			CreateFontString = function() return Widget("text") end,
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

CreateFrame = function(kind) return Widget(kind) end
UIParent, GameTooltip = Widget("Frame"), Widget("Tooltip")
UISpecialFrames, SlashCmdList = {}, {}
local timers = {}
C_Timer = { After = function(_, fn) table.insert(timers, fn) end }
C_Item = { GetItemCount = function() return 7 end }
GetServerTime = function() return 1798441200 + 3 * 3600 end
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

local ns = {}
for _, file in ipairs({ dataFile, addonDir .. "Core.lua", addonDir .. "Window.lua" }) do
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
local function Shows(text)
	for _, w in ipairs(widgets) do
		if w.shown and type(w.text) == "string" and w.text:find(text, 1, true) then return true end
	end
	return false
end
local function Expect(ok, what) if not ok then error("failed: " .. what, 2) end end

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
for _, w in ipairs(widgets) do if w.text == "Aria" then w.scripts.OnClick(w) end end
Expect(Shows("Bram"), "switches character")

WowAuctionHelperData = nil
ns.Refresh()
Expect(Shows("No prices yet"), "explains missing prices")

UnitGUID = function() return HIDDEN end
Fire("PLAYER_LOGIN") -- a hidden id must not raise an error
