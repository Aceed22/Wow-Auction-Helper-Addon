-- The Ledger and Gold tabs.
local _, ns = ...

local GREEN, GREY, RED = "|cff40c040", "|cff9d9d9d", "|cffff6060"
local WIDTH, ROW, MOST_ROWS = 590, 20, 200
local COLUMNS = {
	{ title = "When", x = 8, width = 90, align = "LEFT" },
	{ title = "", x = 102, width = 50, align = "LEFT" },
	{ title = "Item", x = 156, width = 200, align = "LEFT" },
	{ title = "Count", x = 360, width = 45, align = "RIGHT" },
	{ title = "Each", x = 410, width = 80, align = "RIGHT" },
	{ title = "Paid / received", x = 495, width = 90, align = "RIGHT" },
}

local function Signed(copper)
	if copper == 0 then return ns.Money(0) end
	return (copper > 0 and GREEN .. "+" or RED) .. ns.Money(copper) .. "|r"
end

-- Ledger ----------------------------------------------------------------------

local ledger = { name = "Ledger", rows = {} }

local function ShowEntry(row)
	local entry = row.item.entry
	GameTooltip:SetOwner(row, "ANCHOR_RIGHT")
	GameTooltip:AddLine(entry.name)
	if entry.kind == "unsold" then
		GameTooltip:AddDoubleLine("Listed by", row.item.owner, 0.9, 0.9, 0.9, 1, 1, 1)
		GameTooltip:AddDoubleLine("Deposit lost", entry.unknown and "Not known" or ns.Money(entry.total), 0.9, 0.9, 0.9, 1, 1, 1)
		GameTooltip:Show()
		return
	end
	GameTooltip:AddDoubleLine(entry.kind == "sale" and "Sold by" or "Bought by", row.item.owner, 0.9, 0.9, 0.9, 1, 1, 1)
	if entry.who then
		GameTooltip:AddDoubleLine(entry.kind == "sale" and "Buyer" or "Seller", entry.who, 0.9, 0.9, 0.9, 1, 1, 1)
	end
	GameTooltip:AddDoubleLine("Price", ns.Money(entry.total), 0.9, 0.9, 0.9, 1, 1, 1)
	if entry.kind == "sale" then
		GameTooltip:AddDoubleLine("Auction house cut", ns.Money(-(entry.cut or 0)), 0.9, 0.9, 0.9, 1, 1, 1)
		GameTooltip:AddDoubleLine("You received", ns.Money(entry.total - (entry.cut or 0)), 0.9, 0.9, 0.9, 1, 1, 1)
	end
	GameTooltip:Show()
end

function ledger.Create(pane)
	local head = CreateFrame("Frame", nil, pane)
	head:SetPoint("TOPLEFT", 12, -58)
	head:SetSize(WIDTH, 18)
	for _, column in ipairs(COLUMNS) do ns.Text(head, "GameFontNormalSmall", column, -2):SetText(column.title) end
	ledger.content = ns.ScrollList(pane)
end

local function LedgerRow(index)
	local row = CreateFrame("Button", nil, ledger.content)
	row:SetSize(WIDTH, ROW)
	row:SetPoint("TOPLEFT", 0, -(index - 1) * ROW)
	row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
	row.cells = {}
	for i, column in ipairs(COLUMNS) do row.cells[i] = ns.Text(row, "GameFontHighlightSmall", column, -4) end
	row:SetScript("OnEnter", ShowEntry)
	row:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return row
end

function ledger.Refresh(id, since)
	local list, spent, earned, lost = ns.LedgerFor(id, since)
	local shown = math.min(#list, MOST_ROWS)
	for i = 1, shown do
		local row = ledger.rows[i] or LedgerRow(i)
		ledger.rows[i] = row
		local item = list[i]
		local entry, sale = item.entry, item.entry.kind == "sale"
		row.item = item
		row.cells[1]:SetText(date("%d %b %H:%M", entry.t))
		row.cells[2]:SetText(sale and "Sold" or entry.kind == "unsold" and "Unsold" or "Bought")
		row.cells[3]:SetText(entry.name)
		row.cells[4]:SetText(entry.count)
		row.cells[5]:SetText(ns.Money(entry.total / entry.count))
		row.cells[6]:SetText(Signed(sale and entry.total - (entry.cut or 0) or -entry.total))
		row:Show()
	end
	for i = shown + 1, #ledger.rows do ledger.rows[i]:Hide() end
	ledger.content:SetHeight(math.max(1, shown * ROW))
	if #list == 0 then
		return "Nothing recorded for this period. Purchases and sales are added when you open a mailbox with auction mail in it.", ""
	end
	local footer = ("Spent %s, earned %s after the cut, lost %s in deposits. Difference %s"):format(ns.Money(spent), ns.Money(earned), ns.Money(lost), Signed(earned - spent - lost))
	local note = "Dates are when the mail was first seen. Unsold auctions show the deposit you lost."
	if #list > shown then note = ("Showing the latest %d of %d. "):format(shown, #list) .. note end
	return nil, footer .. "\n" .. GREY .. note .. "|r"
end

-- Gold ------------------------------------------------------------------------

local gold = { name = "Gold" }
local SAMPLES, PLOT_WIDTH, PLOT_HEIGHT = 180, 510, 268
local LINE = { 1, 0.82, 0 }

local function Pool(parent, layer, r, g, b, a)
	local pool = { used = 0 }
	function pool.Reset()
		for i = 1, pool.used do pool[i]:Hide() end
		pool.used = 0
	end
	function pool.Box(x, y, width, height)
		pool.used = pool.used + 1
		local box = pool[pool.used]
		if not box then
			box = parent:CreateTexture(nil, layer)
			box:SetColorTexture(r, g, b, a)
			pool[pool.used] = box
		end
		box:ClearAllPoints()
		box:SetPoint("BOTTOMLEFT", x, y)
		box:SetSize(width, height)
		box:Show()
	end
	return pool
end

-- A round step that splits the range into about four.
local function Step(range, highest)
	local rough = math.max(range / 4, 1)
	local size = 10 ^ math.floor(math.log10(rough))
	local step = 10 * size
	for _, times in ipairs({ 1, 2, 5 }) do
		if times * size >= rough then step = times * size break end
	end
	-- Amounts from 1000g are written in whole gold, so smaller steps would repeat a label.
	return highest >= 1e7 and math.max(step, 10000) or step
end

local function Hover(plot)
	local samples = gold.samples
	if not samples then return end
	local x = GetCursorPosition() / plot:GetEffectiveScale() - plot:GetLeft()
	local index = math.max(1, math.min(SAMPLES, math.floor(x / PLOT_WIDTH * (SAMPLES - 1) + 0.5) + 1))
	local copper = samples[index]
	gold.cross:ClearAllPoints()
	gold.cross:SetPoint("BOTTOMLEFT", (index - 1) / (SAMPLES - 1) * PLOT_WIDTH, 0)
	gold.cross:Show()
	GameTooltip:SetOwner(plot, "ANCHOR_CURSOR")
	GameTooltip:AddLine(copper and ns.Money(copper) or "Not recorded yet")
	GameTooltip:AddLine(date("%d %b %Y %H:%M", samples.from + (samples.to - samples.from) * (index - 1) / (SAMPLES - 1)), 1, 1, 1)
	GameTooltip:Show()
end

function gold.Create(pane)
	gold.summary = pane:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
	gold.summary:SetPoint("TOPLEFT", 20, -64)
	local plot = CreateFrame("Frame", nil, pane)
	plot:SetPoint("TOPLEFT", 90, -92)
	plot:SetSize(PLOT_WIDTH, PLOT_HEIGHT)
	plot:EnableMouse(true)
	plot:SetScript("OnEnter", function(self) self:SetScript("OnUpdate", Hover) end)
	local function Leave(self)
		self:SetScript("OnUpdate", nil)
		gold.cross:Hide()
		GameTooltip:Hide()
	end
	plot:SetScript("OnLeave", Leave)
	plot:SetScript("OnHide", Leave)
	gold.plot = plot
	gold.grid = Pool(plot, "BACKGROUND", 1, 1, 1, 0.1)
	gold.line = Pool(plot, "ARTWORK", LINE[1], LINE[2], LINE[3], 1)
	gold.cross = plot:CreateTexture(nil, "OVERLAY")
	gold.cross:SetColorTexture(1, 1, 1, 0.5)
	gold.cross:SetSize(1, PLOT_HEIGHT)
	gold.cross:Hide()
	gold.yLabels, gold.xLabels = {}, {}
end

local function Label(list, index, justify)
	local label = list[index]
	if not label then
		label = gold.plot:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
		label:SetJustifyH(justify)
		list[index] = label
	end
	label:ClearAllPoints()
	label:Show()
	return label
end

local function DrawAxes(samples, bottom, top, step)
	local count = 0
	for value = bottom, top + step / 2, step do
		count = count + 1
		local y = (value - bottom) / (top - bottom) * PLOT_HEIGHT
		gold.grid.Box(0, y, PLOT_WIDTH, 1)
		local label = Label(gold.yLabels, count, "RIGHT")
		label:SetPoint("RIGHT", gold.plot, "BOTTOMLEFT", -6, y)
		label:SetText(ns.Money(value))
	end
	for i = count + 1, #gold.yLabels do gold.yLabels[i]:Hide() end

	local span = samples.to - samples.from
	local format = span < 86400 and "%H:%M" or span < 4 * 86400 and "%d %b %H:%M" or span < 300 * 86400 and "%d %b" or "%b %Y"
	for i = 0, 4 do
		local label = Label(gold.xLabels, i + 1, "CENTER")
		label:SetPoint("TOP", gold.plot, "BOTTOMLEFT", PLOT_WIDTH * i / 4, -6)
		label:SetText(date(format, samples.from + span * i / 4))
	end
end

-- Gold stays level until it changes, so the line is drawn as steps.
local function DrawLine(samples, bottom, top)
	local function Height(copper) return (copper - bottom) / (top - bottom) * PLOT_HEIGHT end
	local width = PLOT_WIDTH / (SAMPLES - 1)
	local start = 1
	while start <= SAMPLES and not samples[start] do start = start + 1 end
	for i = start + 1, SAMPLES do
		local before, after = samples[i - 1], samples[i]
		if after ~= before or i == SAMPLES then
			local x, y, nextY = (start - 1) * width, Height(before), Height(after)
			gold.line.Box(x, y - 1, (i - start) * width, 2)
			if after ~= before then
				gold.line.Box((i - 1) * width - 1, math.min(y, nextY) - 1, 2, math.abs(nextY - y) + 2)
			end
			start = i
		end
	end
end

function gold.Refresh(id, since)
	local samples = ns.GoldFor(id, since, SAMPLES)
	gold.samples = samples
	gold.grid.Reset()
	gold.line.Reset()
	gold.plot:SetShown(samples ~= nil)
	gold.summary:SetText("")
	if not samples then return "No gold recorded yet. Log in to this character with the addon on.", "" end

	local low, high, first
	for i = 1, SAMPLES do
		local copper = samples[i]
		if copper then
			first = first or copper
			low, high = math.min(low or copper, copper), math.max(high or copper, copper)
		end
	end
	local step = Step(math.max(high - low, high * 0.02, 100), high)
	local bottom = math.floor(low / step) * step
	local top = math.max(math.ceil(high / step), bottom / step + 1) * step
	DrawAxes(samples, bottom, top, step)
	DrawLine(samples, bottom, top)

	local now = samples[SAMPLES]
	gold.summary:SetText(("%s now, %s since %s"):format(ns.Money(now), now == first and "no change" or Signed(now - first), date("%d %b %H:%M", samples.from)))
	local note = "Recorded whenever your gold changes, from the first time you log in with the addon on."
	if id == ns.ALL then note = note .. " The total goes up when a character is counted for the first time." end
	return nil, GREY .. note .. "|r"
end

ns.history = { ledger, gold }
