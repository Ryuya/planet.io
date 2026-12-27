--!nonstrict
-- 全ブロブのローカル演出：
--  - アメーバの偽足（触手）がうねうねと生え、進行方向の逆へ引きずられる
--  - コアの脈動、吸収時のパルス
-- すべてクライアント側だけで動かすので、サーバ負荷・通信量はゼロ。
local CollectionService = game:GetService("CollectionService")
local RunService = game:GetService("RunService")

local PODS_PER_BLOB = 7

local states: { [Model]: any } = {}

local localFolder = Instance.new("Folder")
localFolder.Name = "LocalBlobFx"
localFolder.Parent = workspace.CurrentCamera

local function makePod(color: Color3): BasePart
	local p = Instance.new("Part")
	p.Shape = Enum.PartType.Ball
	p.Material = Enum.Material.Glass
	p.Color = color
	p.Transparency = 0.15
	p.Reflectance = 0.2
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.CastShadow = false
	p.Size = Vector3.one
	p.Parent = localFolder
	return p
end

local function watch(model: Model)
	if states[model] then
		return
	end
	local pods = {}
	for i = 1, PODS_PER_BLOB do
		local pod = makePod(Color3.fromRGB(16, 14, 20))
		pods[i] = {
			part = pod,
			phase = math.random() * math.pi * 2,
			speed = 0.8 + math.random() * 1.6,
			ang = (i / PODS_PER_BLOB) * math.pi * 2,
			stretch = 0.6 + math.random() * 0.9,
		}
	end
	states[model] = {
		pods = pods,
		lastPos = nil,
		vel = Vector3.zero,
		lastPulse = model:GetAttribute("EatPulse") or 0,
	}
end

local function unwatch(model: Model)
	local st = states[model]
	if not st then
		return
	end
	for _, pod in ipairs(st.pods) do
		pod.part:Destroy()
	end
	states[model] = nil
end

for _, m in ipairs(CollectionService:GetTagged("Blob")) do
	watch(m)
end
CollectionService:GetInstanceAddedSignal("Blob"):Connect(watch)
CollectionService:GetInstanceRemovedSignal("Blob"):Connect(unwatch)

RunService.RenderStepped:Connect(function(dt)
	local now = os.clock()
	for model, st in pairs(states) do
		local root = model.PrimaryPart
		if not root or not model.Parent then
			continue
		end
		local cf = root.CFrame
		local r = model:GetAttribute("R") or 1
		local pos = cf.Position

		-- 速度推定（引きずり方向）
		if st.lastPos then
			local v = (pos - st.lastPos) / math.max(dt, 1 / 240)
			st.vel = st.vel:Lerp(v, math.clamp(dt * 6, 0, 1))
		end
		st.lastPos = pos

		local drag = st.vel.Magnitude
		local dragDir = if drag > 1 then -st.vel.Unit else -cf.LookVector

		-- 吸収パルス：コアを一瞬光らせる
		local pulse = model:GetAttribute("EatPulse") or 0
		local core = model:FindFirstChild("Core")
		if pulse ~= st.lastPulse then
			st.lastPulse = pulse
			st.pulseT = now
		end
		if core and st.pulseT then
			local e = now - st.pulseT
			if e < 0.35 then
				core.Transparency = 0.05 + e * 1.4
			else
				core.Transparency = 0.25 + math.sin(now * 3) * 0.08
			end
		elseif core then
			core.Transparency = 0.25 + math.sin(now * 3) * 0.08
		end

		-- 偽足：下半球にへばりつき、動くと後ろへ伸びる
		for _, pod in ipairs(st.pods) do
			local wob = math.sin(now * pod.speed * 2 + pod.phase)
			local around = cf.RightVector * math.cos(pod.ang + wob * 0.4)
				+ cf.LookVector * math.sin(pod.ang + wob * 0.3)
			local lag = math.clamp(drag / 60, 0, 1) * pod.stretch
			local dir = (around * (1 - lag * 0.6) + dragDir * lag - cf.UpVector * 0.55).Unit
			local dist = r * (0.72 + 0.28 * math.abs(wob)) * (1 + lag * 0.7)
			local size = r * (0.28 + 0.16 * math.abs(math.sin(now * pod.speed + pod.phase)))
			pod.part.Size = Vector3.new(size, size, size)
			pod.part.Position = pos + dir * dist
		end
	end
end)

return {}
