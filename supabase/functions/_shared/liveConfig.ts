// supabase/functions/_shared/liveConfig.ts
// shared/live-config.json から自動同期（直接編集せず shared/live-config.json を編集してください）

export const LIVE_CONFIG = {
  "maxLevel": 100,
  "commentCooldownSeconds": 3,
  "xpCooldownSeconds": 60,
  "xpPerLiveComment": 15,
  "dailyFirstCommentBonusXp": 15,
  "dailyXpLimit": 300,
  "maxCommentChars": 140,
  "levelThresholds": [
    0,
    30,
    75,
    135,
    210,
    300,
    405,
    525,
    660,
    810,
    975,
    1140,
    1305,
    1470,
    1635,
    1800,
    1965,
    2130,
    2295,
    2460,
    2640,
    2820,
    3000,
    3180,
    3360,
    3540,
    3720,
    3900,
    4080,
    4260,
    4455,
    4650,
    4845,
    5040,
    5235,
    5430,
    5625,
    5820,
    6015,
    6210,
    6420,
    6630,
    6840,
    7050,
    7260,
    7470,
    7680,
    7890,
    8100,
    8310,
    8535,
    8760,
    8985,
    9210,
    9435,
    9660,
    9885,
    10110,
    10335,
    10560,
    10800,
    11040,
    11280,
    11520,
    11760,
    12000,
    12240,
    12480,
    12720,
    12960,
    13215,
    13470,
    13725,
    13980,
    14235,
    14490,
    14745,
    15000,
    15255,
    15510,
    15780,
    16050,
    16320,
    16590,
    16860,
    17130,
    17400,
    17670,
    17940,
    18210,
    18500,
    18790,
    19080,
    19370,
    19660,
    19950,
    20240,
    20530,
    20820,
    21110
  ],
  "levelOverflowStepXp": 300,
  "nameColors": [
    {
      "id": "default",
      "label": "ナチュラルブラウン（標準）",
      "requiredLevel": 1,
      "color": "#2D2820",
      "overlayColor": "#FBF7EE"
    },
    {
      "id": "nashi_green",
      "label": "フレッシュ梨グリーン",
      "requiredLevel": 2,
      "color": "#1B4D2E",
      "overlayColor": "#A7F3D0"
    },
    {
      "id": "wakaba",
      "label": "若葉ライム",
      "requiredLevel": 4,
      "color": "#3F7D20",
      "overlayColor": "#BEF264"
    },
    {
      "id": "amber_honey",
      "label": "琥珀ハニー",
      "requiredLevel": 7,
      "color": "#92400E",
      "overlayColor": "#FDE68A"
    },
    {
      "id": "berry_rose",
      "label": "木苺ローズ",
      "requiredLevel": 10,
      "color": "#9D174D",
      "overlayColor": "#FBCFE8"
    },
    {
      "id": "sky_breeze",
      "label": "晴天スカイ",
      "requiredLevel": 15,
      "color": "#075985",
      "overlayColor": "#BAE6FD"
    },
    {
      "id": "violet_dusk",
      "label": "宵闇すみれ",
      "requiredLevel": 20,
      "color": "#5B21B6",
      "overlayColor": "#DDD6FE"
    },
    {
      "id": "emerald_glow",
      "label": "深翠エメラルド",
      "requiredLevel": 30,
      "color": "#065F46",
      "overlayColor": "#6EE7B7"
    },
    {
      "id": "crimson_flare",
      "label": "茜フレア",
      "requiredLevel": 45,
      "color": "#991B1B",
      "overlayColor": "#FCA5A5"
    },
    {
      "id": "royal_gold",
      "label": "黄金の梨王",
      "requiredLevel": 60,
      "color": "#854D0E",
      "overlayColor": "#FACC15"
    }
  ],
  "frames": [
    {
      "id": "standard",
      "label": "シンプルベージュ枠",
      "requiredLevel": 1,
      "bg": "#FFFFFF",
      "border": "#DCCAB0",
      "accent": "#5DA63E",
      "darkBg": "#26221D",
      "darkBorder": "#685D4E"
    },
    {
      "id": "mint_card",
      "label": "梨ミントカード",
      "requiredLevel": 3,
      "bg": "#F2FAEE",
      "border": "#85C850",
      "accent": "#2E723C",
      "darkBg": "#1A2B1F",
      "darkBorder": "#65B741"
    },
    {
      "id": "wood_ribbon",
      "label": "木目リボン枠",
      "requiredLevel": 6,
      "bg": "#FBF5E8",
      "border": "#B89768",
      "accent": "#7C5832",
      "darkBg": "#2D251B",
      "darkBorder": "#C59F6B"
    },
    {
      "id": "forest_stage",
      "label": "深緑ステージ枠",
      "requiredLevel": 12,
      "bg": "#ECF7EE",
      "border": "#1B4D2E",
      "accent": "#1B4D2E",
      "darkBg": "#152B1E",
      "darkBorder": "#4ADE80"
    },
    {
      "id": "honey_ticket",
      "label": "芳醇ハニーチケット",
      "requiredLevel": 18,
      "bg": "#FFFBEB",
      "border": "#D97706",
      "accent": "#B45309",
      "darkBg": "#2E2514",
      "darkBorder": "#F59E0B"
    },
    {
      "id": "sakura_letter",
      "label": "春風レター枠",
      "requiredLevel": 25,
      "bg": "#FFF5F7",
      "border": "#F472B6",
      "accent": "#DB2777",
      "darkBg": "#311E27",
      "darkBorder": "#F472B6"
    },
    {
      "id": "starlight_box",
      "label": "星影シアター枠",
      "requiredLevel": 35,
      "bg": "#F5F3FF",
      "border": "#8B5CF6",
      "accent": "#6D28D9",
      "darkBg": "#231D36",
      "darkBorder": "#A78BFA"
    },
    {
      "id": "grand_gold",
      "label": "特等席ゴールド枠",
      "requiredLevel": 50,
      "bg": "#FEFCE8",
      "border": "#CA8A04",
      "accent": "#A16207",
      "darkBg": "#2F2812",
      "darkBorder": "#EAB308"
    }
  ],
  "badges": [
    {
      "id": "none",
      "label": "バッジなし",
      "requiredLevel": 1,
      "symbol": "",
      "tag": ""
    },
    {
      "id": "seedling",
      "label": "新芽リスナー",
      "requiredLevel": 1,
      "symbol": "🌱",
      "tag": "LISTENER"
    },
    {
      "id": "pear_fan",
      "label": "梨サポーター",
      "requiredLevel": 5,
      "symbol": "🍐",
      "tag": "SUPPORTER"
    },
    {
      "id": "clap_star",
      "label": "盛り上げ隊長",
      "requiredLevel": 9,
      "symbol": "👏",
      "tag": "CHEER"
    },
    {
      "id": "radio_mic",
      "label": "常連コメンテーター",
      "requiredLevel": 14,
      "symbol": "🎙️",
      "tag": "REGULAR"
    },
    {
      "id": "sparkle_gem",
      "label": "きらめきVIP",
      "requiredLevel": 22,
      "symbol": "✨",
      "tag": "VIP"
    },
    {
      "id": "fire_hype",
      "label": "熱狂ブースター",
      "requiredLevel": 32,
      "symbol": "🔥",
      "tag": "BOOSTER"
    },
    {
      "id": "crown_legend",
      "label": "梨Liveレジェンド",
      "requiredLevel": 40,
      "symbol": "👑",
      "tag": "LEGEND"
    }
  ]
} as const;
