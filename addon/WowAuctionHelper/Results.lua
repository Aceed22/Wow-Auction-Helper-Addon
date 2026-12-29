-- The Results tab: what each craft earned next to what was predicted when it was made.
local _, ns = ...

local GREEN, GREY, RED = "|cff40c040", "|cff9d9d9d", "|cffff6060"
local WIDTH, ROW = 590, 20
local COLUMNS = {
	{ title = "Craft", x = 8, width = 205, align = "LEFT" },
	{ title = "Made", x = 215, width = 45, align = "RIGHT" },
	{ title = "Sold", x = 262, width = 45, align = "RIGHT" },
	{ title = "Predicted each", x = 312, width = 92, align = "RIGHT" },
	{ title = "Earned each", x = 406, width = 88, align = "RIGHT" },
	{ title = "Difference", x = 496, width = 89, align = "RIGHT" },
}

local results = { name = "Results", rows = {} }

local function Signed(copper)
	copper = copper < 0 and math.ceil(copper - 0.5) or math.floor(copper + 0.5)
	if copper == 0 then return ns.Money(0) end
	return (copper > 0 and GREEN .. "+" or RED) .. ns.Money(copper) .. "|r"
end

local function ShowRow(button)
	local row = button.row
	GameTooltip:SetOwner(button, "ANCHOR_RIGHT")
	GameTooltip:AddLine(row.name)
	if row.sold == 0 then
		GameTooltip:AddLine("None sold yet.", 1, 1, 1)
	else
		GameTooltip:AddLine("For one craft: predicted, then real", 1, 1, 1)
		for _, part in ipairs({ { "Received", "sale" }, { "Materials", "materials" }, { "Lost deposits", "deposits" } }) do
			local key = part[2]
			local text = ns.Money(row.expected[key] / row.crafts) .. ", " .. ns.Money(row.real[key] / row.crafts)
			GameTooltip:AddDoubleLine(part[1], text, 0.9, 0.9, 0.9, 1, 1, 1)
		end
	end
	GameTooltip:Show()
end

function results.Create(pane)
	local head = CreateFrame("Frame", nil, pane)
	head:SetPoint("TOPLEFT", 12, -58)
	head:SetSize(WIDTH, 18)
	for _, column in ipairs(COLUMNS) do ns.Text(head, "GameFontNormalSmall", column, -2):SetText(column.title) end
	results.content = ns.ScrollList(pane)
end

local function CreateRow(index)
	local button = CreateFrame("Button", nil, results.content)
	button:SetSize(WIDTH, ROW)
	button:SetPoint("TOPLEFT", 0, -(index - 1) * ROW)
	button:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
	button.cells = {}
	for i, column in ipairs(COLUMNS) do button.cells[i] = ns.Text(button, "GameFontHighlightSmall", column, -4) end
	button:SetScript("OnEnter", ShowRow)
	button:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return button
end

function results.Refresh(id, since)
	local list, total = ns.ResultsFor(id, since)
	for i, row in ipairs(list) do
		local button = results.rows[i] or CreateRow(i)
		results.rows[i] = button
		button.row = row
		button.cells[1]:SetText(row.name)
		button.cells[2]:SetText(row.made)
		button.cells[3]:SetText(row.sold)
		local sold = row.sold > 0
		button.cells[4]:SetText(sold and ns.Money(row.predicted / row.crafts) or "")
		button.cells[5]:SetText(sold and ns.Money(row.actual / row.crafts) or GREY .. "Not sold yet|r")
		button.cells[6]:SetText(sold and Signed((row.actual - row.predicted) / row.crafts) or "")
		button:Show()
	end
	for i = #list + 1, #results.rows do results.rows[i]:Hide() end
	results.content:SetHeight(math.max(1, #list * ROW))
	if #list == 0 then
		return "No crafts recorded for this period. Each craft is recorded when you make it, if prices are loaded.", ""
	end
	local footer = total.sold == 0 and "Nothing you crafted has sold yet."
		or ("On what has sold: predicted %s, earned %s. Difference %s"):format(ns.Money(total.predicted), ns.Money(total.actual), Signed(total.actual - total.predicted))
	return nil, footer .. "\n" .. GREY .. "Profit for one craft. Materials you didn't buy at the auction house count at their price when you crafted.|r"
end

table.insert(ns.history, 1, results)
