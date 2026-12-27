--!nonstrict
-- 惑星・小物・星空・ライティングの生成
local Config = require(game.ReplicatedStorage.Shared.Config)
local SphereMath = require(game.ReplicatedStorage.Shared.SphereMath)
local Props = require(script.Parent.Props)

local WorldBuilder = {}
local rng = Random.new()

local PLANET_PALETTES = {
	{ Color3.fromRGB(120, 200, 140), Color3.fromRGB(80, 160, 110) },   -- 草原
	{ Color3.fromRGB(240, 170, 110), Color3.fromRGB(200, 120, 80) },   -- 砂漠
	{ Color3.fromRGB(130, 170, 240), Color3.fromRGB(90, 120, 200) },   -- 海
	{ Color3.fromRGB(230, 230, 245), Color3.fromRGB(180, 190, 220) },  -- 雪
	{ Color3.fromRGB(220, 130, 200), Color3.fromRGB(170, 90, 160) },   -- キャンディ
	{ Color3.fromRGB(255, 205, 120), Color3.fromRGB(220, 160, 80) },   -- チーズ
	{ Color3.fromRGB(150, 230, 230), Color3.fromRGB(100, 190, 190) },  -- ミント
}

local function deco(parent, props)
	local p = Instance.new("Part")
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.CastShadow = false
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Material = Enum.Material.SmoothPlastic
	for k, v in pairs(props) do
		p[k] = v
	end
	p.Parent = parent
	return p
end

function WorldBuilder.setupLighting()
	local Lighting = game:GetService("Lighting")
	Lighting.ClockTime = 0
	Lighting.Ambient = Color3.fromRGB(70, 75, 110)
	Lighting.OutdoorAmbient = Color3.fromRGB(60, 60, 95)
	Lighting.Brightness = 2
	Lighting.GlobalShadows = true
	Lighting.FogEnd = 100000

	local bloom = Instance.new("BloomEffect")
	bloom.Intensity = 0.6
	bloom.Size = 32
	bloom.Threshold = 1.1
	bloom.Parent = Lighting

	local cc = Instance.new("ColorCorrectionEffect")
	cc.Saturation = 0.15
	cc.Contrast = 0.08
	cc.TintColor = Color3.fromRGB(255, 250, 255)
	cc.Parent = Lighting
end

function WorldBuilder.buildStars(parent: Instance)
	local folder = Instance.new("Folder")
	folder.Name = "Stars"
	folder.Parent = parent
	local cx = Config.WORLD_X / 2
	local cz = Config.WORLD_Z / 2
	for _ = 1, 350 do
		local dir = SphereMath.randomDir(rng)
		local dist = rng:NextNumber(3500, 6500)
		local s = rng:NextNumber(2, 7)
		deco(folder, {
			Shape = Enum.PartType.Ball,
			Size = Vector3.new(s, s, s),
			Color = Color3.fromRGB(255, 255, rng:NextInteger(210, 255)),
			Material = Enum.Material.Neon,
			Position = Vector3.new(cx, 0, cz) + dir * dist,
		})
	end
	-- 星雲（巨大な半透明の球）
	for _ = 1, 5 do
		local dir = SphereMath.randomDir(rng)
		local s = rng:NextNumber(900, 1800)
		deco(folder, {
			Shape = Enum.PartType.Ball,
			Size = Vector3.new(s, s, s),
			Color = ({
				Color3.fromRGB(120, 60, 200),
				Color3.fromRGB(60, 90, 220),
				Color3.fromRGB(200, 60, 140),
			})[rng:NextInteger(1, 3)],
			Material = Enum.Material.ForceField,
			Transparency = 0.82,
			Position = Vector3.new(cx, 0, cz) + dir * rng:NextNumber(4200, 5600),
		})
	end
end

-- 惑星を 1 つ生成。戻り値: planet テーブル
function WorldBuilder.spawnPlanet(parent: Instance, r: number, x: number, z: number)
	local palette = PLANET_PALETTES[rng:NextInteger(1, #PLANET_PALETTES)]
	local center = Vector3.new(x, 0, z)

	local model = Instance.new("Model")
	model.Name = "Planet"

	local ballPart = deco(model, {
		Name = "Surface",
		Shape = Enum.PartType.Ball,
		Size = Vector3.new(r * 2, r * 2, r * 2),
		Color = palette[1],
		Material = Enum.Material.SmoothPlastic,
		Position = center,
	})
	model.PrimaryPart = ballPart

	-- 大陸（埋め込んだ潰れ球）
	for _ = 1, rng:NextInteger(3, 6) do
		local dir = SphereMath.randomDir(rng)
		local s = r * rng:NextNumber(0.5, 1.1)
		deco(model, {
			Shape = Enum.PartType.Ball,
			Size = Vector3.new(s, s * 0.35, s),
			Color = palette[2],
			CFrame = CFrame.lookAt(center + dir * r * 0.93, center) * CFrame.Angles(math.rad(90), 0, 0),
		})
	end

	-- 環
	local hasRing = rng:NextNumber() < 0.35
	if hasRing then
		deco(model, {
			Shape = Enum.PartType.Cylinder,
			Size = Vector3.new(0.6, r * 3.6, r * 3.6),
			Color = Color3.fromRGB(255, 230, 180),
			Material = Enum.Material.Neon,
			Transparency = 0.72,
			CFrame = CFrame.new(center) * CFrame.Angles(math.rad(rng:NextNumber(-25, 25)), 0, math.rad(90 + rng:NextNumber(-15, 15))),
		})
	end

	model.Parent = parent
	return {
		model = model,
		center = center,
		r = r,
		baseR = r,
		dead = false,
	}
end

-- 惑星表面に小物を置く
function WorldBuilder.spawnDebrisOnPlanet(parent: Instance, planet, tier: number)
	local kind, scale = Props.randomKind(tier)
	local m = Props.build(kind, scale)
	local dir = SphereMath.randomDir(rng)
	local tangent = SphereMath.anyTangent(dir)
	local pos = planet.center + dir * planet.r
	m:PivotTo(CFrame.lookAt(pos, pos + tangent, dir))
	m.Parent = parent
	return {
		model = m,
		planet = planet,
		dir = dir,
		pos = pos + dir * Props.radiusFor(tier, scale) * 0.5,
		r = Props.radiusFor(tier, scale),
		dead = false,
	}
end

-- 宇宙空間に浮く小物
function WorldBuilder.spawnFreeDebris(parent: Instance)
	local roll = rng:NextNumber()
	local tier = if roll < 0.7 then 1 elseif roll < 0.93 then 2 else 3
	local kind, scale = Props.randomKind(tier)
	local m = Props.build(kind, scale)
	local pos = Vector3.new(
		rng:NextNumber(60, Config.WORLD_X - 60),
		rng:NextNumber(-200, 200),
		rng:NextNumber(60, Config.WORLD_Z - 60)
	)
	m:PivotTo(CFrame.new(pos) * CFrame.Angles(rng:NextNumber(0, 3), rng:NextNumber(0, 6), rng:NextNumber(0, 3)))
	m.Parent = parent
	return {
		model = m,
		planet = nil,
		dir = nil,
		pos = pos,
		r = Props.radiusFor(tier, scale),
		dead = false,
	}
end

-- 既存の惑星と重ならない場所を探す
function WorldBuilder.findSpot(planets, r: number): (number, number)
	for _ = 1, 200 do
		local x = rng:NextNumber(r + 150, Config.WORLD_X - r - 150)
		local z = rng:NextNumber(r + 150, Config.WORLD_Z - r - 150)
		local ok = true
		for _, p in ipairs(planets) do
			if not p.dead then
				local dx = p.center.X - x
				local dz = p.center.Z - z
				if math.sqrt(dx * dx + dz * dz) < p.r + r + Config.PLANET_GAP then
					ok = false
					break
				end
			end
		end
		if ok then
			return x, z
		end
	end
	return rng:NextNumber(200, Config.WORLD_X - 200), rng:NextNumber(200, Config.WORLD_Z - 200)
end

function WorldBuilder.initialPlanetRadius(i: number): number
	if i <= 5 then
		return rng:NextNumber(26, 55)
	elseif i <= 10 then
		return rng:NextNumber(55, 95)
	end
	return rng:NextNumber(95, 150)
end

return WorldBuilder
