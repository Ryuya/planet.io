--!nonstrict
-- サーバ権威のゲームシミュレーション。
-- Web 版 (game.js) で検証済みの球面歩行・引力・吸収ロジックの移植。
local Config = require(game.ReplicatedStorage.Shared.Config)
local SphereMath = require(game.ReplicatedStorage.Shared.SphereMath)
local Stages = require(game.ReplicatedStorage.Shared.Stages)
local WorldBuilder = require(script.Parent.WorldBuilder)
local BlobFactory = require(script.Parent.BlobFactory)
local Props = require(script.Parent.Props)

local Simulation = {}

local rng = Random.new()

local BOT_NAMES = {
	"コスモ丸", "デブリ王", "ぐるぐる星", "ポチ彗星", "メガテラ", "ちりつも",
	"ガスパール", "クレーター", "すいきん", "かいおう", "ノヴァ", "アンドロメ子",
	"ばくれつ星", "まんまる", "ホシクイ", "ブラッくん", "イオりん", "テラフォ",
}

-- 状態
local planets = {}
local debris = {}
local movers = {}
local byPlayer: { [Player]: any } = {}

local folders -- { planets, debris, blobs, fx }
local remotes -- { Announce, Died }
local maintainTimer = 0
local galaxyRebirth = 0

----------------------------------------------------------------
-- 生成
----------------------------------------------------------------

local function massOf(r)
	return r * r
end

local function radiusFromMass(m)
	return math.sqrt(math.max(m, 1))
end

local function grow(mv, gainedMass)
	mv.r = radiusFromMass(massOf(mv.r) + gainedMass)
	if mv.r > mv.maxR then
		mv.maxR = mv.r
	end
end

local function smallPlanetForSpawn(selfR)
	local candidates = {}
	for _, p in ipairs(planets) do
		if not p.dead and p.r > selfR * 2 then
			table.insert(candidates, p)
		end
	end
	if #candidates == 0 then
		return nil
	end
	table.sort(candidates, function(a, b)
		return a.r < b.r
	end)
	for _ = 1, 12 do
		local p = candidates[rng:NextInteger(1, math.max(1, math.floor(#candidates / 2)))]
		local safe = true
		for _, mv in ipairs(movers) do
			if not mv.dead and mv.r > selfR and mv.planet == p then
				safe = false
				break
			end
		end
		if safe then
			return p
		end
	end
	return candidates[1]
end

local function createMover(opts)
	local mv = {
		model = nil,
		pos = Vector3.zero,
		vel = Vector3.zero,
		dirV = Vector3.yAxis,
		heading = Vector3.xAxis,
		upV = Vector3.yAxis,
		r = opts.r,
		state = "fly",
		planet = nil,
		name = opts.name,
		bot = opts.bot or false,
		player = opts.player,
		boost = false,
		hasTarget = false,
		target = Vector3.zero,
		inputActive = false,
		dropping = false,
		protect = Config.PROTECT_TIME,
		jumpCd = 0,
		hookCd = 0,
		hook = nil,
		flyTime = 0,
		flyIdle = 0,
		stuck = {},
		eaten = 0,
		maxR = opts.r,
		bornAt = os.clock(),
		dead = false,
		ai = { decideAt = 0, migrateAt = os.clock() + rng:NextNumber(25, 50) },
		input = nil,
	}
	local p = opts.planet or smallPlanetForSpawn(opts.r)
	if p then
		mv.state = "walk"
		mv.planet = p
		mv.dirV = SphereMath.randomDir(rng)
		mv.heading = SphereMath.anyTangent(mv.dirV)
		mv.pos = p.center + mv.dirV * (p.r + mv.r * Config.SINK)
	else
		mv.pos = Vector3.new(
			rng:NextNumber(200, Config.WORLD_X - 200),
			rng:NextNumber(-150, 150),
			rng:NextNumber(200, Config.WORLD_Z - 200)
		)
	end
	mv.model = BlobFactory.create(opts.name, mv.bot)
	mv.model:SetAttribute("UserId", if opts.player then opts.player.UserId else 0)
	mv.model:PivotTo(CFrame.lookAt(mv.pos, mv.pos + mv.heading, mv.dirV))
	mv.model:ScaleTo(mv.r)
	mv.model.Parent = folders.blobs
	table.insert(movers, mv)
	return mv
end

local function spawnBot()
	local r = rng:NextNumber(3, 9)
	local mv = createMover({ r = r, name = BOT_NAMES[rng:NextInteger(1, #BOT_NAMES)], bot = true })
	return mv
end

----------------------------------------------------------------
-- 吸収まわり
----------------------------------------------------------------

local function announce(text)
	remotes.Announce:FireAllClients(text)
end

-- 吸収物をブロブ表面に刺す（しばらく沈んでいって消える）
local function addStuck(mv, propModel, propR)
	if propR > mv.r * 0.7 then
		local scale = mv.r * 0.7 / propR
		pcall(function()
			propModel:ScaleTo(propModel:GetScale() * scale)
		end)
		propR = propR * scale
	end
	for _, d in ipairs(propModel:GetDescendants()) do
		if d:IsA("BasePart") then
			d.CanCollide = false
			d.CanQuery = false
		end
	end
	propModel.Parent = mv.model.Stuck
	table.insert(mv.stuck, {
		model = propModel,
		dir = SphereMath.randomDir(rng),
		yaw = rng:NextNumber(0, math.pi * 2),
		age = 0,
		r = propR,
	})
	if #mv.stuck > Config.MAX_STUCK then
		local old = table.remove(mv.stuck, 1)
		old.model:Destroy()
	end
end

local function scatterDrops(pos, count)
	for _ = 1, count do
		local tier = if rng:NextNumber() < 0.7 then 1 else 2
		local kind, scale = Props.randomKind(tier)
		local m = Props.build(kind, scale)
		local p = pos + SphereMath.randomDir(rng) * rng:NextNumber(4, 18)
		m:PivotTo(CFrame.new(p) * CFrame.Angles(rng:NextNumber(0, 3), rng:NextNumber(0, 6), 0))
		m.Parent = folders.debris
		table.insert(debris, {
			model = m,
			planet = nil,
			dir = nil,
			pos = p,
			r = Props.radiusFor(tier, scale),
			dead = false,
		})
	end
end

local function killMover(mv, killer)
	mv.dead = true
	scatterDrops(mv.pos, math.clamp(math.floor(mv.r / 2), 3, 10))
	if mv.model then
		mv.model:Destroy()
	end
	if mv.player then
		byPlayer[mv.player] = nil
		remotes.Died:FireClient(mv.player, {
			killer = if killer then killer.name else "???",
			maxR = math.floor(mv.maxR),
			stage = Stages.of(mv.maxR).name,
			eaten = mv.eaten,
			time = math.floor(os.clock() - mv.bornAt),
		})
	elseif mv.bot then
		task.delay(rng:NextNumber(2, 5), spawnBot)
	end
end

local function toFly(mv, vel)
	mv.state = "fly"
	mv.planet = nil
	mv.vel = vel
	mv.flyTime = 0
	mv.flyIdle = 0
	mv.dropping = false
end

local function landOn(mv, p)
	mv.state = "walk"
	mv.planet = p
	mv.dirV = (mv.pos - p.center).Unit
	local tangentVel = mv.vel - mv.dirV * mv.vel:Dot(mv.dirV)
	if tangentVel.Magnitude > 1 then
		mv.heading = tangentVel.Unit
	else
		mv.heading = SphereMath.anyTangent(mv.dirV)
	end
	mv.vel = Vector3.zero
	mv.dropping = false
	mv.flyIdle = 0
	mv.jumpCd = math.max(mv.jumpCd, 0.4)
end

local function drainPlanet(mv, p, dt)
	local drain = (8 + p.r * 0.35) * dt
	local before = massOf(p.r)
	p.r = math.max(0, p.r - drain)
	grow(mv, (before - massOf(p.r)) * 0.5)
	pcall(function()
		p.model:ScaleTo(math.max(p.r / p.baseR, 0.02))
	end)
	if p.r < 5 then
		p.dead = true
		grow(mv, massOf(p.r) * 0.5)
		mv.eaten += 1
		-- 表面の小物は宇宙に放り出され、上に乗っていた者も投げ出される
		for _, deb in ipairs(debris) do
			if deb.planet == p then
				deb.planet = nil
			end
		end
		for _, o in ipairs(movers) do
			if not o.dead and o.planet == p then
				toFly(o, o.dirV * Config.maxSpeed(o.r) * 0.8)
			end
		end
		p.model:Destroy()
		if mv.player then
			local alive = 0
			for _, pp in ipairs(planets) do
				if not pp.dead then
					alive += 1
				end
			end
			if alive == 0 then
				announce("🌌 全ての惑星を飲み込んだ！この銀河はあなたのものだ")
			end
		end
	end
end

----------------------------------------------------------------
-- 移動
----------------------------------------------------------------

local function updateMover(mv, dt)
	if mv.dead then
		return
	end
	mv.protect = math.max(0, mv.protect - dt)
	mv.jumpCd = math.max(0, mv.jumpCd - dt)
	mv.hookCd = math.max(0, mv.hookCd - dt)

	local maxV = Config.maxSpeed(mv.r)
	if mv.boost and mv.r > Config.START_R * 0.9 then
		maxV *= 1.75
		mv.r = radiusFromMass(math.max(massOf(Config.START_R * 0.8), massOf(mv.r) - massOf(mv.r) * 0.1 * dt))
	end

	if mv.state == "walk" then
		local p = mv.planet
		if not p or p.dead then
			toFly(mv, mv.dirV * maxV * 0.5)
		else
			local speedScale = 0
			if mv.hasTarget then
				local newHeading, distToTarget = SphereMath.steerToward(mv.dirV, mv.heading, mv.pos, mv.target, 3.4 * dt)
				mv.heading = newHeading
				speedScale = math.clamp(distToTarget / (mv.r * 2.5), 0, 1)
			end
			local R = p.r + mv.r * Config.SINK
			if speedScale > 0.02 then
				mv.dirV, mv.heading = SphereMath.advance(mv.dirV, mv.heading, maxV * speedScale * dt, R)
			end
			mv.pos = p.center + mv.dirV * R
			-- 足元の星を飲み込む（少しでも大きければ）
			if mv.r > p.r then
				drainPlanet(mv, p, dt)
			end
		end
	else
		-- 飛行
		mv.flyTime += dt
		local active = if mv.bot then (mv.hasTarget and mv.flyTime < 4) else mv.inputActive
		mv.flyIdle = if active then 0 else mv.flyIdle + dt
		local gravMul = 1 + math.min(mv.flyIdle * 0.9, 3.5)
		local gravCap = if active and not mv.dropping then Config.GRAV_CAP_ACTIVE else Config.GRAV_CAP_IDLE

		local nearestP, nearestD = nil, math.huge
		local nearestAnyP, nearestAnyD = nil, math.huge
		local influenced = false

		for _, p in ipairs(planets) do
			if not p.dead then
				local toC = p.center - mv.pos
				local d = math.max(toC.Magnitude, 1)
				if d - p.r < nearestAnyD then
					nearestAnyD = d - p.r
					nearestAnyP = p
				end
				if p.r > mv.r then
					if d < nearestD then
						nearestD = d
						nearestP = p
					end
					if d < p.r * 12 then
						influenced = true
						local acc = SphereMath.gravityAccel(p.r, d, Config.GRAV_K, gravMul, gravCap)
						mv.vel += toC / d * acc * dt
					end
					if d < p.r + mv.r * Config.SINK then
						landOn(mv, p)
						break
					end
				else
					-- 小さい星にも弱い引力・着地・極小なら接触吸収
					if d < p.r * 4 then
						local acc = math.min(2.5 * p.r * p.r / (d * d), 60)
						mv.vel += toC / d * acc * dt
					end
					if p.r > mv.r * Config.LAND_RATIO then
						if d < p.r + mv.r * Config.SINK then
							landOn(mv, p)
							break
						end
					elseif d < mv.r + p.r * 0.95 then
						drainPlanet(mv, p, dt)
						mv.vel *= 0.25 ^ dt
					end
				end
			end
		end

		if mv.state == "fly" then
			local canLand = nearestP ~= nil
			if mv.dropping and nearestAnyP then
				local toC = nearestAnyP.center - mv.pos
				local td = math.max(toC.Magnitude, 1)
				if nearestAnyP.r <= mv.r * Config.LAND_RATIO and td < mv.r + nearestAnyP.r * 0.9 then
					mv.dropping = false
					mv.vel *= 0.1
				else
					mv.vel = toC * (Config.dropSpeed(mv.r) / td)
				end
			else
				mv.dropping = false
				local ctrl = if active then 1 elseif canLand then math.clamp(1 - math.max(0, mv.flyIdle - 1) / 2, 0, 1) else 1
				if mv.hasTarget and ctrl > 0 then
					local toT = mv.target - mv.pos
					local l = toT.Magnitude
					if l > 1 then
						mv.vel += toT / l * maxV * (if active then 2.6 else 1.3) * ctrl * dt
					end
				end
				if canLand and not active and mv.flyIdle > 2.5 then
					mv.vel *= 0.6 ^ dt
				end
				if canLand and not influenced and not active then
					mv.vel += (nearestP.center - mv.pos).Unit * 30 * gravMul * dt
				end
				local vmax = maxV * 3.2 + 90
				if mv.vel.Magnitude > vmax then
					mv.vel = mv.vel.Unit * vmax
				end
			end
			mv.pos += mv.vel * dt

			-- 世界の端
			local px = math.clamp(mv.pos.X, 0, Config.WORLD_X)
			local py = math.clamp(mv.pos.Y, -Config.Y_SPAN, Config.Y_SPAN)
			local pz = math.clamp(mv.pos.Z, 0, Config.WORLD_Z)
			if px ~= mv.pos.X then
				mv.vel *= Vector3.new(-0.5, 1, 1)
			end
			if py ~= mv.pos.Y then
				mv.vel *= Vector3.new(1, -0.5, 1)
			end
			if pz ~= mv.pos.Z then
				mv.vel *= Vector3.new(1, 1, -0.5)
			end
			mv.pos = Vector3.new(px, py, pz)
		end
	end

	-- 小物の吸収（磁石つき）
	local reach = mv.r + 2
	local pullRange = mv.r * 2.4 + 12
	for _, deb in ipairs(debris) do
		if not deb.dead and mv.r > deb.r then
			local off = deb.pos - mv.pos
			if math.abs(off.X) <= pullRange and math.abs(off.Y) <= pullRange and math.abs(off.Z) <= pullRange then
				local dd = off.Magnitude
				if dd < reach then
					deb.dead = true
					grow(mv, massOf(deb.r) * 0.9)
					mv.eaten += 1
					mv.model:SetAttribute("EatPulse", (mv.model:GetAttribute("EatPulse") or 0) + 1)
					addStuck(mv, deb.model, deb.r)
				elseif dd < pullRange then
					local pull = 130 * (1 - dd / pullRange) * dt
					deb.pos -= off / dd * pull
					deb.planet = nil
					deb.model:PivotTo(CFrame.new(deb.pos) * deb.model:GetPivot().Rotation)
				end
			end
		end
	end
end

----------------------------------------------------------------
-- グラップラー（ベノムの舌）
----------------------------------------------------------------

local function fireHook(mv)
	if mv.hookCd > 0 or mv.hook or mv.dead then
		return
	end
	local range = mv.r * 6 + 150
	local target, best = nil, math.huge
	for _, o in ipairs(movers) do
		if o ~= mv and not o.dead and o.protect <= 0 and mv.r > o.r then
			local d = (o.pos - mv.pos).Magnitude
			if d < range and d < best then
				best = d
				target = o
			end
		end
	end
	if not target then
		mv.hookCd = 1
		return
	end
	-- ビジュアル（舌）
	local tip = Instance.new("Part")
	tip.Shape = Enum.PartType.Ball
	tip.Size = Vector3.new(1.2, 1.2, 1.2)
	tip.Color = Color3.fromRGB(230, 80, 120)
	tip.Material = Enum.Material.Neon
	tip.Anchored = true
	tip.CanCollide = false
	tip.CanQuery = false
	tip.Position = mv.pos
	tip.Parent = folders.fx
	local a1 = Instance.new("Attachment")
	a1.Parent = tip
	local beam = Instance.new("Beam")
	beam.Attachment0 = mv.model.PrimaryPart:FindFirstChildOfClass("Attachment")
	beam.Attachment1 = a1
	beam.Color = ColorSequence.new(Color3.fromRGB(200, 60, 100))
	beam.Width0 = math.max(mv.r * 0.25, 0.5)
	beam.Width1 = 0.4
	beam.FaceCamera = true
	beam.Parent = tip
	mv.hook = { phase = "fly", target = target, pos = mv.pos, age = 0, tip = tip }
	mv.hookCd = Config.HOOK_CD
end

local function updateHooks(dt)
	for _, mv in ipairs(movers) do
		local h = mv.hook
		if not h then
			continue
		end
		h.age += dt
		local t = h.target
		if mv.dead or t.dead or t.protect > 0 then
			h.tip:Destroy()
			mv.hook = nil
			continue
		end
		if h.phase == "fly" then
			local toT = t.pos - h.pos
			local d = toT.Magnitude
			if d < t.r + 6 then
				h.phase = "latched"
				h.age = 0
				if t.state == "walk" then
					toFly(t, (mv.pos - t.pos).Unit * 60)
				end
			elseif h.age > 1 then
				h.tip:Destroy()
				mv.hook = nil
				continue
			else
				h.pos += toT / math.max(d, 1) * 600 * dt
			end
		else
			h.pos = t.pos
			local dd = (mv.pos - t.pos).Magnitude
			if h.age > 3 or dd > mv.r * 6 + 260 then
				h.tip:Destroy()
				mv.hook = nil
				continue
			end
			if t.state == "walk" then
				toFly(t, (mv.pos - t.pos).Unit * 60)
			end
			t.vel += (mv.pos - t.pos).Unit * 550 * dt
			local reelMax = 260 + mv.r * 0.5
			if t.vel.Magnitude > reelMax then
				t.vel = t.vel.Unit * reelMax
			end
			t.flyIdle = 0
		end
		if mv.hook then
			h.tip.Position = h.pos
		end
	end
end

----------------------------------------------------------------
-- Bot AI
----------------------------------------------------------------

local function updateBotAI(mv, now)
	if now < mv.ai.decideAt then
		return
	end
	mv.ai.decideAt = now + rng:NextNumber(0.2, 0.45)
	mv.boost = false
	mv.hasTarget = false

	-- 1) 脅威から逃げる
	local threat, threatD = nil, math.huge
	for _, o in ipairs(movers) do
		if o ~= mv and not o.dead and o.protect <= 0 and o.r > mv.r then
			local d = (o.pos - mv.pos).Magnitude - o.r
			if d < 180 and d < threatD then
				threat = o
				threatD = d
			end
		end
	end
	if threat then
		mv.target = mv.pos + (mv.pos - threat.pos).Unit * 300
		mv.hasTarget = true
		mv.boost = threatD < 90 and mv.r > 6
		if mv.state == "walk" and threatD < 50 and mv.jumpCd <= 0 and rng:NextNumber() < 0.3 then
			toFly(mv, (mv.dirV + mv.heading * 0.8).Unit * Config.jumpSpeed(mv.r))
			mv.jumpCd = Config.JUMP_CD
		end
		return
	end

	-- 2) 獲物を狙う
	local prey, preyScore = nil, 0
	for _, o in ipairs(movers) do
		if o ~= mv and not o.dead and o.protect <= 0 and mv.r > o.r then
			local d = (o.pos - mv.pos).Magnitude
			if d < 320 then
				local score = massOf(o.r) / (d + 30)
				if score > preyScore then
					prey = o
					preyScore = score
				end
			end
		end
	end
	if prey then
		mv.target = prey.pos
		mv.hasTarget = true
		mv.boost = mv.r > 14 and rng:NextNumber() < 0.3
		if mv.hookCd <= 0 and not mv.hook and mv.r > prey.r * 1.4 and rng:NextNumber() < 0.3 then
			fireHook(mv)
		end
		return
	end

	-- 3) 飲み込める惑星へ
	if mv.state == "fly" or (mv.planet and mv.r > mv.planet.r) then
		local tp, tpd = nil, math.huge
		for _, p in ipairs(planets) do
			if not p.dead and mv.r > p.r then
				local d = (p.center - mv.pos).Magnitude
				if d < 1400 and d < tpd then
					tp = p
					tpd = d
				end
			end
		end
		if tp then
			mv.target = tp.center
			mv.hasTarget = true
			return
		end
	end

	-- 4) 近くの小物を拾う
	local best, bestScore = nil, 0
	for i = 1, #debris, 2 do
		local deb = debris[i]
		if not deb.dead and mv.r > deb.r then
			if mv.state ~= "walk" or deb.planet == mv.planet then
				local d = (deb.pos - mv.pos).Magnitude
				if d < 500 then
					local score = massOf(deb.r) / (d + 20)
					if score > bestScore then
						best = deb
						bestScore = score
					end
				end
			end
		end
	end
	if best then
		mv.target = best.pos
		mv.hasTarget = true
		return
	end

	-- 5) たまに移住ジャンプ
	if mv.state == "walk" and now > mv.ai.migrateAt then
		mv.ai.migrateAt = now + rng:NextNumber(25, 50)
		local others = {}
		for _, p in ipairs(planets) do
			if not p.dead and p ~= mv.planet and p.r > mv.r * 1.2 then
				table.insert(others, p)
			end
		end
		if #others > 0 and mv.jumpCd <= 0 then
			local tp = others[rng:NextInteger(1, #others)]
			local d = ((tp.center - mv.pos).Unit + mv.dirV * 0.5).Unit
			toFly(mv, d * Config.jumpSpeed(mv.r))
			mv.jumpCd = Config.JUMP_CD
			mv.target = tp.center
			mv.hasTarget = true
			return
		end
	end

	-- 6) ぶらぶら
	local wander = mv.heading * 100 + SphereMath.anyTangent(mv.dirV) * rng:NextNumber(-60, 60)
	mv.target = mv.pos + wander
	mv.hasTarget = true
end

----------------------------------------------------------------
-- 捕食（1 でも大きければ吸収）
----------------------------------------------------------------

local function resolveEating()
	for i = 1, #movers do
		local a = movers[i]
		if a.dead then
			continue
		end
		for j = i + 1, #movers do
			local b = movers[j]
			if b.dead then
				continue
			end
			local big = if a.r >= b.r then a else b
			local small = if big == a then b else a
			if big.r <= small.r or small.protect > 0 then
				continue
			end
			if (a.pos - b.pos).Magnitude < big.r then
				grow(big, massOf(small.r) * 0.82)
				big.eaten += 1
				big.model:SetAttribute("EatPulse", (big.model:GetAttribute("EatPulse") or 0) + 3)
				killMover(small, big)
			end
		end
	end
end

----------------------------------------------------------------
-- 世界の維持
----------------------------------------------------------------

local function maintainWorld()
	-- 配列の掃除
	for i = #debris, 1, -1 do
		if debris[i].dead then
			table.remove(debris, i)
		end
	end
	for i = #movers, 1, -1 do
		if movers[i].dead then
			table.remove(movers, i)
		end
	end
	for i = #planets, 1, -1 do
		if planets[i].dead then
			table.remove(planets, i)
		end
	end

	local biggest = 0
	for _, mv in ipairs(movers) do
		biggest = math.max(biggest, mv.r)
	end

	-- 小物の補充
	local target = Config.FREE_DEBRIS + #planets * Config.DEBRIS_PER_PLANET
	local missing = math.min(target - #debris, 14)
	for _ = 1, missing do
		if #planets > 0 and rng:NextNumber() < 0.7 then
			local p = planets[rng:NextInteger(1, #planets)]
			table.insert(debris, WorldBuilder.spawnDebrisOnPlanet(folders.debris, p, if rng:NextNumber() < 0.3 then 2 else 1))
		else
			table.insert(debris, WorldBuilder.spawnFreeDebris(folders.debris))
		end
	end

	-- 惑星の補充（王者が育ちすぎたら止めて「食い尽くし」エンドゲーム）
	local endgame = biggest >= Config.ENDGAME_R
	if not endgame and #planets < Config.PLANET_COUNT - 2 then
		local roll = rng:NextNumber()
		local r = if roll < 0.4 then rng:NextNumber(26, 55) elseif roll < 0.75 then rng:NextNumber(55, 95) else rng:NextNumber(95, 150)
		local x, z = WorldBuilder.findSpot(planets, r)
		local p = WorldBuilder.spawnPlanet(folders.planets, r, x, z)
		table.insert(planets, p)
		for _ = 1, Config.DEBRIS_PER_PLANET do
			table.insert(debris, WorldBuilder.spawnDebrisOnPlanet(folders.debris, p, if rng:NextNumber() < 0.3 then 2 else 1))
		end
	end

	-- 食べ頃の星の供給
	if not endgame and biggest > 40 and #planets < Config.PLANET_COUNT + 5 then
		local snacks = 0
		for _, p in ipairs(planets) do
			if p.r < biggest * 0.95 and p.r > biggest * 0.25 then
				snacks += 1
			end
		end
		if snacks < 3 then
			local r = math.clamp(biggest * rng:NextNumber(0.4, 0.8), 24, 170)
			local x, z = WorldBuilder.findSpot(planets, r)
			local p = WorldBuilder.spawnPlanet(folders.planets, r, x, z)
			table.insert(planets, p)
			for _ = 1, Config.DEBRIS_PER_PLANET // 2 do
				table.insert(debris, WorldBuilder.spawnDebrisOnPlanet(folders.debris, p, 1))
			end
		end
	end

	-- 銀河の再誕
	if #planets == 0 then
		galaxyRebirth += 1
		if galaxyRebirth >= Config.GALAXY_REBIRTH_DELAY then
			galaxyRebirth = 0
			for i = 1, Config.PLANET_COUNT do
				local r = WorldBuilder.initialPlanetRadius(i)
				local x, z = WorldBuilder.findSpot(planets, r)
				local p = WorldBuilder.spawnPlanet(folders.planets, r, x, z)
				table.insert(planets, p)
			end
			announce("✨ 新しい銀河が生まれた！")
		end
	else
		galaxyRebirth = 0
	end

	-- Bot の補充
	local botCount = 0
	for _, mv in ipairs(movers) do
		if mv.bot then
			botCount += 1
		end
	end
	if botCount < Config.BOT_COUNT then
		spawnBot()
	end
end

----------------------------------------------------------------
-- プレイヤー入力の適用
----------------------------------------------------------------

local function applyInput(mv)
	local inp = mv.input
	if not inp then
		mv.hasTarget = false
		mv.inputActive = false
		mv.boost = false
		return
	end
	mv.boost = inp.boost == true
	mv.inputActive = inp.active == true

	if inp.jump and mv.state == "walk" and mv.jumpCd <= 0 and typeof(inp.jumpDir) == "Vector3" and inp.jumpDir.Magnitude > 0.5 then
		local loss = massOf(mv.r) * 0.04
		mv.r = radiusFromMass(math.max(massOf(Config.START_R * 0.8), massOf(mv.r) - loss))
		toFly(mv, inp.jumpDir.Unit * Config.jumpSpeed(mv.r))
		mv.jumpCd = Config.JUMP_CD
	end
	inp.jump = nil

	if inp.drop and mv.state == "fly" then
		mv.dropping = true
	end
	inp.drop = nil

	if inp.hook then
		fireHook(mv)
	end
	inp.hook = nil

	if typeof(inp.kb) == "Vector3" and inp.kb.Magnitude > 0.1 then
		-- WASD: ワールド空間の希望方向
		mv.target = mv.pos + inp.kb.Unit * 200
		mv.hasTarget = true
	elseif typeof(inp.o) == "Vector3" and typeof(inp.d) == "Vector3" and inp.d.Magnitude > 0.5 then
		local o, d = inp.o, inp.d.Unit
		if mv.state == "walk" and mv.planet then
			local R = mv.planet.r + mv.r * Config.SINK
			local t = SphereMath.raySphere(o, d, mv.planet.center, R)
			if t > 0 then
				mv.target = o + d * t
			else
				mv.target = o + d * 500
			end
		else
			mv.target = o + d * 500
		end
		mv.hasTarget = true
	else
		mv.hasTarget = false
	end
end

----------------------------------------------------------------
-- ワールドへの反映
----------------------------------------------------------------

local stuckTick = 0

local function applyToWorld(dt)
	stuckTick += 1
	for _, mv in ipairs(movers) do
		if mv.dead or not mv.model or not mv.model.Parent then
			continue
		end
		-- 「上」ベクトルをなめらかに
		local upTarget = if mv.state == "walk" then mv.dirV
			elseif mv.vel.Magnitude > 4 then mv.upV:Lerp((mv.upV + mv.vel.Unit * 0.2).Unit, 0.5)
			else mv.upV
		mv.upV = mv.upV:Lerp(upTarget, math.min(1, dt * 4)).Unit

		local look = if mv.state == "walk" then mv.heading
			elseif mv.vel.Magnitude > 4 then mv.vel.Unit
			else mv.heading
		-- up と look が平行になるのを避ける
		if math.abs(look:Dot(mv.upV)) > 0.98 then
			look = SphereMath.anyTangent(mv.upV)
		end
		mv.model:PivotTo(CFrame.lookAt(mv.pos, mv.pos + look, mv.upV))

		-- サイズ反映（ScaleTo は差が出たときだけ）
		local shown = mv.model:GetAttribute("R") or 1
		if math.abs(shown - mv.r) / math.max(mv.r, 1) > 0.02 then
			pcall(function()
				mv.model:ScaleTo(mv.r)
			end)
			mv.model:SetAttribute("R", mv.r)
			BlobFactory.applyStage(mv.model, mv.r)
		end
		mv.model:SetAttribute("Speed", if mv.state == "walk" then Config.maxSpeed(mv.r) else mv.vel.Magnitude)
		mv.model:SetAttribute("State", mv.state)
		mv.model:SetAttribute("Protect", mv.protect > 0)

		-- プレイヤーの HUD 用
		if mv.player then
			mv.player:SetAttribute("R", mv.r)
			mv.player:SetAttribute("JumpCd", mv.jumpCd)
			mv.player:SetAttribute("HookCd", mv.hookCd)
			mv.player:SetAttribute("Eaten", mv.eaten)
		end

		-- 刺さった吸収物を沈めていく（20Hz 相当で十分）
		if stuckTick % 2 == 0 then
			local blobCF = mv.model:GetPivot()
			for k = #mv.stuck, 1, -1 do
				local s = mv.stuck[k]
				s.age += dt * 2
				if s.age >= Config.STUCK_LIFE then
					s.model:Destroy()
					table.remove(mv.stuck, k)
				else
					local sink = (s.age / Config.STUCK_LIFE) * (s.r * 2 + mv.r * 0.4)
					local offset = s.dir * math.max(mv.r * 0.95 - sink, 0)
					local wpos = blobCF.Position + offset
					s.model:PivotTo(CFrame.lookAt(wpos, wpos + SphereMath.anyTangent(s.dir), s.dir) * CFrame.Angles(0, s.yaw, 0))
				end
			end
		end
	end
end

----------------------------------------------------------------
-- 公開 API
----------------------------------------------------------------

function Simulation.init(f, r)
	folders = f
	remotes = r
	WorldBuilder.setupLighting()
	WorldBuilder.buildStars(workspace)
	for i = 1, Config.PLANET_COUNT do
		local pr = WorldBuilder.initialPlanetRadius(i)
		local x, z = WorldBuilder.findSpot(planets, pr)
		local p = WorldBuilder.spawnPlanet(folders.planets, pr, x, z)
		table.insert(planets, p)
		for _ = 1, Config.DEBRIS_PER_PLANET do
			local tier = if p.r > 110 and rng:NextNumber() < 0.25 then 3 elseif rng:NextNumber() < 0.35 then 2 else 1
			table.insert(debris, WorldBuilder.spawnDebrisOnPlanet(folders.debris, p, tier))
		end
	end
	for _ = 1, Config.FREE_DEBRIS do
		table.insert(debris, WorldBuilder.spawnFreeDebris(folders.debris))
	end
	for _ = 1, Config.BOT_COUNT do
		local mv = spawnBot()
		-- コールドスタート対策: Bot をあらかじめ育てておく
		mv.r = rng:NextNumber(3, 18)
		mv.maxR = mv.r
	end
end

function Simulation.step(dt)
	local now = os.clock()
	for _, mv in ipairs(movers) do
		if mv.bot then
			updateBotAI(mv, now)
		else
			applyInput(mv)
		end
		updateMover(mv, dt)
	end
	updateHooks(dt)
	resolveEating()
	maintainTimer += dt
	if maintainTimer >= 1 then
		maintainTimer = 0
		maintainWorld()
	end
	applyToWorld(dt)
end

function Simulation.spawnPlayerBlob(player: Player)
	if byPlayer[player] then
		return
	end
	local name = player.DisplayName
	local mv = createMover({ r = Config.START_R, name = name, bot = false, player = player })
	byPlayer[player] = mv
end

function Simulation.handleInput(player: Player, data)
	local mv = byPlayer[player]
	if not mv or mv.dead or typeof(data) ~= "table" then
		return
	end
	-- イベント系フラグは上書きでなくマージ（取りこぼし防止）
	local prev = mv.input
	if prev then
		data.jump = data.jump or prev.jump
		data.drop = data.drop or prev.drop
		data.hook = data.hook or prev.hook
	end
	mv.input = data
end

function Simulation.removePlayer(player: Player)
	local mv = byPlayer[player]
	if mv and not mv.dead then
		mv.dead = true
		if mv.model then
			mv.model:Destroy()
		end
	end
	byPlayer[player] = nil
end

return Simulation
