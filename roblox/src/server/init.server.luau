--!nonstrict
-- サーバ エントリポイント
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Simulation = require(script.Simulation)

-- Roblox 標準キャラクターは使わない（ブロブが体）
Players.CharacterAutoLoads = false
workspace.Gravity = 0

-- フォルダ
local function folder(name, parent)
	local f = Instance.new("Folder")
	f.Name = name
	f.Parent = parent
	return f
end

local folders = {
	planets = folder("Planets", workspace),
	debris = folder("Debris", workspace),
	blobs = folder("Blobs", workspace),
	fx = folder("Fx", workspace),
}

-- リモート
local remotesFolder = folder("Remotes", ReplicatedStorage)
local function remote(name)
	local r = Instance.new("RemoteEvent")
	r.Name = name
	r.Parent = remotesFolder
	return r
end

local remotes = {
	Join = remote("Join"),
	Input = remote("Input"),
	Announce = remote("Announce"),
	Died = remote("Died"),
}

Simulation.init(folders, remotes)

remotes.Join.OnServerEvent:Connect(function(player)
	Simulation.spawnPlayerBlob(player)
end)

remotes.Input.OnServerEvent:Connect(function(player, data)
	Simulation.handleInput(player, data)
end)

Players.PlayerRemoving:Connect(function(player)
	Simulation.removePlayer(player)
end)

-- 固定 30Hz でシミュレーション
local SIM_DT = 1 / 30
local acc = 0
RunService.Heartbeat:Connect(function(dt)
	acc += dt
	-- 処理落ち時の暴走防止
	if acc > 0.2 then
		acc = 0.2
	end
	while acc >= SIM_DT do
		acc -= SIM_DT
		Simulation.step(SIM_DT)
	end
end)
