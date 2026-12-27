--!nonstrict
-- 球面歩行と万有引力の純粋数学（Web 版で検証済みのロジックを移植）
-- ここは Roblox API に依存しない：Vector3 演算のみ。
local SphereMath = {}

-- dir（惑星中心→自分の単位ベクトル）の接平面に target 方向を射影し、
-- heading を maxTurn まで回す。戻り値: (newHeading, 接平面上の目標距離)
function SphereMath.steerToward(dir: Vector3, heading: Vector3, pos: Vector3, target: Vector3, maxTurn: number): (Vector3, number)
	local toTarget = target - pos
	local tangent = toTarget - dir * toTarget:Dot(dir)
	local len = tangent.Magnitude
	if len < 0.05 then
		return heading, 0
	end
	tangent = tangent / len
	local cosA = math.clamp(heading:Dot(tangent), -1, 1)
	local ang = math.acos(cosA)
	local sign = if heading:Cross(tangent):Dot(dir) >= 0 then 1 else -1
	ang = math.min(ang, maxTurn)
	-- dir 軸まわりの回転（Rodrigues、dir⊥heading 前提）
	local c, s = math.cos(sign * ang), math.sin(sign * ang)
	local newHeading = heading * c + dir:Cross(heading) * s
	-- 直交性の維持
	newHeading = (newHeading - dir * newHeading:Dot(dir)).Unit
	return newHeading, len
end

-- 大円に沿って dist だけ前進。戻り値: (newDir, newHeading)
-- R は回転半径（惑星半径 + 自分の中心高さ）
function SphereMath.advance(dir: Vector3, heading: Vector3, dist: number, R: number): (Vector3, Vector3)
	local th = dist / math.max(R, 1)
	local c, s = math.cos(th), math.sin(th)
	local newDir = (dir * c + heading * s).Unit
	local newHeading = heading * c - dir * s
	newHeading = (newHeading - newDir * newHeading:Dot(newDir)).Unit
	return newDir, newHeading
end

-- 1/d^1.5 減衰のゲーム的引力（加速度の大きさ）
function SphereMath.gravityAccel(planetR: number, dist: number, k: number, mul: number, cap: number): number
	return math.min(k * planetR * planetR / dist ^ 1.5 * mul, cap)
end

-- dir に直交する任意の接ベクトル
function SphereMath.anyTangent(dir: Vector3): Vector3
	local ref = if math.abs(dir.Y) < 0.9 then Vector3.yAxis else Vector3.xAxis
	return ref:Cross(dir).Unit
end

-- レイと球の交点距離（なければ -1）
function SphereMath.raySphere(origin: Vector3, rayDir: Vector3, center: Vector3, radius: number): number
	local oc = center - origin
	local b = oc:Dot(rayDir)
	local c = oc:Dot(oc) - radius * radius
	local disc = b * b - c
	if disc < 0 then
		return -1
	end
	local t = b - math.sqrt(disc)
	return if t > 0 then t else -1
end

-- 球面上の一様乱数方向
function SphereMath.randomDir(rng: Random): Vector3
	local z = rng:NextNumber(-1, 1)
	local a = rng:NextNumber(0, math.pi * 2)
	local s = math.sqrt(math.max(1 - z * z, 0))
	return Vector3.new(s * math.cos(a), z, s * math.sin(a))
end

return SphereMath
