--!nonstrict
-- 吸収オブジェクト（塊魂風の日用品・生き物・建物）をパーツからプロシージャル生成。
-- 絵文字スプライトの代わりに本物の 3D モデルを使う。
local Props = {}

local rng = Random.new()

local function mk(parent: Instance, props): BasePart
	local p = Instance.new("Part")
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.CastShadow = false
	p.Material = Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	for k, v in pairs(props) do
		p[k] = v
	end
	p.Parent = parent
	return p
end

local function ball(parent, size, color, cf, material)
	return mk(parent, {
		Shape = Enum.PartType.Ball,
		Size = Vector3.new(size, size, size),
		Color = color,
		CFrame = cf,
		Material = material or Enum.Material.SmoothPlastic,
	})
end

local function cyl(parent, h, d, color, cf, material)
	return mk(parent, {
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(h, d, d),
		Color = color,
		CFrame = cf * CFrame.Angles(0, 0, math.rad(90)), -- 縦向き
		Material = material or Enum.Material.SmoothPlastic,
	})
end

local function box(parent, sx, sy, sz, color, cf, material)
	return mk(parent, {
		Size = Vector3.new(sx, sy, sz),
		Color = color,
		CFrame = cf,
		Material = material or Enum.Material.SmoothPlastic,
	})
end

local function wedge(parent, sx, sy, sz, color, cf)
	local p = Instance.new("WedgePart")
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.CastShadow = false
	p.Material = Enum.Material.SmoothPlastic
	p.Size = Vector3.new(sx, sy, sz)
	p.Color = color
	p.CFrame = cf
	p.Parent = parent
	return p
end

-- 各ビルダーは原点に +Y 向きに立つモデルを作る。s = 全体スケール。
local builders = {}

builders.Tree = function(m, s)
	cyl(m, 1.4 * s, 0.45 * s, Color3.fromRGB(125, 82, 54), CFrame.new(0, 0.7 * s, 0))
	ball(m, 1.6 * s, Color3.fromRGB(70, 180, 90), CFrame.new(0, 1.9 * s, 0))
	ball(m, 1.1 * s, Color3.fromRGB(85, 200, 100), CFrame.new(0.35 * s, 2.5 * s, 0.1 * s))
end

builders.House = function(m, s)
	box(m, 2.2 * s, 1.6 * s, 1.8 * s, Color3.fromRGB(255, 230, 190), CFrame.new(0, 0.8 * s, 0))
	wedge(m, 1.8 * s, 1.0 * s, 2.4 * s, Color3.fromRGB(214, 80, 70), CFrame.new(0, 2.1 * s, 0))
	box(m, 0.5 * s, 0.8 * s, 0.1 * s, Color3.fromRGB(120, 72, 40), CFrame.new(0, 0.4 * s, 0.92 * s))
end

builders.Car = function(m, s)
	box(m, 2.4 * s, 0.6 * s, 1.2 * s, Color3.fromRGB(255, 120, 90), CFrame.new(0, 0.6 * s, 0))
	box(m, 1.2 * s, 0.55 * s, 1.1 * s, Color3.fromRGB(170, 225, 255), CFrame.new(-0.1 * s, 1.15 * s, 0))
	for _, x in ipairs({ -0.8, 0.8 }) do
		for _, z in ipairs({ -0.62, 0.62 }) do
			mk(m, {
				Shape = Enum.PartType.Cylinder,
				Size = Vector3.new(0.22 * s, 0.55 * s, 0.55 * s),
				Color = Color3.fromRGB(35, 35, 40),
				CFrame = CFrame.new(x * s, 0.3 * s, z * s) * CFrame.Angles(math.rad(90), 0, 0),
			})
		end
	end
end

builders.Cow = function(m, s)
	box(m, 1.8 * s, 1.0 * s, 1.0 * s, Color3.fromRGB(245, 245, 245), CFrame.new(0, 0.95 * s, 0))
	box(m, 0.7 * s, 0.6 * s, 0.7 * s, Color3.fromRGB(245, 245, 245), CFrame.new(1.05 * s, 1.45 * s, 0))
	box(m, 0.5 * s, 0.3 * s, 0.4 * s, Color3.fromRGB(255, 170, 190), CFrame.new(1.35 * s, 1.3 * s, 0))
	ball(m, 0.5 * s, Color3.fromRGB(40, 40, 40), CFrame.new(-0.3 * s, 1.1 * s, 0.42 * s))
	for _, x in ipairs({ -0.6, 0.6 }) do
		for _, z in ipairs({ -0.3, 0.3 }) do
			box(m, 0.25 * s, 0.9 * s, 0.25 * s, Color3.fromRGB(230, 230, 230), CFrame.new(x * s, 0.45 * s, z * s))
		end
	end
end

builders.Snowman = function(m, s)
	ball(m, 1.6 * s, Color3.fromRGB(250, 250, 255), CFrame.new(0, 0.8 * s, 0))
	ball(m, 1.1 * s, Color3.fromRGB(250, 250, 255), CFrame.new(0, 1.9 * s, 0))
	box(m, 0.15 * s, 0.15 * s, 0.6 * s, Color3.fromRGB(255, 140, 40), CFrame.new(0, 1.95 * s, 0.5 * s))
	cyl(m, 0.4 * s, 0.7 * s, Color3.fromRGB(30, 30, 34), CFrame.new(0, 2.6 * s, 0))
end

builders.Rocket = function(m, s)
	cyl(m, 2.4 * s, 0.9 * s, Color3.fromRGB(235, 240, 245), CFrame.new(0, 1.4 * s, 0))
	ball(m, 0.9 * s, Color3.fromRGB(230, 70, 60), CFrame.new(0, 2.7 * s, 0))
	for _, a in ipairs({ 0, 120, 240 }) do
		local rad = math.rad(a)
		wedge(m, 0.15 * s, 0.9 * s, 0.7 * s, Color3.fromRGB(230, 70, 60),
			CFrame.new(math.cos(rad) * 0.5 * s, 0.45 * s, math.sin(rad) * 0.5 * s) * CFrame.Angles(0, -rad + math.rad(90), 0))
	end
	ball(m, 0.5 * s, Color3.fromRGB(255, 200, 80), CFrame.new(0, 0.1 * s, 0), Enum.Material.Neon)
end

builders.Torii = function(m, s)
	local red = Color3.fromRGB(214, 55, 45)
	box(m, 0.3 * s, 2.0 * s, 0.3 * s, red, CFrame.new(-0.9 * s, 1.0 * s, 0))
	box(m, 0.3 * s, 2.0 * s, 0.3 * s, red, CFrame.new(0.9 * s, 1.0 * s, 0))
	box(m, 2.8 * s, 0.3 * s, 0.4 * s, red, CFrame.new(0, 2.15 * s, 0))
	box(m, 2.2 * s, 0.22 * s, 0.3 * s, red, CFrame.new(0, 1.6 * s, 0))
end

builders.Mushroom = function(m, s)
	cyl(m, 0.8 * s, 0.5 * s, Color3.fromRGB(250, 240, 220), CFrame.new(0, 0.4 * s, 0))
	ball(m, 1.3 * s, Color3.fromRGB(230, 60, 60), CFrame.new(0, 1.0 * s, 0))
	ball(m, 0.3 * s, Color3.fromRGB(255, 255, 255), CFrame.new(0.35 * s, 1.25 * s, 0.3 * s))
end

builders.Crystal = function(m, s)
	for i = 1, 3 do
		local a = i * 2.1
		box(m, 0.4 * s, (1.0 + i * 0.4) * s, 0.4 * s, Color3.fromRGB(150, 220, 255),
			CFrame.new(math.cos(a) * 0.3 * s, (0.5 + i * 0.2) * s, math.sin(a) * 0.3 * s)
				* CFrame.Angles(math.rad(rng:NextNumber(-15, 15)), a, math.rad(rng:NextNumber(-15, 15))),
			Enum.Material.Neon)
	end
end

builders.Lamp = function(m, s)
	cyl(m, 2.2 * s, 0.2 * s, Color3.fromRGB(60, 65, 75), CFrame.new(0, 1.1 * s, 0))
	ball(m, 0.6 * s, Color3.fromRGB(255, 235, 150), CFrame.new(0, 2.4 * s, 0), Enum.Material.Neon)
end

builders.Flower = function(m, s)
	cyl(m, 1.0 * s, 0.12 * s, Color3.fromRGB(90, 180, 80), CFrame.new(0, 0.5 * s, 0))
	ball(m, 0.4 * s, Color3.fromRGB(255, 210, 70), CFrame.new(0, 1.1 * s, 0))
	for _, a in ipairs({ 0, 72, 144, 216, 288 }) do
		local rad = math.rad(a)
		ball(m, 0.4 * s, Color3.fromRGB(255, 130, 190), CFrame.new(math.cos(rad) * 0.33 * s, 1.1 * s, math.sin(rad) * 0.33 * s))
	end
end

builders.UFO = function(m, s)
	mk(m, {
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(0.5 * s, 2.4 * s, 2.4 * s),
		Color = Color3.fromRGB(170, 180, 200),
		CFrame = CFrame.new(0, 0.9 * s, 0) * CFrame.Angles(0, 0, math.rad(90)),
		Material = Enum.Material.Metal,
	})
	ball(m, 1.0 * s, Color3.fromRGB(140, 255, 210), CFrame.new(0, 1.4 * s, 0), Enum.Material.Neon)
	for _, a in ipairs({ 0, 90, 180, 270 }) do
		local rad = math.rad(a)
		ball(m, 0.3 * s, Color3.fromRGB(255, 220, 90), CFrame.new(math.cos(rad) * 0.95 * s, 0.85 * s, math.sin(rad) * 0.95 * s), Enum.Material.Neon)
	end
end

builders.Rock = function(m, s)
	box(m, 1.2 * s, 0.9 * s, 1.0 * s, Color3.fromRGB(130, 130, 140), CFrame.new(0, 0.45 * s, 0) * CFrame.Angles(0.2, 0.7, 0.1), Enum.Material.Slate)
	box(m, 0.7 * s, 0.6 * s, 0.7 * s, Color3.fromRGB(150, 150, 160), CFrame.new(0.4 * s, 0.9 * s, 0.2 * s) * CFrame.Angles(0.4, 0.2, 0.3), Enum.Material.Slate)
end

builders.Cone = function(m, s)
	cyl(m, 0.2 * s, 1.1 * s, Color3.fromRGB(255, 130, 50), CFrame.new(0, 0.1 * s, 0))
	ball(m, 0.8 * s, Color3.fromRGB(255, 130, 50), CFrame.new(0, 0.65 * s, 0))
	ball(m, 0.45 * s, Color3.fromRGB(255, 255, 255), CFrame.new(0, 1.0 * s, 0))
end

builders.Windmill = function(m, s)
	box(m, 0.8 * s, 2.4 * s, 0.8 * s, Color3.fromRGB(240, 235, 225), CFrame.new(0, 1.2 * s, 0))
	for _, a in ipairs({ 0, 90, 180, 270 }) do
		local rad = math.rad(a)
		box(m, 0.25 * s, 1.4 * s, 0.05 * s, Color3.fromRGB(150, 110, 70),
			CFrame.new(0, 2.4 * s, 0.5 * s) * CFrame.Angles(0, 0, rad) * CFrame.new(0, 0.7 * s, 0))
	end
end

-- サイズ帯ごとのプール
Props.Tiers = {
	{ names = { "Flower", "Mushroom", "Rock", "Cone", "Crystal" }, sMin = 0.5, sMax = 1.0 },
	{ names = { "Tree", "Snowman", "Cow", "Lamp" }, sMin = 0.9, sMax = 1.6 },
	{ names = { "House", "Car", "Torii", "Rocket", "UFO", "Windmill" }, sMin = 1.3, sMax = 2.2 },
}

-- kind と scale からモデルを作る。PrimaryPart は不可視の "Root"（原点・足元）。
function Props.build(kind: string, scale: number): Model
	local m = Instance.new("Model")
	m.Name = kind
	local root = mk(m, {
		Name = "Root",
		Size = Vector3.new(0.2, 0.2, 0.2),
		Transparency = 1,
		CFrame = CFrame.new(0, 0, 0),
	})
	m.PrimaryPart = root
	local b = builders[kind]
	if b then
		b(m, scale)
	else
		ball(m, scale, Color3.fromRGB(255, 220, 120), CFrame.new(0, scale * 0.5, 0))
	end
	return m
end

function Props.randomKind(tier: number): (string, number)
	local t = Props.Tiers[math.clamp(tier, 1, 3)]
	local name = t.names[rng:NextInteger(1, #t.names)]
	return name, rng:NextNumber(t.sMin, t.sMax)
end

-- 吸収判定用の概算半径
function Props.radiusFor(tier: number, scale: number): number
	return ({ 0.8, 1.4, 2.2 })[math.clamp(tier, 1, 3)] * scale
end

return Props
