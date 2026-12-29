-- Records each craft with the profit predicted at that moment, and later works out what it earned.
local _, ns = ...

local HOUR = 3600

local function Readable(value)
	if issecretvalue and issecretvalue(value) then return nil end
	return value
end

-- The ledger holds names in the game's language, while the price file's are English.
local function ItemName(id)
	return Readable(C_Item.GetItemNameByID(id)) or WowAuctionHelperData.names[id]
end

-- A run of the same craft at the same prices is kept as one record.
local function RecordCraft(recipeID)
	local who, data = ns.Character(), WowAuctionHelperData
	local craft = data and data.crafts[recipeID]
	if not who or not craft or not who.recipes[recipeID] then return end
	who.crafts = who.crafts or {}
	local last, now = who.crafts[#who.crafts], GetServerTime()
	if last and last.recipe == recipeID and last.updated == data.updated and now - last.t < HOUR then
		last.count = last.count + 1
	else
		local materials = {}
		for i, material in ipairs(craft.materials) do
			materials[i] = { name = ItemName(material.id), count = material.count, price = material.price }
		end
		who.crafts[#who.crafts + 1] = {
			t = now, recipe = recipeID, count = 1, updated = data.updated, name = craft.name, product = ItemName(craft.product),
			makes = craft.makes, materials = materials, cost = craft.cost,
			sale = craft.price * craft.makes * (1 - data.cut), lost = ns.LostDeposits(craft),
		}
	end
	ns.Refresh()
end

-- Results ---------------------------------------------------------------------

local function ByTime(a, b)
	if a.t ~= b.t then return a.t < b.t end
	return a.order < b.order
end

local function Add(map, key, value)
	map[key] = map[key] or {}
	table.insert(map[key], value)
end

-- Takes `count` materials from what was bought before the craft, oldest first, and returns what
-- they cost. Any not bought at the auction house count at their price when crafting.
local function UseBought(bought, material, count, t)
	local cost = 0
	for _, pile in ipairs(bought[material.name] or {}) do
		if count == 0 or pile.t > t then break end
		local used = math.min(count, pile.left)
		pile.left, count = pile.left - used, count - used
		cost = cost + used * pile.each
	end
	return cost + count * material.price
end

-- Every recorded craft with its share of the sales. All characters are matched together,
-- because crafts are often sold on another one.
local function MatchCrafts()
	local crafts, trades, bought, waiting = {}, {}, {}, {}
	for id, who in pairs(WowAuctionHelperDB.characters) do
		for order, craft in ipairs(who.crafts or {}) do
			crafts[#crafts + 1] = {
				craft = craft, owner = id, t = craft.t, order = order,
				units = craft.count * craft.makes, sold = 0, received = 0, deposits = 0,
			}
		end
		for order, entry in ipairs(who.ledger or {}) do
			trades[#trades + 1] = { entry = entry, t = entry.t, order = order }
		end
	end
	table.sort(crafts, ByTime)
	table.sort(trades, ByTime)
	for _, trade in ipairs(trades) do
		local entry = trade.entry
		if entry.kind == "buy" then
			Add(bought, entry.name, { t = entry.t, left = entry.count, each = entry.total / entry.count })
		end
	end
	for _, made in ipairs(crafts) do
		made.paid = 0
		for _, material in ipairs(made.craft.materials) do
			made.paid = made.paid + UseBought(bought, material, material.count * made.craft.count, made.t)
		end
		if made.craft.product then Add(waiting, made.craft.product, made) end
	end
	for _, trade in ipairs(trades) do
		local entry = trade.entry
		local left = entry.kind ~= "buy" and entry.count or 0
		for _, made in ipairs(left > 0 and waiting[entry.name] or {}) do
			if left == 0 or made.t > entry.t then break end
			local used = math.min(left, made.units - made.sold)
			if used > 0 and entry.kind == "unsold" then
				made.deposits = made.deposits + entry.total * used / entry.count
				left = left - used
			elseif used > 0 then
				made.received = made.received + (entry.total - (entry.cut or 0)) * used / entry.count
				made.sold, left = made.sold + used, left - used
			end
		end
	end
	return crafts
end

-- One row per recipe made since a time: how many, how many sold, and for the sold part the
-- predicted and real materials, sale, deposits and profit. Totals come second.
function ns.ResultsFor(id, since)
	local rows, byRecipe, total = {}, {}, { predicted = 0, actual = 0, sold = 0 }
	for _, made in ipairs(MatchCrafts()) do
		local craft = made.craft
		if made.t >= since and (id == ns.ALL or made.owner == id) then
			local row = byRecipe[craft.recipe]
			if not row then
				row = {
					name = craft.name, made = 0, sold = 0, crafts = 0, last = 0,
					expected = { materials = 0, sale = 0, deposits = 0 }, real = { materials = 0, sale = 0, deposits = 0 },
				}
				byRecipe[craft.recipe] = row
				rows[#rows + 1] = row
			end
			local share = made.sold / made.units
			local soldCrafts = share * craft.count
			row.last = made.t
			row.made, row.sold, row.crafts = row.made + made.units, row.sold + made.sold, row.crafts + soldCrafts
			row.expected.materials = row.expected.materials + craft.cost * soldCrafts
			row.expected.sale = row.expected.sale + craft.sale * soldCrafts
			row.expected.deposits = row.expected.deposits + craft.lost * soldCrafts
			row.real.materials = row.real.materials + made.paid * share
			row.real.sale = row.real.sale + made.received
			row.real.deposits = row.real.deposits + made.deposits
		end
	end
	for _, row in ipairs(rows) do
		row.predicted = row.expected.sale - row.expected.materials - row.expected.deposits
		row.actual = row.real.sale - row.real.materials - row.real.deposits
		if row.sold > 0 then
			total.predicted, total.actual = total.predicted + row.predicted, total.actual + row.actual
			total.sold = total.sold + row.sold
		end
	end
	table.sort(rows, function(a, b)
		if (a.sold > 0) ~= (b.sold > 0) then return a.sold > 0 end
		if a.last ~= b.last then return a.last > b.last end
		return a.name < b.name
	end)
	return rows, total
end

local frame = CreateFrame("Frame")
frame:RegisterUnitEvent("UNIT_SPELLCAST_SUCCEEDED", "player")
frame:SetScript("OnEvent", function(_, _, _, _, spellID)
	spellID = Readable(spellID)
	if spellID then RecordCraft(spellID) end
end)
