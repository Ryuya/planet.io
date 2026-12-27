--!nonstrict
-- クライアント エントリポイント：入力の収集とサーバ送信、自機追従カメラ
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local player = Players.LocalPlayer
local remotes = ReplicatedStorage:WaitForChild("Remotes")
local joinRemote = remotes:WaitForChild("Join")
local inputRemote = remotes:WaitForChild("Input")

local CameraRig = require(script.CameraRig)
local HUD = require(script.HUD)
require(script.BlobCosmetics) -- 全ブロブの触手・脈動などのローカル演出

local blobsFolder = workspace:WaitForChild("Blobs")

local state = {
	boost = false,
	jumpQueued = nil, -- Vector3 (レイ方向) or nil
	dropQueued = false,
	hookQueued = false,
	lastActivity = 0,
	myBlob = nil,
}

----------------------------------------------------------------
-- 自分のブロブを見つける
----------------------------------------------------------------
local function findMyBlob(): Model?
	if state.myBlob and state.myBlob.Parent then
		return state.myBlob
	end
	state.myBlob = nil
	for _, m in ipairs(blobsFolder:GetChildren()) do
		if m:GetAttribute("UserId") == player.UserId then
			state.myBlob = m
			break
		end
	end
	return state.myBlob
end

----------------------------------------------------------------
-- 入力
----------------------------------------------------------------
local camera = workspace.CurrentCamera

local function screenRay(): (Vector3, Vector3)
	local pos = UserInputService:GetMouseLocation()
	local ray = camera:ViewportPointToRay(pos.X, pos.Y)
	return ray.Origin, ray.Direction
end

UserInputService.InputBegan:Connect(function(input, processed)
	if processed then
		return
	end
	if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch then
		state.boost = true
		state.lastActivity = os.clock()
		-- 空をタップしたらジャンプ（地面なら歩行目標なので、方向だけ添えてサーバに任せる）
		local _, d = screenRay()
		state.jumpQueued = d
	elseif input.KeyCode == Enum.KeyCode.Space then
		state.boost = true
	elseif input.KeyCode == Enum.KeyCode.S or input.KeyCode == Enum.KeyCode.Down then
		state.dropQueued = true
	elseif input.KeyCode == Enum.KeyCode.Q then
		state.hookQueued = true
	end
end)

UserInputService.InputEnded:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch then
		state.boost = false
	elseif input.KeyCode == Enum.KeyCode.Space then
		state.boost = false
	end
end)

UserInputService.InputChanged:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.MouseMovement or input.UserInputType == Enum.UserInputType.Touch then
		state.lastActivity = os.clock()
	end
end)

-- WASD → カメラ基準のワールド方向
local function keyboardDir(blob: Model): Vector3?
	local f = (UserInputService:IsKeyDown(Enum.KeyCode.W) and 1 or 0)
	local b = (UserInputService:IsKeyDown(Enum.KeyCode.S) and 1 or 0)
	local l = (UserInputService:IsKeyDown(Enum.KeyCode.A) and 1 or 0)
	local r = (UserInputService:IsKeyDown(Enum.KeyCode.D) and 1 or 0)
	-- S は飛行中は急降下に使うので、歩行中のみ後退として扱う
	local isWalk = true
	local root = blob.PrimaryPart
	if root then
		isWalk = (blob:GetAttribute("State") or "walk") == "walk"
	end
	local fwd = f - (isWalk and b or 0)
	local side = r - l
	if fwd == 0 and side == 0 then
		return nil
	end
	local camCF = camera.CFrame
	local up = camCF.UpVector
	local look = camCF.LookVector
	local right = camCF.RightVector
	-- カメラの up 成分を除いた平面方向
	local dir = (look - up * look:Dot(up)) * fwd + right * side
	if dir.Magnitude < 0.1 then
		return nil
	end
	return dir.Unit
end

----------------------------------------------------------------
-- サーバへ送信（20Hz）
----------------------------------------------------------------
task.spawn(function()
	while true do
		task.wait(1 / 20)
		local blob = findMyBlob()
		if blob and blob.PrimaryPart then
			local o, d = screenRay()
			local kb = keyboardDir(blob)
			local active = state.boost
				or kb ~= nil
				or (os.clock() - state.lastActivity) < 1.5
			inputRemote:FireServer({
				o = o,
				d = d,
				kb = kb,
				boost = state.boost or UserInputService:IsKeyDown(Enum.KeyCode.Space),
				active = active,
				jump = state.jumpQueued ~= nil,
				jumpDir = state.jumpQueued,
				drop = state.dropQueued,
				hook = state.hookQueued,
			})
			state.jumpQueued = nil
			state.dropQueued = false
			state.hookQueued = false
		end
	end
end)

----------------------------------------------------------------
-- カメラ
----------------------------------------------------------------
camera.CameraType = Enum.CameraType.Scriptable
RunService.RenderStepped:Connect(function(dt)
	local blob = findMyBlob()
	CameraRig.update(camera, blob, dt)
end)

----------------------------------------------------------------
-- 参加フロー
----------------------------------------------------------------
HUD.init(function()
	joinRemote:FireServer()
end)
