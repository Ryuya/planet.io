--!nonstrict
-- 全ゲーム定数。Studio での調整はまずここから。
local Config = {}

-- ワールド（単位: スタッド）
Config.WORLD_X = 4200          -- 惑星が散らばる範囲（X）
Config.WORLD_Z = 3200          -- 惑星が散らばる範囲（Z）
Config.Y_SPAN = 500            -- 飛行で離れられる高さ
Config.PLANET_COUNT = 14
Config.PLANET_GAP = 180        -- 惑星同士の最小間隔

-- ブロブ
Config.START_R = 4             -- 初期半径
Config.BOT_COUNT = 10
Config.MAX_STUCK = 12          -- 表面に刺さる吸収物の最大数
Config.STUCK_LIFE = 8          -- 吸収物が沈み切るまでの秒数

-- ルール
Config.LAND_RATIO = 0.35       -- 自分の何倍以上の星に着地できるか
Config.SINK = 0.7              -- 地面への沈み込み（中心高さ = p.r + m.r*SINK）
Config.JUMP_CD = 5
Config.HOOK_CD = 6
Config.PROTECT_TIME = 4        -- スポーン無敵
Config.ENDGAME_R = 170         -- これ以上の王者がいると惑星の補充が止まる
Config.GALAXY_REBIRTH_DELAY = 12

-- 物理（ゲーム的な万有引力）
Config.GRAV_K = 6              -- acc = GRAV_K * r^2 / d^1.5
Config.GRAV_CAP_ACTIVE = 120
Config.GRAV_CAP_IDLE = 320

-- 小物
Config.FREE_DEBRIS = 140
Config.DEBRIS_PER_PLANET = 26

-- 速度
function Config.maxSpeed(r: number): number
	return 110 * (12 / (12 + r)) ^ 0.45
end

function Config.jumpSpeed(r: number): number
	return Config.maxSpeed(r) * 2.8 + 110
end

function Config.dropSpeed(r: number): number
	return Config.maxSpeed(r) * 4 + 180
end

return Config
