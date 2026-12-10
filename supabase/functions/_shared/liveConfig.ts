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
      "color": "#15733A",
      "overlayColor": "#4ADE80"
    },
    {
      "id": "wakaba",
      "label": "若葉ライム",
      "requiredLevel": 4,
      "color": "#4D7C0F",
      "overlayColor": "#BEF264"
    },
    {
      "id": "amber_honey",
      "label": "琥珀オレンジ",
      "requiredLevel": 7,
      "color": "#C2410C",
      "overlayColor": "#FB923C"
    },
    {
      "id": "berry_rose",
      "label": "木苺ピンクローズ",
      "requiredLevel": 10,
      "color": "#BE185D",
      "overlayColor": "#F472B6"
    },
    {
      "id": "sky_breeze",
      "label": "晴天コバルトブルー",
      "requiredLevel": 15,
      "color": "#0369A1",
      "overlayColor": "#38BDF8"
    },
    {
      "id": "violet_dusk",
      "label": "宵闇ビビッド紫",
      "requiredLevel": 20,
      "color": "#6D28D9",
      "overlayColor": "#C084FC"
    },
    {
      "id": "emerald_glow",
      "label": "深翠ターコイズ",
      "requiredLevel": 30,
      "color": "#0F766E",
      "overlayColor": "#2DD4BF"
    },
    {
      "id": "crimson_flare",
      "label": "情熱クリムゾン赤",
      "requiredLevel": 45,
      "color": "#B91C1C",
      "overlayColor": "#F87171"
    },
    {
      "id": "royal_gold",
      "label": "黄金の梨王ゴールド",
      "requiredLevel": 60,
      "color": "#92400E",
      "overlayColor": "#FACC15"
    }
  ],
  "frames": [
    {
      "id": "standard",
      "label": "シンプルベージュ枠",
      "requiredLevel": 1,
      "bg": "#FFFFFF",
      "border": "#C7B18E",
      "accent": "#5DA63E",
      "darkBg": "#26221D",
      "darkBorder": "#857764"
    },
    {
      "id": "mint_card",
      "label": "梨ミントカード",
      "requiredLevel": 3,
      "bg": "#DCF7E1",
      "border": "#22C55E",
      "accent": "#15803D",
      "darkBg": "#123020",
      "darkBorder": "#4ADE80"
    },
    {
      "id": "wood_ribbon",
      "label": "木目キャラメル枠",
      "requiredLevel": 6,
      "bg": "#F4DFC2",
      "border": "#B4763C",
      "accent": "#7C4A1D",
      "darkBg": "#362616",
      "darkBorder": "#E2A668"
    },
    {
      "id": "forest_stage",
      "label": "深緑フォレスト枠",
      "requiredLevel": 12,
      "bg": "#C6EBCE",
      "border": "#1B4D2E",
      "accent": "#14532D",
      "darkBg": "#0E2E1D",
      "darkBorder": "#34D399"
    },
    {
      "id": "honey_ticket",
      "label": "芳醇ハニーオレンジ枠",
      "requiredLevel": 18,
      "bg": "#FFE7B8",
      "border": "#EA580C",
      "accent": "#C2410C",
      "darkBg": "#3A230D",
      "darkBorder": "#FB923C"
    },
    {
      "id": "sakura_letter",
      "label": "春風さくらピンク枠",
      "requiredLevel": 25,
      "bg": "#FFD9E8",
      "border": "#EC4899",
      "accent": "#BE185D",
      "darkBg": "#3A1728",
      "darkBorder": "#F472B6"
    },
    {
      "id": "starlight_box",
      "label": "星影パープルシアター枠",
      "requiredLevel": 35,
      "bg": "#E3D9FF",
      "border": "#7C3AED",
      "accent": "#5B21B6",
      "darkBg": "#261A45",
      "darkBorder": "#A78BFA"
    },
    {
      "id": "grand_gold",
      "label": "特等席ゴールド枠",
      "requiredLevel": 50,
      "bg": "#FFF0A6",
      "border": "#CA8A04",
      "accent": "#854D0E",
      "darkBg": "#382C0B",
      "darkBorder": "#FACC15"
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
