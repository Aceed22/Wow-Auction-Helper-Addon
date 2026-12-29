-- The window and its Crafts tab: one row per known recipe, with when to buy and when to sell.
local _, ns = ...

local WIDTH, ROW = 640, 24
local GREEN, GREY, RED = "|cff40c040", "|cff9d9d9d", "|cffff6060"
local COLUMNS = {
	{ title = "Craft", x = 8, width = 190, align = "LEFT" },
	{ title = "Buy all materials", x = 204, width = 135, align = "LEFT" },
	{ title = "Sell each", x = 345, width = 110, align = "LEFT" },
	{ title = "Profit now", x = 455, width = 65, align = "RIGHT" },
	{ title = "At targets", x = 525, width = 65, align = "RIGHT" },
}

local window, shownID
local profitableOnly = true
local rows = {}
local tab = 1 -- 1 is Crafts, the rest are ns.history
local RANGES = { { "Last 7 days", 7 }, { "Last 30 days", 30 }, { "All time" } }
local range = 2

ns.NO_PRICES = "No prices yet. Open the WoW Auction Helper desktop app, let it update, then type /reload."
ns.WRONG_HOUSE = RED .. "These prices are for the other faction. Change the auction house in the desktop app.|r"

function ns.Text(parent, font, column, y)
	local text = parent:CreateFontString(nil, "OVERLAY", font)
	text:SetPoint("TOPLEFT", column.x, y)
	text:SetWidth(column.width)
	text:SetJustifyH(column.align)
	text:SetWordWrap(false)
	return text
end

local function ProfitText(copper)
	return (copper > 0 and GREEN or RED) .. ns.Money(copper) .. "|r"
end

local function ShowTooltip(button)
	local row, data = button.row, WowAuctionHelperData
	local craft = row.craft
	GameTooltip:SetOwner(button, "ANCHOR_RIGHT")
	GameTooltip:AddLine(craft.name)
	GameTooltip:AddLine("Materials (you have / needed)", 1, 1, 1)
	for _, material in ipairs(craft.materials) do
		local have = C_Item.GetItemCount(material.id, true)
		local left = ("%s  %d/%d"):format(data.names[material.id], have, material.count)
		local right = ns.Money(material.price) .. " each"
		if material.buyAt and material.price <= material.buyAt then
			right = GREEN .. right .. ", buy now|r"
		elseif material.buyAt then
			right = right .. GREY .. ", wait for " .. ns.Money(material.buyAt) .. "|r"
		end
		GameTooltip:AddDoubleLine(left, right, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9)
	end
	GameTooltip:AddLine(" ")
	GameTooltip:AddDoubleLine("All materials now", ns.Money(craft.cost), 0.9, 0.9, 0.9, 1, 1, 1)
	GameTooltip:AddDoubleLine("Buy at or below", ns.Money(craft.buyAt), 0.9, 0.9, 0.9, 1, 1, 1)
	GameTooltip:AddDoubleLine("Selling for now", ns.Money(craft.price) .. " each", 0.9, 0.9, 0.9, 1, 1, 1)
	GameTooltip:AddDoubleLine("Sell at or above", ns.Money(craft.sellAt) .. " each", 0.9, 0.9, 0.9, 1, 1, 1)
	if craft.makes > 1 then GameTooltip:AddDoubleLine("Makes", craft.makes, 0.9, 0.9, 0.9, 1, 1, 1) end
	if row.lost > 0 then
		GameTooltip:AddDoubleLine("Deposits likely lost before it sells", ns.Money(row.lost), 0.9, 0.9, 0.9, 1, 1, 1)
	elseif not ns.Deposit(craft.product) then
		GameTooltip:AddLine(GREY .. "Deposit not known yet. Visit an auction house.|r")
	end
	if craft.cooldown then
		local wait = craft.cooldown < 1 and ("%d minutes"):format(craft.cooldown * 60 + 0.5) or craft.cooldown == 1 and "1 hour" or ("%d hours"):format(craft.cooldown)
		GameTooltip:AddDoubleLine("Cooldown", wait, 0.9, 0.9, 0.9, 1, 1, 1)
		if row.days > 1 then GameTooltip:AddDoubleLine("Profit per day, at targets", ns.Money(row.targetProfit / row.days), 0.9, 0.9, 0.9, 1, 1, 1) end
	end
	GameTooltip:AddDoubleLine("Sold per day (estimate)", craft.sold, 0.9, 0.9, 0.9, 1, 1, 1)
	local planned = ns.Planned(shownID, row.recipeID)
	GameTooltip:AddLine(" ")
	if planned > 0 then GameTooltip:AddDoubleLine("On your shopping list", planned, 0.9, 0.9, 0.9, 1, 1, 1) end
	GameTooltip:AddLine("Click to add one to your shopping list, right-click to take one off. Hold Shift for five.", 0.25, 0.75, 0.25, true)
	GameTooltip:Show()
end

local function ChangePlan(button, mouse)
	local id = button.row.recipeID
	local change = (mouse == "RightButton" and -1 or 1) * (IsShiftKeyDown() and 5 or 1)
	ns.SetPlanned(shownID, id, ns.Planned(shownID, id) + change)
	ShowTooltip(button)
end

local function CreateRow(index)
	local button = CreateFrame("Button", nil, window.content)
	button:SetSize(WIDTH - 50, ROW)
	button:SetPoint("TOPLEFT", 0, -(index - 1) * ROW)
	button:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
	button.cells = {}
	for i, column in ipairs(COLUMNS) do button.cells[i] = ns.Text(button, "GameFontHighlightSmall", column, -6) end
	button:RegisterForClicks("LeftButtonUp", "RightButtonUp")
	button:SetScript("OnClick", ChangePlan)
	button:SetScript("OnEnter", ShowTooltip)
	button:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return button
end

local function FillRow(button, row)
	local craft = row.craft
	button.row = row
	local planned = ns.Planned(shownID, row.recipeID)
	local name = row.days > 1 and ("%s %s(%dh)|r"):format(craft.name, GREY, craft.cooldown) or craft.name
	button.cells[1]:SetText(planned > 0 and ("%s%d x|r %s"):format(GREEN, planned, name) or name)
	if row.worthIt then
		button.cells[2]:SetText(row.buyNow and GREEN .. "Buy now, " .. ns.Money(craft.cost) .. "|r" or "Wait for " .. ns.Money(craft.buyAt))
	else
		button.cells[2]:SetText(GREY .. "Not worth crafting|r")
	end
	button.cells[3]:SetText(row.sellNow and GREEN .. "Now, " .. ns.Money(craft.price) .. "|r" or "Wait for " .. ns.Money(craft.sellAt))
	button.cells[4]:SetText(ProfitText(row.profit))
	button.cells[5]:SetText(ProfitText(row.targetProfit))
end

local function Age(seconds)
	local hours = math.floor(math.max(0, seconds) / 3600)
	if hours < 1 then return "less than an hour ago" end
	if hours == 1 then return "an hour ago" end
	if hours < 48 then return hours .. " hours ago" end
	return math.floor(hours / 24) .. " days ago"
end

function ns.PriceNote()
	local data = WowAuctionHelperData
	return ("%s prices from %s. Type /reload to load newer ones. Data by Umbral Market, umbralmarket.com/forever"):format(data.house, Age(GetServerTime() - data.updated))
end

local function Message(list, unpriced)
	if not WowAuctionHelperData then
		return ns.NO_PRICES
	end
	local who = WowAuctionHelperDB.characters[shownID]
	if not who or not next(who.recipes) then
		return "Open each of your profession windows once so your recipes can be read."
	end
	if #list == 0 then
		return unpriced > 0 and not profitableOnly and "None of your recipes make something with a price here."
			or "None of your recipes make a profit right now. Untick \"Only worth crafting\" to see them all."
	end
end

local function RefreshCrafts()
	local list, unpriced = ns.CraftsFor(shownID, profitableOnly)
	for i, row in ipairs(list) do
		rows[i] = rows[i] or CreateRow(i)
		FillRow(rows[i], row)
		rows[i]:Show()
	end
	for i = #list + 1, #rows do rows[i]:Hide() end
	window.content:SetHeight(math.max(1, #list * ROW))
	local data = WowAuctionHelperData
	local footer = {}
	if data then
		footer[1] = ns.PriceNote()
		if ns.WrongHouse(shownID) then
			footer[#footer + 1] = ns.WRONG_HOUSE
		elseif unpriced > 0 then
			footer[#footer + 1] = GREY .. unpriced .. " more known recipes have no price here, such as enchants and items that can't be sold.|r"
		end
	end
	return Message(list, unpriced), table.concat(footer, "\n")
end

-- Whether the open tab shows the past (Results, Ledger, Gold) and so has a time range.
local function ShowsHistory() return tab > 1 and not ns.history[tab - 1].current end

-- The characters the button steps through. Those can also show everyone together.
local function Choices()
	local history = ShowsHistory()
	local list = ns.Characters(history)
	if history and #list > 1 then list[#list + 1] = { id = ns.ALL, name = "All characters" } end
	return list
end

local function Refresh()
	if not window or not window:IsShown() then return end
	local choices, chosen = Choices(), nil
	for _, who in ipairs(choices) do
		if who.id == shownID then chosen = who end
	end
	if not chosen then
		for _, who in ipairs(choices) do
			if who.id == ns.playerID then chosen = who end
		end
		chosen = chosen or choices[1]
		shownID = chosen and chosen.id
	end
	window.character:SetText(chosen and chosen.name or "No character")
	window.character:SetEnabled(#choices > 1)
	for i, pane in ipairs(window.panes) do
		pane:SetShown(i == tab)
		window.tabs[i]:SetEnabled(i ~= tab)
	end
	window.range:SetShown(ShowsHistory())
	window.range:SetText(RANGES[range][1])

	local message, footer
	if tab == 1 then
		message, footer = RefreshCrafts()
	else
		local days = RANGES[range][2]
		message, footer = ns.history[tab - 1].Refresh(shownID, days and GetServerTime() - days * 86400 or 0)
	end
	window.message:SetText(message or "")
	window.footer:SetText(footer)
end
ns.Refresh = Refresh

local function NextCharacter()
	local list = Choices()
	for i, who in ipairs(list) do
		if who.id == shownID then
			shownID = list[i % #list + 1].id
			break
		end
	end
	Refresh()
end

-- A scrolling area between the column titles and the footer. Returns the frame to put rows in.
function ns.ScrollList(pane, top)
	local scroll = CreateFrame("ScrollFrame", nil, pane, "UIPanelScrollFrameTemplate")
	scroll:SetPoint("TOPLEFT", 12, top or -78)
	scroll:SetPoint("BOTTOMRIGHT", -34, 44)
	local content = CreateFrame("Frame", nil, scroll)
	content:SetSize(WIDTH - 50, 1)
	scroll:SetScrollChild(content)
	return content
end

local function CreateTabs()
	window.panes, window.tabs = {}, {}
	local names = { "Crafts" }
	for _, view in ipairs(ns.history) do names[#names + 1] = view.name end
	for i, name in ipairs(names) do
		local pane = CreateFrame("Frame", nil, window)
		pane:SetAllPoints()
		window.panes[i] = pane
		local button = CreateFrame("Button", nil, window, "UIPanelButtonTemplate")
		button:SetSize(64, 22)
		button:SetPoint("TOPRIGHT", -14 - (#names - i) * 65, -32)
		button:SetText(name)
		button:SetScript("OnClick", function()
			tab = i
			Refresh()
		end)
		window.tabs[i] = button
		if i > 1 then ns.history[i - 1].Create(pane) end
	end
	window.range = CreateFrame("Button", nil, window, "UIPanelButtonTemplate")
	window.range:SetSize(110, 22)
	window.range:SetPoint("TOPLEFT", 150, -32)
	window.range:SetScript("OnClick", function()
		range = range % #RANGES + 1
		Refresh()
	end)
end

local function CreateWindow()
	window = CreateFrame("Frame", "WowAuctionHelperWindow", UIParent, "BasicFrameTemplateWithInset")
	window:SetSize(WIDTH, 460)
	window:SetPoint("CENTER")
	window:SetFrameStrata("HIGH")
	window:SetMovable(true)
	window:SetClampedToScreen(true)
	window:EnableMouse(true)
	window:RegisterForDrag("LeftButton")
	window:SetScript("OnDragStart", window.StartMoving)
	window:SetScript("OnDragStop", window.StopMovingOrSizing)
	window:Hide()
	table.insert(UISpecialFrames, "WowAuctionHelperWindow") -- closes with Escape

	local title = window:CreateFontString(nil, "OVERLAY", "GameFontNormal")
	title:SetPoint("TOP", 0, -5)
	title:SetText(ns.title)

	window.character = CreateFrame("Button", nil, window, "UIPanelButtonTemplate")
	window.character:SetSize(130, 22)
	window.character:SetPoint("TOPLEFT", 14, -32)
	window.character:SetScript("OnClick", NextCharacter)

	CreateTabs()
	local crafts = window.panes[1]
	local check = CreateFrame("CheckButton", nil, crafts, "UICheckButtonTemplate")
	check:SetSize(24, 24)
	check:SetPoint("TOPLEFT", 156, -31)
	check:SetChecked(profitableOnly)
	check:SetScript("OnClick", function(self)
		profitableOnly = self:GetChecked() and true or false
		Refresh()
	end)
	local label = crafts:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
	label:SetPoint("LEFT", check, "RIGHT", 2, 0)
	label:SetText("Only worth crafting")

	local head = CreateFrame("Frame", nil, crafts)
	head:SetPoint("TOPLEFT", 12, -58)
	head:SetSize(WIDTH - 50, 18)
	for _, column in ipairs(COLUMNS) do ns.Text(head, "GameFontNormalSmall", column, -2):SetText(column.title) end

	window.content = ns.ScrollList(crafts)

	window.message = window:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
	window.message:SetPoint("CENTER", 0, 10)
	window.message:SetWidth(420)

	window.footer = window:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
	window.footer:SetPoint("BOTTOMLEFT", 14, 12)
	window.footer:SetWidth(WIDTH - 28)
	window.footer:SetJustifyH("LEFT")
end

function WowAuctionHelper_Toggle()
	if not window then CreateWindow() end
	if window:IsShown() then
		window:Hide()
		return
	end
	shownID = ns.playerID or (ns.Characters()[1] or {}).id
	window:Show()
	Refresh()
end

SLASH_WOWAUCTIONHELPER1 = "/wah"
SlashCmdList.WOWAUCTIONHELPER = WowAuctionHelper_Toggle
