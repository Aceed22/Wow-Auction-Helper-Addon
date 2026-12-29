-- Asks the game what listing each craft costs, and reads the mail of auctions that didn't sell.
local _, ns = ...

local DAY_LONG = 2 -- the game's number for a 24 hour auction

local function Readable(value)
	if issecretvalue and issecretvalue(value) then return nil end
	return value
end

-- The deposit for one item, or nil if it hasn't been read yet.
function ns.Deposit(itemID)
	local deposits = WowAuctionHelperDB.deposits
	return deposits and deposits[itemID]
end

-- What one craft is likely to lose in deposits on listings that expire before it sells.
function ns.LostDeposits(craft)
	return (ns.Deposit(craft.product) or 0) * craft.makes * (craft.failed or 0)
end

local function Store(itemID, copper)
	copper = Readable(copper)
	if not itemID or not copper or copper <= 0 then return false end
	WowAuctionHelperDB.deposits = WowAuctionHelperDB.deposits or {}
	WowAuctionHelperDB.deposits[itemID] = copper
	return true
end

-- Reads the deposit of everything the characters can craft. The game needs a moment to load items.
local function ReadDeposits(retries)
	local data = WowAuctionHelperData
	if not data then return end
	local products, missing = {}, false
	for _, who in pairs(WowAuctionHelperDB.characters) do
		for recipeID in pairs(who.recipes) do
			local craft = data.crafts[recipeID]
			if craft then products[craft.product] = true end
		end
	end
	local duration = WowAuctionHelperDB.duration or DAY_LONG
	for itemID in pairs(products) do
		if not Store(itemID, C_AuctionHouse.CalculateCommodityDeposit(itemID, duration, 1)) then
			C_Item.RequestLoadItemDataByID(itemID)
			missing = true
		end
	end
	if missing and retries > 0 then
		C_Timer.After(1, function() ReadDeposits(retries - 1) end)
	end
	ns.Refresh()
end

-- Remembers the deposit actually paid. Gear is only priced here, because the game wants the item itself.
local function Posted(calculate)
	return function(location, duration, quantity)
		local itemID = Readable(C_Item.DoesItemExist(location) and C_Item.GetItemID(location))
		if not itemID or not Readable(duration) or not Readable(quantity) or quantity < 1 then return end
		WowAuctionHelperDB.duration = duration
		local total = Readable(calculate(itemID, location, duration, quantity))
		if total then Store(itemID, total / quantity) end
	end
end

hooksecurefunc(C_AuctionHouse, "PostCommodity", Posted(function(itemID, _, duration, quantity)
	return C_AuctionHouse.CalculateCommodityDeposit(itemID, duration, quantity)
end))
hooksecurefunc(C_AuctionHouse, "PostItem", Posted(function(_, location, duration, quantity)
	return C_AuctionHouse.CalculateItemDeposit(location, duration, quantity)
end))

-- Unsold auctions -------------------------------------------------------------

-- "Auction expired: %s" in the game's own language, as the text before the item's name.
local function Before(text) return text and text:match("^(.-)%%") or "" end
local SUBJECTS = { Before(AUCTION_EXPIRED_MAIL_SUBJECT), Before(AUCTION_REMOVED_MAIL_SUBJECT) }

-- Reads the mail of an auction that expired or was cancelled, which loses its deposit. Returns nil
-- if it is another kind of mail, and false if the game hasn't loaded its details yet.
function ns.ReadUnsold(index)
	local _, _, _, subject, _, _, _, items, _, _, _, canReply = GetInboxHeaderInfo(index)
	subject, items = Readable(subject), Readable(items)
	-- Players can write any subject, but only their mails can be replied to.
	if not subject or not items or items == 0 or canReply then return nil end
	local match = false
	for _, before in ipairs(SUBJECTS) do
		if before ~= "" and subject:sub(1, #before) == before then match = true end
	end
	if not match then return nil end

	local name, itemID, count = nil, nil, 0
	for slot = 1, ATTACHMENTS_MAX_RECEIVE or 16 do
		local itemName, id, _, stack = GetInboxItem(index, slot)
		itemName, id, stack = Readable(itemName), Readable(id), Readable(stack)
		if itemName then name, itemID, count = itemName, id, count + (stack or 1) end
	end
	if not name then return false end
	local deposit = ns.Deposit(itemID)
	return {
		t = GetServerTime(), kind = "unsold", name = name, count = count,
		total = math.floor((deposit or 0) * count + 0.5), unknown = not deposit or nil,
	}
end

local frame = CreateFrame("Frame")
frame:RegisterEvent("AUCTION_HOUSE_SHOW")
frame:SetScript("OnEvent", function() ReadDeposits(5) end)
