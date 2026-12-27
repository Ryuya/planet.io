--!nonstrict
-- 進化ステージ（半径しきい値はスタッド単位）
local Stages = {
	{ r = 0, name = "いん石", color = Color3.fromRGB(20, 20, 26) },
	{ r = 6, name = "小惑星", color = Color3.fromRGB(24, 22, 32) },
	{ r = 11, name = "準惑星", color = Color3.fromRGB(28, 20, 40) },
	{ r = 22, name = "惑星", color = Color3.fromRGB(26, 24, 48) },
	{ r = 44, name = "巨大惑星", color = Color3.fromRGB(34, 20, 52) },
	{ r = 85, name = "ガス巨星", color = Color3.fromRGB(44, 18, 58) },
	{ r = 145, name = "恒星", color = Color3.fromRGB(255, 190, 90) },
	{ r = 235, name = "ブラックホール", color = Color3.fromRGB(6, 4, 10) },
}

function Stages.of(r: number)
	local s = Stages[1]
	for _, st in ipairs(Stages) do
		if typeof(st) == "table" and st.r ~= nil and r >= st.r then
			s = st
		end
	end
	return s
end

return Stages
