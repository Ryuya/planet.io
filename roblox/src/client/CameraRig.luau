--!nonstrict
-- 地表追従カメラ：「上」= ブロブの上ベクトル（惑星の法線）
local CameraRig = {}

local camPos: Vector3? = nil
local camUp = Vector3.yAxis
local camLook: Vector3? = nil

function CameraRig.update(camera: Camera, blob: Model?, dt: number)
	if not blob or not blob.PrimaryPart then
		-- 観戦：ワールド中心をゆっくり回る
		local t = os.clock() * 0.05
		local center = Vector3.new(2100, 150, 1600)
		local pos = center + Vector3.new(math.cos(t) * 900, 420, math.sin(t) * 900)
		camera.CFrame = CFrame.lookAt(pos, center)
		camPos = nil
		return
	end

	local rootCF = blob.PrimaryPart.CFrame
	local r = blob:GetAttribute("R") or 4
	local up = rootCF.UpVector
	local back = -rootCF.LookVector

	local hh = r * 2.6 + 12
	local dd = r * 5.2 + 34
	local targetPos = rootCF.Position + up * hh + back * dd
	local targetLook = rootCF.Position + rootCF.LookVector * r * 1.5 + up * r * 0.5

	local a = math.clamp(dt * 3.5, 0, 1)
	camPos = if camPos then camPos:Lerp(targetPos, a) else targetPos
	camUp = camUp:Lerp(up, math.clamp(dt * 3, 0, 1)).Unit
	camLook = if camLook then camLook:Lerp(targetLook, math.clamp(dt * 6, 0, 1)) else targetLook

	-- 惑星にめり込まない
	for _, pm in ipairs(workspace.Planets:GetChildren()) do
		local surface = pm.PrimaryPart
		if surface then
			local pr = surface.Size.X / 2
			local toCam = camPos - surface.Position
			if toCam.Magnitude < pr + 8 then
				camPos = surface.Position + toCam.Unit * (pr + 8)
			end
		end
	end

	camera.CFrame = CFrame.lookAt(camPos, camLook, camUp)
end

return CameraRig
