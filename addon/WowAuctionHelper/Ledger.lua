-- Records auction purchases and sales from the mailbox, and each character's gold over time.
local _, ns = ...

local HOUR, DAY = 3600, 86400

local function Readable(value)
	if issecretvalue and issecretvalue(value) then return nil end
	return value
end

-- Auctions --------------------------------------------------------------------

-- Reads one mail. Returns nil if it isn't a finished auction with something still to collect,
-- and false if the game hasn't loaded its details yet.
local function ReadInvoice(index)
	local _, _, _, _, money, _, daysLeft, items = GetInboxHeaderInfo(index)
	local kind, name, who, bid, _, deposit, cut, _, _, _, count = GetInboxInvoiceInfo(index)
	kind, name, bid, money, daysLeft = Readable(kind), Readable(name), Readable(bid), Readable(money), Readable(daysLeft)
	local lost = ns.ReadUnsold(index)
	if lost ~= nil then
		if not lost or not daysLeft then return false end
		-- What the deposit was can change between visits, so it isn't part of what identifies the mail.
		return lost, table.concat({ lost.kind, lost.name, lost.count }, "|"), GetServerTime() + daysLeft * DAY
	end
	-- "seller_temp_invoice" only announces a sale. Its money comes in a second mail.
	if kind ~= "buyer" and kind ~= "seller" then return nil end
	money, items = money or 0, Readable(items) or 0
	-- A mail that was already emptied has been recorded, and the game may change when it expires.
	if kind == "seller" and money <= 0 or kind == "buyer" and items <= 0 then return nil end
	if not name or not bid or not daysLeft then return false end

	local now = GetServerTime()
	local entry = { t = now, kind = kind == "seller" and "sale" or "buy", name = name, count = math.max(1, Readable(count) or 1), who = Readable(who) }
	if kind == "seller" then
		-- The mail holds the price plus the returned deposit, minus the auction house cut.
		entry.cut = Readable(cut) or 0
		entry.total = money + entry.cut - (Readable(deposit) or 0)
	else
		entry.total = bid
	end
	return entry, table.concat({ entry.kind, name, entry.count, entry.total }, "|"), now + daysLeft * DAY
end

-- Mails have no id, so a mail is recognised by its contents and when it expires. An identical
-- mail that arrived later expires later. The hour allows for the game's countdown lagging.
local function FindSeen(seen, key, expires, skip)
	local best, bestGap
	for i, mail in ipairs(seen) do
		if mail.key == key and not skip(mail) and expires <= mail.expires + HOUR then
			local gap = math.abs(mail.expires - expires)
			if not best or gap < bestGap then best, bestGap = i, gap end
		end
	end
	return best and seen[best]
end

local taken = {} -- seen mail -> when its contents were last asked for
local retryWaiting = false

local function JustTaken(mail) return taken[mail] and GetServerTime() - taken[mail] <= 30 end

-- Whether a missing mail was just collected. Of two identical mails the wrong one may have been
-- matched to what is left in the inbox, so a collected twin counts too.
local function Collected(seen, mail, present)
	local which = JustTaken(mail) and mail
	for _, twin in ipairs(seen) do
		if not which and twin.key == mail.key and present[twin] and JustTaken(twin) then which = twin end
	end
	if which then taken[which] = nil end
	return which
end

local function ScanMail(retries)
	local who = ns.Character()
	if not who then return end
	who.ledger, who.mail = who.ledger or {}, who.mail or {}
	local present, found, unread = {}, {}, false
	for index = 1, GetInboxNumItems() or 0 do
		local entry, key, expires = ReadInvoice(index)
		if entry then
			found[#found + 1] = { entry = entry, key = key, expires = expires }
		elseif entry == false then
			unread = true
		end
	end
	local added = false
	local fresh = {}
	for _, mail in ipairs(found) do
		local seen = FindSeen(who.mail, mail.key, mail.expires, function(m) return present[m] end)
		if seen then
			present[seen] = true
		else
			fresh[#fresh + 1] = { key = mail.key, expires = mail.expires }
			who.ledger[#who.ledger + 1] = mail.entry
			added = true
		end
	end
	-- Forget mails that were just collected, so that an identical sale soon after still counts,
	-- and ones that have expired. Others may only be missing because the inbox is still loading.
	local now = GetServerTime()
	for i = #who.mail, 1, -1 do
		local mail = who.mail[i]
		if not present[mail] and (mail.expires + DAY < now or Collected(who.mail, mail, present)) then
			table.remove(who.mail, i)
		end
	end
	for _, mail in ipairs(fresh) do who.mail[#who.mail + 1] = mail end

	if unread and retries > 0 and not retryWaiting then
		retryWaiting = true
		C_Timer.After(1, function()
			retryWaiting = false
			ScanMail(retries - 1)
		end)
	end
	if added then ns.Refresh() end
end

local function MarkTaken(index)
	local who = ns.Character()
	if not who or not who.mail or not Readable(index) then return end
	local entry, key, expires = ReadInvoice(index)
	if not entry then return end
	local mail = FindSeen(who.mail, key, expires, JustTaken)
	if mail then taken[mail] = GetServerTime() end
end

for _, name in ipairs({ "TakeInboxMoney", "TakeInboxItem", "AutoLootMailItem" }) do
	if _G[name] then hooksecurefunc(name, MarkTaken) end
end

-- Gold ------------------------------------------------------------------------

-- Keeps the last amount of each hour, and after 90 days the last amount of each day.
local function RecordGold()
	local who, money = ns.Character(), Readable(GetMoney())
	if not who or not money then return end
	who.gold = who.gold or {}
	local gold, now = who.gold, GetServerTime()
	local last = gold[#gold]
	if last and last.copper == money then return end
	if #gold > 1 and math.floor(last.t / HOUR) == math.floor(now / HOUR) then
		last.t, last.copper = now, money
	else
		gold[#gold + 1] = { t = now, copper = money }
	end
	ns.Refresh()
end

local function ThinGold()
	local who = ns.Character()
	if not who or not who.gold then return end
	local old, kept = GetServerTime() - 90 * DAY, {}
	for i, point in ipairs(who.gold) do
		local later = who.gold[i + 1]
		local replaced = later and later.t < old and math.floor(later.t / DAY) == math.floor(point.t / DAY)
		if i == 1 or not replaced then kept[#kept + 1] = point end
	end
	who.gold = kept
end

-- What to show ----------------------------------------------------------------

ns.ALL = "all"

local function Chosen(id)
	if id ~= ns.ALL then return { WowAuctionHelperDB.characters[id] } end
	local list = {}
	for _, who in pairs(WowAuctionHelperDB.characters) do list[#list + 1] = who end
	return list
end

-- Everything since a time, newest first, with what was spent, earned and lost in deposits.
function ns.LedgerFor(id, since)
	local list, spent, earned, lost = {}, 0, 0, 0
	for _, who in ipairs(Chosen(id)) do
		for order, entry in ipairs(who.ledger or {}) do
			if entry.t >= since then
				list[#list + 1] = { entry = entry, owner = who.name or "", order = order }
				if entry.kind == "sale" then
					earned = earned + entry.total - (entry.cut or 0)
				elseif entry.kind == "unsold" then
					lost = lost + entry.total
				else
					spent = spent + entry.total
				end
			end
		end
	end
	table.sort(list, function(a, b)
		if a.entry.t ~= b.entry.t then return a.entry.t > b.entry.t end
		if a.owner ~= b.owner then return a.owner < b.owner end
		return a.order > b.order
	end)
	return list, spent, earned, lost
end

-- Gold at evenly spaced times: { from, to, [1..count] = copper or nil before anything was recorded }.
function ns.GoldFor(id, since, count)
	local series, first = {}, nil
	for _, who in ipairs(Chosen(id)) do
		local gold = who.gold
		if gold and gold[1] then
			series[#series + 1] = gold
			first = math.min(first or gold[1].t, gold[1].t)
		end
	end
	if not first then return nil end
	local to = GetServerTime()
	local from = math.min(math.max(since, first), to - HOUR)
	local samples = { from = from, to = to }
	for _, gold in ipairs(series) do
		local at = 0
		for i = 1, count do
			local t = i == count and to or from + (to - from) * (i - 1) / (count - 1)
			while gold[at + 1] and gold[at + 1].t <= t do at = at + 1 end
			if at > 0 then samples[i] = (samples[i] or 0) + gold[at].copper end
		end
	end
	return samples
end

-- Events ----------------------------------------------------------------------

local frame = CreateFrame("Frame")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("PLAYER_MONEY")
frame:RegisterEvent("MAIL_INBOX_UPDATE")
frame:SetScript("OnEvent", function(_, event)
	if event == "MAIL_INBOX_UPDATE" then
		ScanMail(5)
	else
		if event == "PLAYER_ENTERING_WORLD" then ThinGold() end
		RecordGold()
	end
end)
