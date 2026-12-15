// ITTF公式寸法 (メートル・右手系) および 空力・物理定数

export const TABLE_WIDTH = 1.525;
export const TABLE_HALF_WIDTH = TABLE_WIDTH / 2; // 0.7625 m
export const TABLE_LENGTH = 2.74;
export const TABLE_HALF_LENGTH = TABLE_LENGTH / 2; // 1.37 m
export const TABLE_HEIGHT = 0.76;
export const FLOOR_Y = -0.76;

export const NET_HEIGHT = 0.1525;
export const NET_OVERHANG = 0.1525;
export const NET_HALF_WIDTH = TABLE_HALF_WIDTH + NET_OVERHANG; // 0.915 m
export const NET_CORD_BOTTOM = 0.135;
export const EDGE_MARGIN = 0.015;

export const BALL_RADIUS = 0.020; // 直径 40mm
export const BALL_MASS = 0.0027; // 2.7g
export const BALL_AREA = Math.PI * BALL_RADIUS * BALL_RADIUS; // ~1.2566e-3 m^2

export const GRAVITY = 9.80665;
export const AIR_DENSITY = 1.225;
export const CD = 0.47;
export const CL_MIN = 0.25;
export const CL_MAX = 0.35;
export const SPIN_DECAY = 0.15;

export const E_TABLE = 0.88;
export const MU_TABLE = 0.25;
export const E_NET = 0.15;
export const E_FLOOR = 0.62;

// 固定物理タイムステップ: 480Hz (60fpsに対し8サブステップ)
export const PHYSICS_DT = 1 / 480;

// タイミング判定・スイング仕様 (秒)
export const SWING_COOLDOWN = 0.320;
export const PERFECT_WINDOW = 0.042;
export const GREAT_WINDOW = 0.115;
export const GOOD_WINDOW = 0.180;
export const SERVE_GOOD_WINDOW = 0.220;
