-- The Shopping tab: what you plan to craft, and the materials you still have to buy for it.
local _, ns = ...

local WIDTH, ROW = 590, 22
local GREEN, GREY, RED = "|cff40c040", "|cff9d9d9d", "|cffff6060"
local MOST = 999
local COLUMNS = {
	{ title = "Material", x = 8, width = 180, align = "LEFT" },
	{ title = "Have / need", x = 190, width = 75, align = "RIGHT" },
	{ title = "Buy", x = 270, width = 50, align = "RIGHT" },
	{ title = "Pay up to, each", x = 325, width = 90, align = "RIGHT" },
	{ title = "Price now", x = 420, width = 80, align = "RIGHT" },
	{ title = "Total up to", x = 505, width = 80, align = "RIGHT" },
}
local CRAFT = { x = 104, width = 250, align = "LEFT" }
local PROFIT = { x = 360, width = 225, align = "RIGHT" }

local function Readable(value)
	if issecretvalue and issecretvalue(value) then return nil end
	return value
end

-- The plan --------------------------------------------------------------------

-- Each character's plan is { [recipeID] = { count, name } }. The name is kept for days without a price.
function ns.Planned(id, recipeID)
	local who = WowAuctionHelperDB.characters[id]
	local planned = who and who.plan and who.plan[recipeID]
	return planned and planned.count or 0
end

function ns.SetPlanned(id, recipeID, count)
	local who, craft = WowAuctionHelperDB.characters[id], WowAuctionHelperData and WowAuctionHelperData.crafts[recipeID]
	if not who then return end
	who.plan = who.plan or {}
	local old = who.plan[recipeID]
	count = math.min(MOST, math.max(0, math.floor(count)))
	who.plan[recipeID] = count > 0 and { count = count, name = craft and craft.name or old and old.name or "Unknown recipe" } or nil
	ns.Refresh()
end

-- The planned crafts by name, and everything they need, with what is left to buy first.
function ns.ShoppingFor(id)
	local data, who = WowAuctionHelperData, WowAuctionHelperDB.characters[id]
	local crafts, materials = {}, {}
	if not data or not who then return crafts, materials end
	local making, byItem = {}, {}
	for recipeID, planned in pairs(who.plan or {}) do
		local craft = data.crafts[recipeID]
		crafts[#crafts + 1] = { recipeID = recipeID, count = planned.count, name = craft and craft.name or planned.name, craft = craft }
		if craft then making[craft.product] = (making[craft.product] or 0) + craft.makes * planned.count end
	end
	table.sort(crafts, function(a, b)
		if a.name ~= b.name then return a.name < b.name end
		return a.recipeID < b.recipeID
	end)

	-- Bags can only be read for the character being played, whoever's plan this is.
	local playing = ns.Character()
	local mail = playing and playing.inMail or {}
	for _, planned in ipairs(crafts) do
		for _, material in ipairs(planned.craft and planned.craft.materials or {}) do
			local row = byItem[material.id]
			if not row then
				row = {
					name = data.names[material.id], price = material.price, buyAt = material.buyAt, need = 0, uses = {},
					bags = C_Item.GetItemCount(material.id, true) or 0, mail = mail[material.id] or 0, making = making[material.id] or 0,
				}
				byItem[material.id] = row
				materials[#materials + 1] = row
			end
			row.need = row.need + material.count * planned.count
			row.uses[#row.uses + 1] = { name = planned.name, count = material.count * planned.count }
		end
	end
	for _, row in ipairs(materials) do
		row.have = row.bags + row.mail + row.making
		row.buy = math.max(0, row.need - row.have)
	end
	table.sort(materials, function(a, b)
		if (a.buy > 0) ~= (b.buy > 0) then return a.buy > 0 end
		return a.name < b.name
	end)
	return crafts, materials
end

-- The tab ---------------------------------------------------------------------

local shopping = { name = "Shopping", current = true, crafts = {}, materials = {} }
local shownID
local editing -- the count box being typed in

local function Heading(y, columns)
	local head = CreateFrame("Frame", nil, shopping.content)
	head:SetSize(WIDTH, ROW)
	head.cells = {}
	for i, column in ipairs(columns) do
		head.cells[i] = ns.Text(head, "GameFontNormalSmall", column, y)
		head.cells[i]:SetText(column.title)
	end
	return head
end

function shopping.Create(pane)
	shopping.content = ns.ScrollList(pane, -58)
	shopping.craftHead = Heading(-6, { { title = "To craft", x = 8, width = 200, align = "LEFT" }, { title = "Profit if bought and sold at targets", x = 360, width = 225, align = "RIGHT" } })
	shopping.materialHead = Heading(-6, COLUMNS)
	shopping.clear = CreateFrame("Button", nil, pane, "UIPanelButtonTemplate")
	shopping.clear:SetSize(90, 22)
	shopping.clear:SetPoint("TOPLEFT", 150, -32)
	shopping.clear:SetText("Clear list")
	shopping.clear:SetScript("OnClick", function()
		local who = WowAuctionHelperDB.characters[shownID]
		if who then who.plan = nil end
		ns.Refresh()
	end)
	shopping.total = ns.Text(shopping.content, "GameFontHighlightSmall", { x = 8, width = WIDTH - 16, align = "LEFT" }, 0)
end

local function CountButton(row, text, x, change)
	local button = CreateFrame("Button", nil, row, "UIPanelButtonTemplate")
	button:SetSize(22, 20)
	button:SetPoint("TOPLEFT", x, -1)
	button:SetText(text)
	button:SetScript("OnClick", function()
		if editing then editing:ClearFocus() end
		local recipeID = row.planned.recipeID
		ns.SetPlanned(shownID, recipeID, ns.Planned(shownID, recipeID) + change * (IsShiftKeyDown() and 5 or 1))
	end)
end

local function CraftRow()
	local row = CreateFrame("Frame", nil, shopping.content)
	row:SetSize(WIDTH, ROW)
	CountButton(row, "-", 8, -1)
	CountButton(row, "+", 74, 1)
	local box = CreateFrame("EditBox", nil, row, "InputBoxTemplate")
	box:SetSize(32, 20)
	box:SetPoint("TOPLEFT", 38, -1)
	box:SetAutoFocus(false)
	box:SetNumeric(true)
	box:SetMaxLetters(3)
	box:SetJustifyH("CENTER")
	-- Remember what the box was opened for, because the rows can move while typing.
	box:SetScript("OnEditFocusGained", function(self)
		editing = self
		self.owner, self.recipeID = shownID, row.planned.recipeID
		self:HighlightText()
	end)
	box:SetScript("OnEnterPressed", function(self) self:ClearFocus() end)
	box:SetScript("OnEscapePressed", function(self)
		self:SetText(ns.Planned(self.owner, self.recipeID))
		self:ClearFocus()
	end)
	box:SetScript("OnEditFocusLost", function(self)
		editing = nil
		self:HighlightText(0, 0)
		local before = ns.Planned(self.owner, self.recipeID)
		-- Nothing left to change if the last one was crafted, or the list cleared, while typing.
		if before > 0 then ns.SetPlanned(self.owner, self.recipeID, tonumber(self:GetText()) or before) end
	end)
	row.box = box
	row.name = ns.Text(row, "GameFontHighlightSmall", CRAFT, -5)
	row.profit = ns.Text(row, "GameFontHighlightSmall", PROFIT, -5)
	return row
end

local function ShowMaterial(button)
	local row = button.row
	local function Line(left, right) GameTooltip:AddDoubleLine(left, right, 0.9, 0.9, 0.9, 1, 1, 1) end
	GameTooltip:SetOwner(button, "ANCHOR_RIGHT")
	GameTooltip:AddLine(row.name)
	for _, use in ipairs(row.uses) do Line(use.name, use.count) end
	GameTooltip:AddLine(" ")
	Line("In your bags and bank", row.bags)
	if row.mail > 0 then Line("In your mailbox", row.mail) end
	if row.making > 0 then Line("From crafts on this list", row.making) end
	Line("Left to buy", row.buy)
	if not row.buyAt then GameTooltip:AddLine("Not enough price history for a target, so this uses the price now.", 0.6, 0.6, 0.6, true) end
	GameTooltip:Show()
end

local function MaterialRow()
	local row = CreateFrame("Button", nil, shopping.content)
	row:SetSize(WIDTH, ROW)
	row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
	row.cells = {}
	for i, column in ipairs(COLUMNS) do row.cells[i] = ns.Text(row, "GameFontHighlightSmall", column, -5) end
	row:SetScript("OnEnter", ShowMaterial)
	row:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return row
end

local function FillCraft(row, planned)
	row.planned = planned
	if editing ~= row.box then row.box:SetText(planned.count) end
	row.name:SetText(planned.name)
	local craft = planned.craft
	if not craft then
		row.profit:SetText(GREY .. "No price right now|r")
		return
	end
	local profit = (craft.sellAt * craft.makes * (1 - WowAuctionHelperData.cut) - craft.buyAt - ns.LostDeposits(craft)) * planned.count
	row.profit:SetText((profit > 0 and GREEN or RED) .. ns.Money(profit) .. "|r")
end

local function FillMaterial(button, row)
	button.row = row
	local limit, done = row.buyAt or row.price, row.buy == 0
	local texts = {
		row.name,
		row.have .. " / " .. row.need,
		done and "Done" or row.buy,
		ns.Money(limit),
		ns.Money(row.price),
		done and "" or ns.Money(limit * row.buy),
	}
	if not done and row.buyAt and row.price <= row.buyAt then texts[5] = GREEN .. texts[5] .. "|r" end
	for i, text in ipairs(texts) do button.cells[i]:SetText(done and GREY .. text .. "|r" or text) end
end

function shopping.Refresh(id)
	-- Finish typing first, as it can change the list that is about to be shown.
	if editing and editing.owner ~= id then editing:ClearFocus() end
	shownID = id
	local crafts, materials = ns.ShoppingFor(id)
	shopping.clear:SetShown(#crafts > 0)
	shopping.content:SetShown(#crafts > 0)
	if not WowAuctionHelperData then return ns.NO_PRICES, "" end
	if #crafts == 0 then
		return "Nothing to craft yet. On the Crafts tab, click a recipe to add it here.", ""
	end

	local y = 0
	local function Place(frame)
		frame:ClearAllPoints()
		frame:SetPoint("TOPLEFT", 0, -y)
		frame:Show()
		y = y + ROW
	end
	Place(shopping.craftHead)
	local unpriced = 0
	for i, planned in ipairs(crafts) do
		local row = shopping.crafts[i] or CraftRow()
		shopping.crafts[i] = row
		FillCraft(row, planned)
		Place(row)
		if not planned.craft then unpriced = unpriced + 1 end
	end
	for i = #crafts + 1, #shopping.crafts do shopping.crafts[i]:Hide() end

	y = y + 8
	Place(shopping.materialHead)
	local now, most = 0, 0
	for i, material in ipairs(materials) do
		local row = shopping.materials[i] or MaterialRow()
		shopping.materials[i] = row
		FillMaterial(row, material)
		Place(row)
		now = now + material.buy * material.price
		most = most + material.buy * (material.buyAt or material.price)
	end
	for i = #materials + 1, #shopping.materials do shopping.materials[i]:Hide() end

	shopping.total:ClearAllPoints()
	shopping.total:SetPoint("TOPLEFT", 8, -y - 8)
	if now > 0 then
		shopping.total:SetText(("Left to buy: %s at the current prices, or at most %s at the target prices."):format(ns.Money(now), ns.Money(most)))
	else
		shopping.total:SetText(#materials > 0 and GREEN .. "You have everything on this list.|r" or "")
	end
	shopping.content:SetHeight(y + 28)

	local note = GREY .. "Counts your bags, bank and mailbox. Crafting takes items off the list.|r"
	if ns.WrongHouse(id) then
		note = ns.WRONG_HOUSE
	elseif unpriced > 0 then
		note = RED .. "Materials are missing for the crafts without a price.|r"
	elseif id ~= ns.playerID then
		note = GREY .. "Counts the bags, bank and mailbox of the character you're playing.|r"
	end
	return nil, ns.PriceNote() .. "\n" .. note
end

table.insert(ns.history, 1, shopping)

-- Events ----------------------------------------------------------------------

-- What is waiting in the mailbox, so that something just bought isn't bought again.
local function ReadMail()
	local who = ns.Character()
	if not who then return end
	local inMail = {}
	for index = 1, GetInboxNumItems() or 0 do
		local owed = Readable((select(6, GetInboxHeaderInfo(index)))) or 0
		for slot = 1, owed > 0 and 0 or ATTACHMENTS_MAX_RECEIVE or 16 do
			local _, itemID, _, count = GetInboxItem(index, slot)
			itemID, count = Readable(itemID), Readable(count)
			if itemID and count then inMail[itemID] = (inMail[itemID] or 0) + count end
		end
	end
	who.inMail = inMail
	ns.Refresh()
end

local handlers, buying = {}, nil
local mailWaiting, mailSeen = false, false

function handlers.MAIL_INBOX_UPDATE()
	if (GetInboxNumItems() or 0) > 0 then
		mailSeen = true
		return ReadMail()
	end
	if mailSeen then return ReadMail() end
	-- The inbox is also empty for a moment while it opens, so only believe it if it stays that way.
	if mailWaiting then return end
	mailWaiting = true
	C_Timer.After(3, function()
		mailWaiting = false
		if MailFrame and MailFrame:IsShown() then ReadMail() end
	end)
end

function handlers.MAIL_CLOSED() mailSeen = false end

if C_AuctionHouse and C_AuctionHouse.ConfirmCommoditiesPurchase then
	hooksecurefunc(C_AuctionHouse, "ConfirmCommoditiesPurchase", function(itemID, count)
		itemID, count = Readable(itemID), Readable(count)
		buying = itemID and count and { id = itemID, count = count } or nil
	end)
end

function handlers.COMMODITY_PURCHASE_SUCCEEDED()
	local who = ns.Character()
	if who and buying then
		who.inMail = who.inMail or {}
		who.inMail[buying.id] = (who.inMail[buying.id] or 0) + buying.count
	end
	buying = nil
	ns.Refresh()
end

function handlers.COMMODITY_PURCHASE_FAILED() buying = nil end

function handlers.BAG_UPDATE_DELAYED() ns.Refresh() end

-- A recipe's id is also the id of the spell that crafts it.
function handlers.UNIT_SPELLCAST_SUCCEEDED(_, _, spellID)
	spellID = Readable(spellID)
	if not spellID or not ns.playerID then return end
	local left = ns.Planned(ns.playerID, spellID)
	if left > 0 then ns.SetPlanned(ns.playerID, spellID, left - 1) end
end

local frame = CreateFrame("Frame")
for event in pairs(handlers) do
	if event == "UNIT_SPELLCAST_SUCCEEDED" then
		frame:RegisterUnitEvent(event, "player")
	else
		frame:RegisterEvent(event)
	end
end
frame:SetScript("OnEvent", function(_, event, ...) handlers[event](...) end)
