--!nonstrict
-- タイトル画面・HUD（サイズ/ステージ/CD/ランキング/死亡画面/アナウンス）
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Stages = require(ReplicatedStorage.Shared.Stages)

local player = Players.LocalPlayer
local remotes = ReplicatedStorage:WaitForChild("Remotes")

local HUD = {}

local function label(parent, props)
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Font = Enum.Font.FredokaOne
	l.TextColor3 = Color3.fromRGB(235, 238, 255)
	l.TextStrokeTransparency = 0.5
	for k, v in pairs(props) do
		l[k] = v
	end
	l.Parent = parent
	return l
end

function HUD.init(onJoin)
	local gui = Instance.new("ScreenGui")
	gui.Name = "PlanetEaterHUD"
	gui.ResetOnSpawn = false
	gui.IgnoreGuiInset = true
	gui.Parent = player:WaitForChild("PlayerGui")

	----------------------------------------------------------------
	-- タイトル
	----------------------------------------------------------------
	local title = Instance.new("Frame")
	title.Size = UDim2.fromScale(1, 1)
	title.BackgroundColor3 = Color3.fromRGB(5, 6, 15)
	title.BackgroundTransparency = 0.25
	title.Parent = gui

	label(title, {
		Text = "PLANET EATER",
		TextSize = 64,
		Size = UDim2.fromScale(1, 0.14),
		Position = UDim2.fromScale(0, 0.24),
		TextColor3 = Color3.fromRGB(190, 120, 255),
	})
	label(title, {
		Text = "黒いネバネバの星喰いとなって、小物も、敵も、惑星さえも飲み込め",
		TextSize = 22,
		Size = UDim2.fromScale(1, 0.06),
		Position = UDim2.fromScale(0, 0.40),
	})
	label(title, {
		Text = "クリック/タップした場所へ這う ／ 空をクリックでジャンプ ／ S急降下 ／ Q舌フック ／ 長押しブースト",
		TextSize = 16,
		Size = UDim2.fromScale(1, 0.05),
		Position = UDim2.fromScale(0, 0.47),
		TextColor3 = Color3.fromRGB(160, 170, 220),
	})

	local playBtn = Instance.new("TextButton")
	playBtn.Size = UDim2.fromOffset(240, 64)
	playBtn.Position = UDim2.new(0.5, -120, 0.58, 0)
	playBtn.BackgroundColor3 = Color3.fromRGB(110, 60, 220)
	playBtn.Font = Enum.Font.FredokaOne
	playBtn.TextSize = 30
	playBtn.TextColor3 = Color3.new(1, 1, 1)
	playBtn.Text = "プレイ"
	playBtn.Parent = title
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 32)
	corner.Parent = playBtn

	----------------------------------------------------------------
	-- プレイ中 HUD
	----------------------------------------------------------------
	local stats = Instance.new("Frame")
	stats.Size = UDim2.fromOffset(240, 110)
	stats.Position = UDim2.fromOffset(16, 16)
	stats.BackgroundColor3 = Color3.fromRGB(10, 14, 34)
	stats.BackgroundTransparency = 0.35
	stats.Visible = false
	stats.Parent = gui
	local statCorner = Instance.new("UICorner")
	statCorner.CornerRadius = UDim.new(0, 12)
	statCorner.Parent = stats

	local stageLabel = label(stats, {
		Text = "いん石",
		TextSize = 26,
		TextColor3 = Color3.fromRGB(255, 217, 119),
		Size = UDim2.new(1, -16, 0, 32),
		Position = UDim2.fromOffset(8, 6),
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	local sizeLabel = label(stats, {
		Text = "",
		TextSize = 17,
		Size = UDim2.new(1, -16, 0, 22),
		Position = UDim2.fromOffset(8, 38),
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	local cdLabel = label(stats, {
		Text = "",
		TextSize = 15,
		Size = UDim2.new(1, -16, 0, 40),
		Position = UDim2.fromOffset(8, 62),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextYAlignment = Enum.TextYAlignment.Top,
	})

	-- ランキング
	local board = Instance.new("Frame")
	board.Size = UDim2.fromOffset(220, 230)
	board.Position = UDim2.new(1, -236, 0, 16)
	board.BackgroundColor3 = Color3.fromRGB(10, 14, 34)
	board.BackgroundTransparency = 0.35
	board.Visible = false
	board.Parent = gui
	local boardCorner = Instance.new("UICorner")
	boardCorner.CornerRadius = UDim.new(0, 12)
	boardCorner.Parent = board
	label(board, {
		Text = "🏆 ランキング",
		TextSize = 20,
		Size = UDim2.new(1, 0, 0, 30),
		Position = UDim2.fromOffset(0, 4),
	})
	local boardList = label(board, {
		Text = "",
		TextSize = 16,
		Size = UDim2.new(1, -20, 1, -44),
		Position = UDim2.fromOffset(10, 36),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextYAlignment = Enum.TextYAlignment.Top,
	})

	-- アナウンス
	local announceLabel = label(gui, {
		Text = "",
		TextSize = 26,
		TextColor3 = Color3.fromRGB(255, 217, 119),
		Size = UDim2.fromScale(1, 0.06),
		Position = UDim2.fromScale(0, 0.1),
		Visible = false,
	})

	-- 死亡画面
	local dead = Instance.new("Frame")
	dead.Size = UDim2.fromScale(1, 1)
	dead.BackgroundColor3 = Color3.fromRGB(5, 6, 15)
	dead.BackgroundTransparency = 0.35
	dead.Visible = false
	dead.Parent = gui
	label(dead, {
		Text = "飲み込まれた…",
		TextSize = 48,
		Size = UDim2.fromScale(1, 0.1),
		Position = UDim2.fromScale(0, 0.3),
	})
	local deadStats = label(dead, {
		Text = "",
		TextSize = 22,
		Size = UDim2.fromScale(1, 0.14),
		Position = UDim2.fromScale(0, 0.42),
		TextColor3 = Color3.fromRGB(170, 182, 232),
	})
	local retryBtn = playBtn:Clone()
	retryBtn.Text = "もう一度"
	retryBtn.Position = UDim2.new(0.5, -120, 0.6, 0)
	retryBtn.Parent = dead

	----------------------------------------------------------------
	-- 配線
	----------------------------------------------------------------
	local function startPlay()
		title.Visible = false
		dead.Visible = false
		stats.Visible = true
		board.Visible = true
		onJoin()
	end
	playBtn.Activated:Connect(startPlay)
	retryBtn.Activated:Connect(startPlay)

	remotes.Announce.OnClientEvent:Connect(function(text)
		announceLabel.Text = text
		announceLabel.Visible = true
		task.delay(4, function()
			if announceLabel.Text == text then
				announceLabel.Visible = false
			end
		end)
	end)

	remotes.Died.OnClientEvent:Connect(function(info)
		stats.Visible = false
		dead.Visible = true
		deadStats.Text = string.format(
			"%s に飲み込まれた\n最大サイズ %d（%s）／ 吸収 %d ／ 生存 %d 秒",
			tostring(info.killer), info.maxR, tostring(info.stage), info.eaten, info.time
		)
	end)

	-- 定期更新
	task.spawn(function()
		while true do
			task.wait(0.25)
			if stats.Visible then
				local r = player:GetAttribute("R") or 0
				local st = Stages.of(r)
				stageLabel.Text = st.name
				sizeLabel.Text = string.format("サイズ %d ／ 吸収 %d", math.floor(r), player:GetAttribute("Eaten") or 0)
				local jumpCd = player:GetAttribute("JumpCd") or 0
				local hookCd = player:GetAttribute("HookCd") or 0
				cdLabel.Text = string.format(
					"ジャンプ %s\n🪝 舌フック %s",
					if jumpCd > 0 then ("⏳ " .. math.ceil(jumpCd) .. "秒") else "✅",
					if hookCd > 0 then ("⏳ " .. math.ceil(hookCd) .. "秒") else "✅ (Q)"
				)
				-- ランキング
				local rows = {}
				for _, m in ipairs(workspace.Blobs:GetChildren()) do
					local rr = m:GetAttribute("R")
					if rr then
						table.insert(rows, { name = m.Name, r = rr })
					end
				end
				table.sort(rows, function(a, b)
					return a.r > b.r
				end)
				local text = ""
				for i = 1, math.min(8, #rows) do
					text ..= string.format("%d. %s — %d\n", i, rows[i].name, math.floor(rows[i].r))
				end
				boardList.Text = text
			end
		end
	end)
end

return HUD
