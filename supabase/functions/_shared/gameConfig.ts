// supabase/functions/_shared/gameConfig.ts
// shared/game-config.json と完全同期すること（npm run check:config で自動検証）

export const GAME_CONFIG = {
  appVersion: '1.3.0',
  membershipTtlMinutes: 120,
  signedUrlTtlSeconds: 600,
  cooldownSeconds: 60,
  dailyXpPostLimit: 10,
  xpRewards: {
    text: 10,
    image: 20,
    draw: 25,
    dailyFirstPostBonus: 10,
  },
  levelThresholds: [0, 40, 100, 180, 280, 400, 540, 700, 880, 1080],
  levelOverflowStepXp: 220,
  limits: {
    canvasSize: 1200,
    textMaxChars: 120,
    captionMaxChars: 80,
    maxUploadBytes: 5242880,
    maxGifBytes: 3145728,
    minRotation: -15,
    maxRotation: 15,
    minCoord: 0,
    maxCoord: 1200,
  },
  sizeSpecs: {
    text: {
      sm: { label: '小', fontSize: 24, maxWidth: 360, padding: 22 },
      md: { label: '中', fontSize: 32, maxWidth: 440, padding: 26 },
      lg: { label: '大', fontSize: 42, maxWidth: 520, padding: 30 },
    },
    media: {
      sm: { label: '小', width: 180 },
      md: { label: '中', width: 260 },
      lg: { label: '大', width: 350 },
    },
  },
  decorations: {
    sticky: [
      { id: 'cream', label: 'クリーム', requiredLevel: 1, bg: '#FFFDF5', border: '#E5D8BF', text: '#2D2820', styleClass: 'sticky-cream' },
      { id: 'beige', label: 'ベージュ', requiredLevel: 1, bg: '#F4EAD8', border: '#DCCAB0', text: '#2D2820', styleClass: 'sticky-beige' },
      { id: 'mint', label: 'ミント', requiredLevel: 1, bg: '#EDF7EA', border: '#C4E6B4', text: '#1B4D2E', styleClass: 'sticky-mint' },
      { id: 'peach', label: 'ピーチ', requiredLevel: 3, bg: '#FCEAE4', border: '#EFC6B9', text: '#49312A', styleClass: 'sticky-peach' },
      { id: 'lavender', label: 'ラベンダー', requiredLevel: 3, bg: '#EFEAF9', border: '#D2C5EC', text: '#352C49', styleClass: 'sticky-lavender' },
      { id: 'nashi_gold', label: '梨ゴールド', requiredLevel: 5, bg: '#FFF9E4', border: '#C8A24A', text: '#423310', styleClass: 'sticky-nashi-gold' },
    ],
    frame: [
      { id: 'simple', label: 'シンプル枠', requiredLevel: 1, captionMode: 'attached', styleClass: 'frame-simple' },
      { id: 'cheki', label: 'チェキ風枠', requiredLevel: 3, captionMode: 'inside', styleClass: 'frame-cheki' },
      { id: 'tape_green', label: '緑マステ枠', requiredLevel: 3, captionMode: 'attached', styleClass: 'frame-tape-green' },
      { id: 'gold', label: '梨ゴールド枠', requiredLevel: 5, captionMode: 'inside', styleClass: 'frame-gold' },
      { id: 'tape_double', label: '二重マステ枠', requiredLevel: 5, captionMode: 'attached', styleClass: 'frame-tape-double' },
    ],
    pen: [
      { id: 'forest', label: '深緑', requiredLevel: 1, color: '#1B4D2E', isGradient: false },
      { id: 'brown', label: 'ブラウン', requiredLevel: 1, color: '#7A4B2A', isGradient: false },
      { id: 'ink', label: 'すみ黒', requiredLevel: 1, color: '#2D2820', isGradient: false },
      { id: 'coral', label: 'コーラル', requiredLevel: 3, color: '#E06C62', isGradient: false },
      { id: 'sky', label: 'スカイ', requiredLevel: 3, color: '#4BA3D6', isGradient: false },
      { id: 'lime', label: 'ライム', requiredLevel: 3, color: '#5DA63E', isGradient: false },
      { id: 'nashi_grad', label: '梨グラデ', requiredLevel: 5, color: '#5DA63E', isGradient: true, gradientStops: ['#1B4D2E', '#5DA63E', '#85C850'] },
    ],
  },
} as const;
