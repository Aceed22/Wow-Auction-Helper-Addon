-- The window: one row per known recipe, with when to buy and when to sell.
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

local function Text(parent, font, column, y)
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
	GameTooltip:AddDoubleLine("Sold per day (estimate)", craft.sold, 0.9, 0.9, 0.9, 1, 1, 1)
	GameTooltip:Show()
end

local function CreateRow(index)
	local button = CreateFrame("Button", nil, window.content)
	button:SetSize(WIDTH - 50, ROW)
	button:SetPoint("TOPLEFT", 0, -(index - 1) * ROW)
	button:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
	button.cells = {}
	for i, column in ipairs(COLUMNS) do button.cells[i] = Text(button, "GameFontHighlightSmall", column, -6) end
	button:SetScript("OnEnter", ShowTooltip)
	button:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return button
end

local function FillRow(button, row)
	local craft = row.craft
	button.row = row
	button.cells[1]:SetText(craft.name)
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

local function Message(list, unpriced)
	if not WowAuctionHelperData then
		return "No prices yet. Open the WoW Auction Helper desktop app, let it update, then type /reload."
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

local function Refresh()
	if not window or not window:IsShown() then return end
	local list, unpriced = ns.CraftsFor(shownID, profitableOnly)
	for i, row in ipairs(list) do
		rows[i] = rows[i] or CreateRow(i)
		FillRow(rows[i], row)
		rows[i]:Show()
	end
	for i = #list + 1, #rows do rows[i]:Hide() end
	window.content:SetHeight(math.max(1, #list * ROW))
	window.message:SetText(Message(list, unpriced) or "")

	local who = WowAuctionHelperDB.characters[shownID]
	window.character:SetText(who and who.name or "No character")
	window.character:SetEnabled(#ns.Characters() > 1)

	local data = WowAuctionHelperData
	local footer = {}
	if data then
		footer[1] = ("%s prices from %s. Type /reload to load newer ones. Data by Umbral Market, umbralmarket.com/forever"):format(data.house, Age(GetServerTime() - data.updated))
		if ns.WrongHouse(shownID) then
			footer[#footer + 1] = RED .. "These prices are for the other faction. Change the auction house in the desktop app.|r"
		elseif unpriced > 0 then
			footer[#footer + 1] = GREY .. unpriced .. " more known recipes have no price here, such as enchants and items that can't be sold.|r"
		end
	end
	window.footer:SetText(table.concat(footer, "\n"))
end
ns.Refresh = Refresh

local function NextCharacter()
	local list = ns.Characters()
	for i, who in ipairs(list) do
		if who.id == shownID then
			shownID = list[i % #list + 1].id
			break
		end
	end
	Refresh()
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
	window.character:SetSize(180, 22)
	window.character:SetPoint("TOPLEFT", 14, -32)
	window.character:SetScript("OnClick", NextCharacter)

	local check = CreateFrame("CheckButton", nil, window, "UICheckButtonTemplate")
	check:SetSize(24, 24)
	check:SetPoint("TOPLEFT", 206, -31)
	check:SetChecked(profitableOnly)
	check:SetScript("OnClick", function(self)
		profitableOnly = self:GetChecked() and true or false
		Refresh()
	end)
	local label = window:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
	label:SetPoint("LEFT", check, "RIGHT", 2, 0)
	label:SetText("Only worth crafting")

	local head = CreateFrame("Frame", nil, window)
	head:SetPoint("TOPLEFT", 12, -58)
	head:SetSize(WIDTH - 50, 18)
	for _, column in ipairs(COLUMNS) do Text(head, "GameFontNormalSmall", column, -2):SetText(column.title) end

	local scroll = CreateFrame("ScrollFrame", nil, window, "UIPanelScrollFrameTemplate")
	scroll:SetPoint("TOPLEFT", 12, -78)
	scroll:SetPoint("BOTTOMRIGHT", -34, 44)
	window.content = CreateFrame("Frame", nil, scroll)
	window.content:SetSize(WIDTH - 50, 1)
	scroll:SetScrollChild(window.content)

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
