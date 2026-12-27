--!nonstrict
-- ベノム風ブロブのモデル生成。
-- 本体は半径 1 で作り、Model:ScaleTo(r) でサイズを変える。
-- 触手のうねうね・滴りなどの「動く見た目」はクライアント側 (BlobCosmetics) が足す。
local CollectionService = game:GetService("CollectionService")
local Stages = require(game.ReplicatedStorage.Shared.Stages)

local BlobFactory = {}

local function part(parent, props): BasePart
	local p = Instance.new("Part")
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.CastShadow = false
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	for k, v in pairs(props) do
		p[k] = v
	end
	p.Parent = parent
	return p
end

function BlobFactory.create(displayName: string, isBot: boolean): Model
	local m = Instance.new("Model")
	m.Name = displayName

	local root = part(m, {
		Name = "Root",
		Size = Vector3.new(0.4, 0.4, 0.4),
		Transparency = 1,
		CFrame = CFrame.new(),
	})
	m.PrimaryPart = root

	-- 本体：黒いネバネバ（ガラス質の黒 + 内側の脈動コア）
	local body = part(m, {
		Name = "Body",
		Shape = Enum.PartType.Ball,
		Size = Vector3.new(2, 2, 2),
		Color = Color3.fromRGB(16, 14, 20),
		Material = Enum.Material.Glass,
		Transparency = 0.08,
		Reflectance = 0.25,
		CFrame = CFrame.new(),
	})

	part(m, {
		Name = "Core",
		Shape = Enum.PartType.Ball,
		Size = Vector3.new(1.1, 1.1, 1.1),
		Color = Color3.fromRGB(140, 20, 40),
		Material = Enum.Material.Neon,
		Transparency = 0.25,
		CFrame = CFrame.new(),
	})

	-- ベノムの白い目（前方 = -Z）
	for _, side in ipairs({ -1, 1 }) do
		part(m, {
			Name = "Eye",
			Size = Vector3.new(0.52, 0.16, 0.1),
			Color = Color3.fromRGB(245, 248, 255),
			Material = Enum.Material.Neon,
			CFrame = CFrame.new(side * 0.42, 0.42, -0.78)
				* CFrame.Angles(math.rad(-24), math.rad(side * 28), math.rad(side * 38)),
		})
	end

	-- ネバネバの軌跡
	local a0 = Instance.new("Attachment")
	a0.Position = Vector3.new(0, -0.6, 0.6)
	a0.Parent = root
	local a1 = Instance.new("Attachment")
	a1.Position = Vector3.new(0, -0.9, -0.6)
	a1.Parent = root
	local trail = Instance.new("Trail")
	trail.Attachment0 = a0
	trail.Attachment1 = a1
	trail.Color = ColorSequence.new(Color3.fromRGB(30, 10, 40), Color3.fromRGB(5, 5, 8))
	trail.Transparency = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 0.35),
		NumberSequenceKeypoint.new(1, 1),
	})
	trail.Lifetime = 0.9
	trail.WidthScale = NumberSequence.new(1, 0.1)
	trail.FaceCamera = true
	trail.Parent = root

	-- 滴るゴキブリ色……ではなく黒いしずく
	local drip = Instance.new("ParticleEmitter")
	drip.Name = "Drip"
	drip.Texture = "rbxasset://textures/particles/smoke_main.dds"
	drip.Color = ColorSequence.new(Color3.fromRGB(20, 8, 26))
	drip.Size = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 0.35),
		NumberSequenceKeypoint.new(1, 0.05),
	})
	drip.Transparency = NumberSequence.new(0.25, 1)
	drip.Rate = 10
	drip.Lifetime = NumberRange.new(0.6, 1.2)
	drip.Speed = NumberRange.new(0.4, 1.2)
	drip.Acceleration = Vector3.new(0, -3, 0)
	drip.Parent = body

	-- 名前タグ（Adornee の大きさ基準でオフセットするので ScaleTo に追従する）
	local gui = Instance.new("BillboardGui")
	gui.Name = "NameTag"
	gui.Adornee = body
	gui.Size = UDim2.fromOffset(220, 44)
	gui.ExtentsOffsetWorldSpace = Vector3.new(0, 1.6, 0)
	gui.AlwaysOnTop = true
	gui.MaxDistance = 900
	gui.Parent = root
	local label = Instance.new("TextLabel")
	label.Name = "Label"
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Font = Enum.Font.FredokaOne
	label.TextScaled = true
	label.TextColor3 = Color3.fromRGB(240, 240, 255)
	label.TextStrokeTransparency = 0.3
	label.Text = displayName
	label.Parent = gui

	-- 吸収物が刺さる場所
	local stuckFolder = Instance.new("Folder")
	stuckFolder.Name = "Stuck"
	stuckFolder.Parent = m

	m:SetAttribute("R", 1)
	m:SetAttribute("Stage", "いん石")
	m:SetAttribute("IsBot", isBot)
	m:SetAttribute("Speed", 0)
	m:SetAttribute("EatPulse", 0)
	CollectionService:AddTag(m, "Blob")
	return m
end

-- ステージに応じた見た目の更新（コア色・恒星の発光・ブラックホール化）
function BlobFactory.applyStage(m: Model, r: number)
	local st = Stages.of(r)
	if m:GetAttribute("Stage") == st.name then
		return
	end
	m:SetAttribute("Stage", st.name)
	local body = m:FindFirstChild("Body")
	local core = m:FindFirstChild("Core")
	if not body or not core then
		return
	end
	core.Color = st.color
	local light = core:FindFirstChild("StageLight")
	if st.name == "恒星" then
		body.Transparency = 0.45
		if not light then
			light = Instance.new("PointLight")
			light.Name = "StageLight"
			light.Parent = core
		end
		light.Color = Color3.fromRGB(255, 190, 90)
		light.Brightness = 3
		light.Range = 60
	elseif st.name == "ブラックホール" then
		body.Color = Color3.fromRGB(2, 2, 4)
		body.Transparency = 0
		body.Reflectance = 0
		core.Color = Color3.fromRGB(110, 40, 200)
		core.Transparency = 0.5
	elseif light then
		light:Destroy()
	end
end

return BlobFactory
