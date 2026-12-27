-- SphereMath の数値検証（luau CLI 用・Roblox 外で実行）
-- Vector3 / Random の最小シムを用意して、移植した球面数学の性質を確かめる。

local V3mt
local function v3(x, y, z)
	return setmetatable({ X = x, Y = y, Z = z }, V3mt)
end

V3mt = {
	__add = function(a, b) return v3(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end,
	__sub = function(a, b) return v3(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end,
	__mul = function(a, b)
		if type(b) == "number" then return v3(a.X * b, a.Y * b, a.Z * b) end
		if type(a) == "number" then return v3(b.X * a, b.Y * a, b.Z * a) end
		return v3(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
	end,
	__div = function(a, b) return v3(a.X / b, a.Y / b, a.Z / b) end,
	__unm = function(a) return v3(-a.X, -a.Y, -a.Z) end,
	__index = function(self, k)
		if k == "Magnitude" then
			return math.sqrt(self.X ^ 2 + self.Y ^ 2 + self.Z ^ 2)
		elseif k == "Unit" then
			local m = self.Magnitude
			return v3(self.X / m, self.Y / m, self.Z / m)
		elseif k == "Dot" then
			return function(s, o) return s.X * o.X + s.Y * o.Y + s.Z * o.Z end
		elseif k == "Cross" then
			return function(s, o)
				return v3(s.Y * o.Z - s.Z * o.Y, s.Z * o.X - s.X * o.Z, s.X * o.Y - s.Y * o.X)
			end
		end
		return nil
	end,
}

Vector3 = {
	new = v3,
	yAxis = v3(0, 1, 0),
	xAxis = v3(1, 0, 0),
	zero = v3(0, 0, 0),
}

local rngState = 42
local RandomShim = {}
RandomShim.__index = RandomShim
function RandomShim:NextNumber(a, b)
	rngState = (rngState * 1103515245 + 12345) % 2147483648
	local u = rngState / 2147483648
	if a then return a + u * (b - a) end
	return u
end

local SphereMath = require("../src/shared/SphereMath")

local failures = 0
local function check(name, ok, detail)
	if ok then
		print("PASS " .. name)
	else
		failures += 1
		print("FAIL " .. name .. " :: " .. tostring(detail))
	end
end

-- 1) advance: dir/heading の直交性と単位長が保たれ、球面上を正しい距離だけ進む
do
	local dir = v3(0, 1, 0)
	local heading = v3(1, 0, 0)
	local R = 100
	local total = 0
	for _ = 1, 500 do
		dir, heading = SphereMath.advance(dir, heading, 2, R)
		total += 2
	end
	check("advance: |dir|=1", math.abs(dir.Magnitude - 1) < 1e-6, dir.Magnitude)
	check("advance: dir⊥heading", math.abs(dir:Dot(heading)) < 1e-6, dir:Dot(heading))
	-- 500 ステップ × 2 = 1000 = 周長 2πR の 1000/628 周 → 角度 = total/R rad
	local expectedAngle = (total / R) % (2 * math.pi)
	local actualAngle = math.acos(math.max(-1, math.min(1, v3(0, 1, 0):Dot(dir))))
	local diff = math.abs(expectedAngle - actualAngle)
	diff = math.min(diff, math.abs(2 * math.pi - expectedAngle - actualAngle))
	check("advance: 角距離が合う", diff < 1e-3, diff)
end

-- 2) steerToward: 目標方向へ回る（過回転しない）
do
	local dir = v3(0, 1, 0)
	local heading = v3(1, 0, 0)
	local pos = dir * 104 -- 惑星(中心原点, R=104) の北極
	local target = pos + v3(0, 0, 50) -- +Z 方向へ
	for _ = 1, 100 do
		heading = SphereMath.steerToward(dir, heading, pos, target, 0.05)
	end
	check("steerToward: +Z へ向く", heading.Z > 0.99, heading.Z)
	check("steerToward: 接平面に留まる", math.abs(heading:Dot(dir)) < 1e-6, heading:Dot(dir))
end

-- 3) raySphere
do
	local t = SphereMath.raySphere(v3(0, 0, -200), v3(0, 0, 1), v3(0, 0, 0), 50)
	check("raySphere: 正面ヒット t=150", math.abs(t - 150) < 1e-6, t)
	local miss = SphereMath.raySphere(v3(0, 100, -200), v3(0, 0, 1), v3(0, 0, 0), 50)
	check("raySphere: ミス = -1", miss == -1, miss)
	local behind = SphereMath.raySphere(v3(0, 0, 200), v3(0, 0, 1), v3(0, 0, 0), 50)
	check("raySphere: 背後 = -1", behind == -1, behind)
end

-- 4) gravityAccel: 距離で減衰し、キャップされる
do
	local near = SphereMath.gravityAccel(100, 100, 6, 1, 320)
	local far = SphereMath.gravityAccel(100, 800, 6, 1, 320)
	check("gravity: 近いほうが強い", near > far, near .. " vs " .. far)
	local capped = SphereMath.gravityAccel(100, 10, 6, 4, 320)
	check("gravity: キャップ", capped == 320, capped)
end

-- 5) randomDir: 単位ベクトル
do
	local rng = setmetatable({}, RandomShim)
	for _ = 1, 50 do
		local d = SphereMath.randomDir(rng)
		if math.abs(d.Magnitude - 1) > 1e-6 then
			check("randomDir: 単位長", false, d.Magnitude)
			break
		end
	end
	check("randomDir: 単位長", true)
end

-- 6) anyTangent: 直交する
do
	local rng = setmetatable({}, RandomShim)
	local ok = true
	for _ = 1, 50 do
		local d = SphereMath.randomDir(rng)
		local t = SphereMath.anyTangent(d)
		if math.abs(t:Dot(d)) > 1e-6 or math.abs(t.Magnitude - 1) > 1e-6 then
			ok = false
			break
		end
	end
	check("anyTangent: 直交・単位長", ok)
end

if failures > 0 then
	error(failures .. " 件失敗")
end
print("ALL TESTS PASSED")
