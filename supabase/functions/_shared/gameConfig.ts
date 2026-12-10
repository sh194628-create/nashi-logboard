// supabase/functions/_shared/gameConfig.ts
// shared/game-config.json から自動同期（直接編集せず shared/game-config.json を編集してください）

export const GAME_CONFIG = {
  "appVersion": "3.1.0",
  "membershipTtlMinutes": 120,
  "signedUrlTtlSeconds": 600,
  "cooldownSeconds": 60,
  "dailyXpPostLimit": 10,
  "xpRewards": {
    "text": 10,
    "image": 20,
    "draw": 25,
    "dailyFirstPostBonus": 10
  },
  "levelThresholds": [
    0,
    40,
    100,
    180,
    280,
    400,
    540,
    700,
    880,
    1080,
    1260,
    1440,
    1620,
    1800,
    1980,
    2160,
    2340,
    2520,
    2700,
    2880,
    3090,
    3300,
    3510,
    3720,
    3930,
    4140,
    4350,
    4560,
    4770,
    4980,
    5190,
    5400,
    5610,
    5820,
    6030,
    6270,
    6510,
    6750,
    6990,
    7230,
    7470,
    7710,
    7950,
    8190,
    8430,
    8670,
    8910,
    9150,
    9390,
    9630,
    9870,
    10110,
    10350,
    10590,
    10830,
    11110,
    11390,
    11670,
    11950,
    12230,
    12510,
    12790,
    13070,
    13350,
    13630,
    13910,
    14190,
    14470,
    14750,
    15030,
    15310,
    15590,
    15870,
    16150,
    16430,
    16760,
    17090,
    17420,
    17750,
    18080,
    18410,
    18740,
    19070,
    19400,
    19730,
    20060,
    20390,
    20720,
    21050,
    21380,
    21710,
    22040,
    22370,
    22700,
    23030,
    23360,
    23690,
    24020,
    24350,
    24680
  ],
  "levelOverflowStepXp": 220,
  "limits": {
    "canvasSize": 1200,
    "visibleBoardPosts": 400,
    "textMaxChars": 120,
    "twitterMaxChars": 200,
    "captionMaxChars": 80,
    "maxUploadBytes": 5242880,
    "maxGifBytes": 3145728,
    "minRotation": -15,
    "maxRotation": 15,
    "minCoord": 0,
    "maxCoord": 1200
  },
  "sizeSpecs": {
    "text": {
      "sm": {
        "label": "小",
        "fontSize": 24,
        "maxWidth": 360,
        "padding": 22
      },
      "md": {
        "label": "中",
        "fontSize": 32,
        "maxWidth": 440,
        "padding": 26
      },
      "lg": {
        "label": "大",
        "fontSize": 42,
        "maxWidth": 520,
        "padding": 30
      }
    },
    "media": {
      "sm": {
        "label": "小",
        "width": 180
      },
      "md": {
        "label": "中",
        "width": 260
      },
      "lg": {
        "label": "大",
        "width": 350
      }
    }
  },
  "decorations": {
    "sticky": [
      {
        "id": "cream",
        "label": "クリーム",
        "requiredLevel": 1,
        "bg": "#FFFDF5",
        "border": "#D8C7A8",
        "text": "#2D2820",
        "styleClass": "sticky-cream"
      },
      {
        "id": "beige",
        "label": "ベージュ",
        "requiredLevel": 1,
        "bg": "#EFE0C4",
        "border": "#BFA377",
        "text": "#2D2418",
        "styleClass": "sticky-beige"
      },
      {
        "id": "mint",
        "label": "ミント",
        "requiredLevel": 1,
        "bg": "#D2F5D8",
        "border": "#5FB870",
        "text": "#113A1F",
        "styleClass": "sticky-mint"
      },
      {
        "id": "peach",
        "label": "ピーチ",
        "requiredLevel": 3,
        "bg": "#FFD8CC",
        "border": "#E88B72",
        "text": "#4F1E12",
        "styleClass": "sticky-peach"
      },
      {
        "id": "lavender",
        "label": "ラベンダー",
        "requiredLevel": 3,
        "bg": "#E3D4FF",
        "border": "#9E7AE0",
        "text": "#2E1A59",
        "styleClass": "sticky-lavender"
      },
      {
        "id": "nashi_gold",
        "label": "梨ゴールド",
        "requiredLevel": 5,
        "bg": "#FFEFA8",
        "border": "#C9931B",
        "text": "#3F2B00",
        "styleClass": "sticky-nashi-gold"
      },
      {
        "id": "matcha_milk",
        "label": "抹茶ミルク",
        "requiredLevel": 7,
        "bg": "#C6E3B5",
        "border": "#608F49",
        "text": "#153816",
        "styleClass": "sticky-custom",
        "pattern": "none"
      },
      {
        "id": "grid_note",
        "label": "方眼ノート紙",
        "requiredLevel": 11,
        "bg": "#F5FAFF",
        "border": "#6FA3D6",
        "text": "#16324F",
        "styleClass": "sticky-grid-note",
        "pattern": "grid"
      },
      {
        "id": "sky_sorbet",
        "label": "ソーダシャーベット",
        "requiredLevel": 14,
        "bg": "#C2EEFF",
        "border": "#3AA6D4",
        "text": "#0B354A",
        "styleClass": "sticky-custom",
        "pattern": "none"
      },
      {
        "id": "kraft_paper",
        "label": "ナチュラルクラフト紙",
        "requiredLevel": 17,
        "bg": "#DFBE92",
        "border": "#9C7343",
        "text": "#36210C",
        "styleClass": "sticky-kraft",
        "pattern": "kraft"
      },
      {
        "id": "sakura_mist",
        "label": "さくら霞",
        "requiredLevel": 21,
        "bg": "#FFD4E5",
        "border": "#E0709B",
        "text": "#52142D",
        "styleClass": "sticky-custom",
        "pattern": "dots"
      },
      {
        "id": "chalk_board",
        "label": "黒板チョーク風",
        "requiredLevel": 25,
        "bg": "#183628",
        "border": "#B8894F",
        "text": "#F4FBF5",
        "styleClass": "sticky-chalk",
        "pattern": "chalk"
      },
      {
        "id": "lined_memo",
        "label": "大学ノート罫線",
        "requiredLevel": 29,
        "bg": "#FFF9EC",
        "border": "#B2A184",
        "text": "#292218",
        "styleClass": "sticky-lined",
        "pattern": "lined"
      },
      {
        "id": "lemon_tart",
        "label": "瀬戸内レモンタルト",
        "requiredLevel": 33,
        "bg": "#FFF28A",
        "border": "#D4B21E",
        "text": "#3D3100",
        "styleClass": "sticky-custom",
        "pattern": "none"
      },
      {
        "id": "washi_indigo",
        "label": "藍染め和紙",
        "requiredLevel": 37,
        "bg": "#CCDDF5",
        "border": "#4F74B3",
        "text": "#13264A",
        "styleClass": "sticky-washi",
        "pattern": "kraft"
      },
      {
        "id": "washi_kinpaku",
        "label": "金砂子和紙",
        "requiredLevel": 41,
        "bg": "#F7DF9C",
        "border": "#C28E27",
        "text": "#3D2905",
        "styleClass": "sticky-goldleaf",
        "pattern": "goldleaf"
      },
      {
        "id": "berry_macaron",
        "label": "ベリーマカロン",
        "requiredLevel": 46,
        "bg": "#F8C4E0",
        "border": "#C95495",
        "text": "#4E1133",
        "styleClass": "sticky-custom",
        "pattern": "dots"
      },
      {
        "id": "cafe_mocha",
        "label": "カフェモカメモ",
        "requiredLevel": 52,
        "bg": "#DFC7B2",
        "border": "#8F6A4E",
        "text": "#331E10",
        "styleClass": "sticky-custom",
        "pattern": "lined"
      },
      {
        "id": "mint_choco",
        "label": "チョコミントドット",
        "requiredLevel": 57,
        "bg": "#AEF2DE",
        "border": "#5C3D2E",
        "text": "#1A2E25",
        "styleClass": "sticky-custom",
        "pattern": "dots"
      },
      {
        "id": "night_constellation",
        "label": "夜空の星図",
        "requiredLevel": 60,
        "bg": "#131C42",
        "border": "#7593EB",
        "text": "#F0F4FF",
        "styleClass": "sticky-stars",
        "pattern": "stars"
      },
      {
        "id": "autumn_maple",
        "label": "秋色メープル",
        "requiredLevel": 66,
        "bg": "#FFD2B0",
        "border": "#D96B2B",
        "text": "#4D1F08",
        "styleClass": "sticky-custom",
        "pattern": "none"
      },
      {
        "id": "emerald_glass",
        "label": "翠玉ガラス紙",
        "requiredLevel": 72,
        "bg": "#B4F0D7",
        "border": "#22A876",
        "text": "#093B29",
        "styleClass": "sticky-custom",
        "pattern": "grid"
      },
      {
        "id": "pastel_holo",
        "label": "プリズムホログラム",
        "requiredLevel": 75,
        "bg": "#E6D6FF",
        "border": "#8B5CF6",
        "text": "#2A1459",
        "styleClass": "sticky-holo",
        "pattern": "holo"
      },
      {
        "id": "velvet_wine",
        "label": "ベルベットワイン",
        "requiredLevel": 83,
        "bg": "#451225",
        "border": "#E57A9B",
        "text": "#FFF0F5",
        "styleClass": "sticky-custom",
        "pattern": "stars"
      },
      {
        "id": "cyber_terminal",
        "label": "電脳ターミナル",
        "requiredLevel": 88,
        "bg": "#091A11",
        "border": "#4ADE80",
        "text": "#C7FFD4",
        "styleClass": "sticky-custom",
        "pattern": "grid"
      },
      {
        "id": "celestial_dawn",
        "label": "暁のオーロラ紙",
        "requiredLevel": 94,
        "bg": "#FFDCEB",
        "border": "#F59E0B",
        "text": "#471535",
        "styleClass": "sticky-holo",
        "pattern": "holo"
      },
      {
        "id": "imperial_nashi",
        "label": "黄金梨箔メモ",
        "requiredLevel": 98,
        "bg": "#FFE985",
        "border": "#D99B00",
        "text": "#382400",
        "styleClass": "sticky-goldleaf",
        "pattern": "goldleaf"
      }
    ],
    "frame": [
      {
        "id": "simple",
        "label": "シンプル枠",
        "requiredLevel": 1,
        "captionMode": "attached",
        "styleClass": "frame-simple"
      },
      {
        "id": "cheki",
        "label": "チェキ風枠",
        "requiredLevel": 3,
        "captionMode": "inside",
        "styleClass": "frame-cheki"
      },
      {
        "id": "tape_green",
        "label": "緑マステ枠",
        "requiredLevel": 3,
        "captionMode": "attached",
        "styleClass": "frame-tape-green"
      },
      {
        "id": "gold",
        "label": "梨ゴールド枠",
        "requiredLevel": 5,
        "captionMode": "inside",
        "styleClass": "frame-gold"
      },
      {
        "id": "tape_double",
        "label": "二重マステ枠",
        "requiredLevel": 5,
        "captionMode": "attached",
        "styleClass": "frame-tape-double"
      },
      {
        "id": "dot_tape",
        "label": "水玉マステ枠",
        "requiredLevel": 8,
        "captionMode": "attached",
        "styleClass": "frame-dot-tape",
        "frameBg": "#FFFFFF",
        "frameBorder": "#DCE5D8",
        "tapeColor": "#85C850"
      },
      {
        "id": "wood_natural",
        "label": "ナチュラル木目額縁",
        "requiredLevel": 13,
        "captionMode": "inside",
        "styleClass": "frame-wood",
        "frameBg": "#EBD5B3",
        "frameBorder": "#9C7343",
        "tapeColor": ""
      },
      {
        "id": "film_35mm",
        "label": "35mmシネマフィルム",
        "requiredLevel": 15,
        "captionMode": "inside",
        "styleClass": "frame-film",
        "frameBg": "#1C1C1E",
        "frameBorder": "#3A3A3E",
        "tapeColor": ""
      },
      {
        "id": "gingham_pink",
        "label": "赤チェックマステ枠",
        "requiredLevel": 19,
        "captionMode": "attached",
        "styleClass": "frame-gingham",
        "frameBg": "#FFFDFB",
        "frameBorder": "#F0C4C8",
        "tapeColor": "#E57373"
      },
      {
        "id": "stamp_post",
        "label": "エアメール切手風枠",
        "requiredLevel": 24,
        "captionMode": "inside",
        "styleClass": "frame-airmail",
        "frameBg": "#FAF8F5",
        "frameBorder": "#5C85B8",
        "tapeColor": ""
      },
      {
        "id": "botanical_leaf",
        "label": "深緑ボタニカル枠",
        "requiredLevel": 28,
        "captionMode": "inside",
        "styleClass": "frame-botanical",
        "frameBg": "#EFF8EC",
        "frameBorder": "#3B7A4A",
        "tapeColor": ""
      },
      {
        "id": "sakura_petal",
        "label": "春桜ペタル枠",
        "requiredLevel": 34,
        "captionMode": "inside",
        "styleClass": "frame-sakura",
        "frameBg": "#FFF5F8",
        "frameBorder": "#F4A6BE",
        "tapeColor": ""
      },
      {
        "id": "marine_summer",
        "label": "サマーマリン枠",
        "requiredLevel": 39,
        "captionMode": "attached",
        "styleClass": "frame-marine",
        "frameBg": "#F0FAFF",
        "frameBorder": "#4FA8D8",
        "tapeColor": "#38BDF8"
      },
      {
        "id": "antique_bronze",
        "label": "アンティーク銅額縁",
        "requiredLevel": 44,
        "captionMode": "inside",
        "styleClass": "frame-antique",
        "frameBg": "#F5ECE0",
        "frameBorder": "#8C583A",
        "tapeColor": ""
      },
      {
        "id": "neon_cyber_frame",
        "label": "サイバーネオン枠",
        "requiredLevel": 49,
        "captionMode": "inside",
        "styleClass": "frame-neon",
        "frameBg": "#101A15",
        "frameBorder": "#85C850",
        "tapeColor": ""
      },
      {
        "id": "washi_frame",
        "label": "抹茶和紙フレーム",
        "requiredLevel": 55,
        "captionMode": "inside",
        "styleClass": "frame-matcha",
        "frameBg": "#EEF5E8",
        "frameBorder": "#5B8C4A",
        "tapeColor": ""
      },
      {
        "id": "starry_frame",
        "label": "ミッドナイト星枠",
        "requiredLevel": 63,
        "captionMode": "inside",
        "styleClass": "frame-starry",
        "frameBg": "#151C33",
        "frameBorder": "#8DA4EF",
        "tapeColor": ""
      },
      {
        "id": "lace_ribbon",
        "label": "クラシカルリボン枠",
        "requiredLevel": 69,
        "captionMode": "attached",
        "styleClass": "frame-ribbon",
        "frameBg": "#FFF9FB",
        "frameBorder": "#E5B3C7",
        "tapeColor": "#F472B6"
      },
      {
        "id": "holo_prism_frame",
        "label": "プリズムホログラム枠",
        "requiredLevel": 78,
        "captionMode": "inside",
        "styleClass": "frame-holo",
        "frameBg": "#F7F3FF",
        "frameBorder": "#A78BFA",
        "tapeColor": ""
      },
      {
        "id": "obsidian_gold",
        "label": "黒曜＆金線フレーム",
        "requiredLevel": 86,
        "captionMode": "inside",
        "styleClass": "frame-obsidian",
        "frameBg": "#171512",
        "frameBorder": "#D4AF37",
        "tapeColor": ""
      },
      {
        "id": "royal_gold_frame",
        "label": "ロイヤル金箔額縁",
        "requiredLevel": 95,
        "captionMode": "inside",
        "styleClass": "frame-royal-gold",
        "frameBg": "#FFF8DC",
        "frameBorder": "#EAB308",
        "tapeColor": ""
      }
    ],
    "pen": [
      {
        "id": "forest",
        "label": "深緑",
        "requiredLevel": 1,
        "color": "#1B4D2E",
        "isGradient": false
      },
      {
        "id": "brown",
        "label": "ブラウン",
        "requiredLevel": 1,
        "color": "#7A4B2A",
        "isGradient": false
      },
      {
        "id": "ink",
        "label": "すみ黒",
        "requiredLevel": 1,
        "color": "#2D2820",
        "isGradient": false
      },
      {
        "id": "coral",
        "label": "コーラル",
        "requiredLevel": 3,
        "color": "#E06C62",
        "isGradient": false
      },
      {
        "id": "sky",
        "label": "スカイ",
        "requiredLevel": 3,
        "color": "#4BA3D6",
        "isGradient": false
      },
      {
        "id": "lime",
        "label": "ライム",
        "requiredLevel": 3,
        "color": "#5DA63E",
        "isGradient": false
      },
      {
        "id": "nashi_grad",
        "label": "梨グラデ",
        "requiredLevel": 5,
        "color": "#5DA63E",
        "isGradient": true,
        "gradientStops": [
          "#1B4D2E",
          "#5DA63E",
          "#85C850"
        ]
      },
      {
        "id": "berry_pink",
        "label": "ベリーピンク",
        "requiredLevel": 4,
        "color": "#EC4899",
        "isGradient": false
      },
      {
        "id": "marigold",
        "label": "マリーゴールド",
        "requiredLevel": 9,
        "color": "#F59E0B",
        "isGradient": false
      },
      {
        "id": "violet_ink",
        "label": "すみれインク",
        "requiredLevel": 16,
        "color": "#8B5CF6",
        "isGradient": false
      },
      {
        "id": "mint_marker",
        "label": "ミントマーカー",
        "requiredLevel": 22,
        "color": "#10B981",
        "isGradient": false
      },
      {
        "id": "sunset_grad",
        "label": "夕焼けグラデ",
        "requiredLevel": 27,
        "color": "#F97316",
        "isGradient": true,
        "gradientStops": [
          "#EF4444",
          "#F97316",
          "#FACC15"
        ]
      },
      {
        "id": "turquoise",
        "label": "ターコイズブルー",
        "requiredLevel": 32,
        "color": "#06B6D4",
        "isGradient": false
      },
      {
        "id": "sakura_grad",
        "label": "春風さくらグラデ",
        "requiredLevel": 38,
        "color": "#F472B6",
        "isGradient": true,
        "gradientStops": [
          "#F9A8D4",
          "#F472B6",
          "#C084FC"
        ]
      },
      {
        "id": "crimson_red",
        "label": "クリムゾンレッド",
        "requiredLevel": 43,
        "color": "#DC2626",
        "isGradient": false
      },
      {
        "id": "rainbow_prism",
        "label": "レインボープリズム",
        "requiredLevel": 50,
        "color": "#8B5CF6",
        "isGradient": true,
        "gradientStops": [
          "#EF4444",
          "#22C55E",
          "#3B82F6"
        ]
      },
      {
        "id": "ocean_grad",
        "label": "深海オーシャングラデ",
        "requiredLevel": 58,
        "color": "#0284C7",
        "isGradient": true,
        "gradientStops": [
          "#0EA5E9",
          "#2563EB",
          "#4F46E5"
        ]
      },
      {
        "id": "neon_lime_pen",
        "label": "エレクトリック梨ライム",
        "requiredLevel": 65,
        "color": "#84CC16",
        "isGradient": false
      },
      {
        "id": "aurora_grad",
        "label": "極光オーロラペン",
        "requiredLevel": 73,
        "color": "#14B8A6",
        "isGradient": true,
        "gradientStops": [
          "#34D399",
          "#38BDF8",
          "#A855F7"
        ]
      },
      {
        "id": "rose_gold_grad",
        "label": "ローズゴールドペン",
        "requiredLevel": 82,
        "color": "#F43F5E",
        "isGradient": true,
        "gradientStops": [
          "#FDA4AF",
          "#FB7185",
          "#D97706"
        ]
      },
      {
        "id": "gold_glitter_pen",
        "label": "黄金スパークルグラデ",
        "requiredLevel": 91,
        "color": "#EAB308",
        "isGradient": true,
        "gradientStops": [
          "#FEF08A",
          "#EAB308",
          "#B45309"
        ]
      }
    ]
  }
} as const;
