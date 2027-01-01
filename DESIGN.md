# DESIGN.md — 梨LogBoard デザインシステム仕様書

> **Format**: Google Labs `DESIGN.md` 準拠（Design System Specification for Human & AI Agents）  
> **Product**: 梨LogBoard（by 梨Inc.）および梨エコシステム（梨Portal / 梨LogBoard / 梨Live / 梨Arcade）  
> **Source of Truth**: 現行コードベース（`src/styles/main.css`, `src/styles/portal-arcade.css`, `src/styles/live-overlay.css`, `tailwind.config.ts`, `shared/game-config.json`, `src/features/**`）から抽出

---

## 1. Visual Theme & Atmosphere（世界観・トーン＆マナー）

梨LogBoard は、特定 Discord サーバーメンバー限定の共有コルクボード Web アプリである。UI 全体は **「木漏れ日と紙文具の温もりがある共有スペース」** をコンセプトとし、公式ロゴの背景色（`#F4EAD8`）を起点としたオフホワイト／ナチュラルベージュの紙面と、セージグリーン〜深緑の落ち着いた植物アクセントで構成する。

- **世界観の統一範囲**:
  - **梨LogBoard（通常ボード / セットログ / Twitterモード）**・**梨Portal**・**梨Live** は、同一のナチュラルベージュ × セージグリーン × 深緑トーンを共有する。
  - **梨Arcade（`.arcade-*` / `.slope-*` / `.icchi-*`）** は「深夜のゲームセンター」演出として独立隔離されたスタイル領域であり、LogBoard・Portal・Live の配色へ影響させない。
  - **OBS 透過オーバーレイ（`src/styles/live-overlay.css`）** は配信画面合成用の独立シートとして管理する。
- **デザイン原則**:
  - **主役は常にボード上の投稿**: 周囲のクローム（ヘッダー・モード切替・サイドバー・フッター）は落ち着いた紙面トーンで一歩引き、付箋・写真・手書きが自然に映えるコントラストを保つ。
  - **触感のある文具メタファー**: 2px の温かみあるベージュ枠線、控えめな紙影、穏やかな角丸、スタンプ押印のような短く小気味よい動きで構成する。
  - **ブランドロゴの絶対ルール**: `public/assets/Gemini_Generated_Image.jpeg` は一切加工禁止（トリミング・色調補正・SVG化・文字追加・再圧縮不可）。表示時は常に `.brand-logo-img`（`aspect-ratio: 1 / 1; object-fit: contain; display: block;`）を維持し、ロゴ背景色 `#F4EAD8` に自然に馴染ませる。

---

## 2. Color Palette & Semantic Roles（カラーパレット＆トークン）

現行コードの CSS カスタムプロパティ（`src/styles/main.css`）および `tailwind.config.ts` に定義された実値をそのままトークンとして運用する。

### 2.1 Neutral / Paper Surface & Ink（オフホワイト・ベージュ系・ライト基準）

| トークン / CSS変数 | HEX | RGB値 | 主な用途・ロール |
| :--- | :--- | :--- | :--- |
| `beige-50` (`--c-beige-50`) | `#FBF7EE` | `251 247 238` | オフホワイト面。ヘッダー、フッター、モーダル、主要カード、仮想ボード盤面ベース |
| `beige-150` (`--c-beige-150`) | `#F6EFE2` | `246 239 226` | ウォームクリーム面。補助ボタン、権限説明枠、シンプル枠の付属キャプション背景 |
| `beige-100` (`--c-beige-100`) | `#F4EAD8` | `244 234 216` | ナチュラルベージュ基準色（公式ロゴ背景色一致）。ページ全体背景、スマホドロワー背景 |
| `beige-200` (`--c-beige-200`) | `#ECE0C8` | `236 224 200` | セカンダリ面。モード切替コンテナ、非アクティブタブ、進捗バー軌道、補助アクションボタン |
| `beige-300` (`--c-beige-300`) | `#DCCAB0` | `220 202 176` | 標準境界線。ヘッダー・フッター区切り、カード・モーダル・入力欄・ボード外枠 |
| `beige-400` (`--c-beige-400`) | `#C7B18E` | `199 177 142` | 強め境界線・補助表現。画像アップロード破線枠、ボード盤面ドット、オフライン状態ドット |
| `beige-700` / `beige-600` (`--c-beige-700`) | `#655A49` | `101 90 73` | 補助インク。メタ情報、日時、文字数カウンタ、ヘルプ文言、バージョン表記 |
| `beige-800` (`--c-beige-800`) | `#494034` | `73 64 52` | サブ本文インク。キャプション本文、セカンダリボタン文字、回転角ラベル |
| `beige-900` (`--c-beige-900`) | `#2D2820` | `45 40 32` | プライマリインク。見出し、本文、入力値、標準アイコン |

### 2.2 Brand Accent（セージグリーン〜深緑系）

| トークン / CSS変数 | HEX | RGB値 | 主な用途・ロール |
| :--- | :--- | :--- | :--- |
| `nashi-50` (`--c-nashi-50`) | `#F2FAEE` | `242 250 238` | 極淡セージ。選択済みオプション・サイズ選択アクティブ背景 |
| `nashi-100` (`--c-nashi-100`) | `#E2F3DA` | `226 243 218` | ソフトセージ。レベル・カテゴリバッジ、Portal戻り導線、仮配置案内バナー背景 |
| `nashi-200` (`--c-nashi-200`) | `#C4E6B4` | `196 230 180` | セージグリーン。テキスト選択ハイライト、ホバー背景、マステ枠ボーダー |
| `nashi-300` (`--c-nashi-300`) | `#9ED484` | `158 212 132` | フレッシュセージ。セージ系ボタン・バッジの境界線 |
| `nashi-400` | `#85C850` | `133 200 80` | 梨ライム。LIVE接続ドット、XPバー終端、更新バナーCTA、セットログ／返信バッジ枠 |
| `nashi-500` | `#5DA63E` | `93 166 62` | リーフグリーン。プライマリボタンのグラデ終端、選択投稿アウトライン、仮配置点線枠 |
| `nashi-600` | `#2E723C` | `46 114 60` | モス深緑。フォーカス枠、NEWバッジ、Portal初期表示の選択枠 |
| `nashi-700` | `#1B4D2E` | `27 77 46` | 梨ディープグリーン（主アクセント）。プライマリCTA、アクティブタブ、Lvバッジ、モバイルメニューボタン |
| `nashi-800` (`--c-nashi-800`) | `#123820` | `18 56 32` | 最深フォレスト。セージバッジ内文字、アップデート通知バナー背景、セットログ時刻バッジ背景 |

### 2.3 Semantic & Status Colors（状態・フィードバック）

| 用途 | 現行カラー値 | 使用箇所 |
| :--- | :--- | :--- |
| 成功 / 確定 | `bg-nashi-700` (`#1B4D2E`) / `border-nashi-600` (`#2E723C`) / `text-white` | 成功トースト、決定ボタン |
| 情報トースト | `bg-beige-900` (`#2D2820`) / `text-beige-50` (`#FBF7EE`) | 他メンバー投稿通知などの一般トースト |
| 返信元ハイライト / 注意 | `#F59E0B` (`amber-500`) / `#FFFBEB` / `#1F1600` / `amber-50`・`amber-300` | 返信元投稿の点滅枠・誘導SVG破線、ストレージ80%警告、環境変数未設定案内 |
| エラー / 拒否 / 超過 | `#DC2626` (`red-600`) / `red-700` / `red-50` / `red-200` | 403非所属ブロック、文字数超過、ストレージ92%逼迫、エラートースト |
| 補助アクセント（梨ゴールド） | `#C8A24A` / `#C9931B` / `#FFFDF5` → `#F7E6AD` | Lv.5解放「梨ゴールド」付箋・画像枠、紙吹雪 |
| 補助バッジテキスト（深緑上） | `#E8F8DC` / `#D6F5C9` | 深緑CTA上のXPサブ表記、更新バナー補助文言 |

### 2.4 Board Content Palette（付箋・画像枠・手書きペン）

ボード上の装飾カラー定義は `shared/game-config.json` を単一の真実の源（SSOT）とする。

- **初期基本付箋（Lv.1〜5 代表値）**:
  - クリーム（`cream`）: 背景 `#FFFDF5` / 枠 `#D8C7A8` / 文字 `#2D2820`
  - ベージュ（`beige`）: 背景 `#EFE0C4` / 枠 `#BFA377` / 文字 `#2D2418`
  - ミント（`mint`）: 背景 `#D2F5D8` / 枠 `#5FB870` / 文字 `#113A1F`
  - ピーチ（`peach`, Lv.3）: 背景 `#FFD8CC` / 枠 `#E88B72` / 文字 `#4F1E12`
  - ラベンダー（`lavender`, Lv.3）: 背景 `#E3D4FF` / 枠 `#9E7AE0` / 文字 `#2E1A59`
  - 梨ゴールド（`nashi_gold`, Lv.5）: 背景 `#FFF5C2`→`#FFE680` / 枠 `#C9931B` / 文字 `#3F2B00`
  - （ほか Lv.7〜98 解放付箋は `shared/game-config.json` の `decorations.sticky` 全27種を参照）
- **初期基本フォト枠**:
  - `frame-simple`（白 `#FFFFFF` + 枠 `#DCCAB0`）、`frame-cheki`（白 `#FFFFFF` + 枠 `#E5D8BF` + 下余白キャプション）、`frame-tape-green`（枠 `#C4E6B4` + 上部半透明緑マステ `rgba(133, 200, 80, 0.78)`）、`frame-gold`（金枠 `#C8A24A`）、`frame-tape-double`（左右ドット柄緑マステ）
- **初期基本手書きペン**:
  - 深緑 `#1B4D2E`、ブラウン `#7A4B2A`、すみ黒 `#2D2820`（ほか全22種を SSOT 管理）

### 2.5 Existing Dark Toggle & Isolated Sub-Worlds（既存互換トークン）

- **既存ダーク切替（`html.dark` / `src/utils/theme.ts`）**: 既存のライト／ダーク切替トグル用として、温かみのあるダークコルク系トークン（`#181613`, `#24201B`, `#1E1B17`, `#312C25`, `#484036`, `#F7F2E8`, 補正アクセント `#9CE66E` / `#85D858`）が存在する。UI改修時はこの既存切替を壊さず維持し、新規に汎用黒/スレート系のダークモードへ置き換えない。
- **梨Arcade 隔離領域（`src/styles/portal-arcade.css`）**: `.arcade-root` / `.slope-stage` / `.icchi-stage` 配下のみ `#060B08`〜`#0A130E` + `#85C850` / `#F4C95D` を使用。梨LogBoard・梨Portal の標準スタイルへ持ち込まない。

---

## 3. Typography Rules（タイポグラフィ設計）

### 3.1 Font Families（フォントファミリー）

1. **アプリ UI 全体（`tailwind.config.ts` `font-sans`）**:
   ```css
   -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN",
   "Noto Sans JP Variable", "Noto Sans JP", "Yu Gothic",
   "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif
   ```
   - バンドル済みセルフホストフォント `@fontsource-variable/noto-sans-jp` を `src/main.ts` で読み込み。
2. **フォーム入力要素保護（`src/styles/main.css`）**:
   - `select, input, textarea` は iOS WebKit でのバリアブル日本語フォント起因クラッシュを防ぐため、システムゴシック（`-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`）を明示維持する。
3. **1200×1200 仮想キャンバス専用（`.board-canvas` / `src/utils/fonts.ts` — 変更厳禁）**:
   ```css
   font-family: "Noto Sans JP Variable", "Noto Sans JP", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
   -webkit-text-size-adjust: 100%;
   text-size-adjust: 100%;
   font-kerning: none;
   font-variant-ligatures: none;
   letter-spacing: 0px;
   ```
   - Web 描画と Discord 定期便書き出し画像の文字幅・改行位置を完全一致させるため、`ensureBoardFontReady()` と上記メトリクス固定を維持する。

### 3.2 Type Scale & Hierarchy（現行スケールと整理方針）

| 階層 | 現行クラス・サイズ | ウェイト | 用途 |
| :--- | :--- | :--- | :--- |
| アプリ名・ログイン見出し | `text-2xl` (24px) / `text-sm sm:text-lg` (14–18px) | `font-black` (900) | ログイン画面 `<h1>`、ヘッダーブランドタイトル |
| セクション / モーダル見出し | `text-base` (16px) / `text-sm` (14px) | `font-black` (900) | ドロワー見出し、Portal セクション、モーダルヘッダー |
| 本文・入力・プライマリCTA | `text-sm` (14px) / `text-base` (16px) | `font-medium` (500) 〜 `font-black` (900) | 確認バー本文、投稿テキストエリア、下部投稿ボタン |
| 操作ラベル・タブ・ログ行 | `text-xs` (12px) | `font-bold` (700) 〜 `font-black` (900) | ナビボタン、モードタブ、サイドバーログ・ランキング |
| 補助メタ・バッジ・数値 | `text-[10px]`〜`text-[11px]` + `tabular-nums` | `font-bold` (700) 〜 `font-black` (900) | バージョン、XP・容量数値、サブ説明、ピルラベル |

- **UI改修時のタイポグラフィ指針**:
  - 新規フォントファミリーは増やさず、現行の日本語ゴシック1系統＋`tabular-nums` で完結させる。
  - 数値（XP、残秒数、文字数カウンタ、ストレージMB/％）には必ず `tabular-nums` を適用する。
  - 重要度の低いマイクロテキスト（`9px–10px`）の乱発を避け、視認性と階層をウェイトとインク色（`beige-900` / `beige-800` / `beige-700`）で明確に整理する。

### 3.3 Virtual Board Fixed Typography（1200×1200 内固定・SSOT・変更厳禁）

| 対象 | サイズ定義（`shared/game-config.json` / `main.css`） |
| :--- | :--- |
| テキスト付箋 `sm` / `md` / `lg` | `24px` (maxW `360px`, pad `22px`) / `32px` (maxW `440px`, pad `26px`) / `42px` (maxW `520px`, pad `30px`)、`line-height: 1.45`、`font-weight: 700` |
| 写真キャプション（`.caption-inside` / `.caption-attached`） | `18px`、`line-height: 1.35`、`font-weight: 700` |
| メディア表示幅 `sm` / `md` / `lg` | `180px` / `260px` / `350px` |
| セットログ時刻バッジ（`.setlog-time-badge`） | `14px`、`height: 24px`、`padding: 0 9px` |
| Twitter返信先バッジ（`.twitter-reply-badge`） | `12px`、`height: 22px`、`padding: 0 8px` |

---

## 4. Layout, Spacing, Radius & Elevation（レイアウト・余白・角丸・影）

### 4.1 Breakpoints & Shell Layout（画面構成とブレイクポイント）

- **主ブレイクポイント**: **`900px`**（`src/styles/main.css` の `.pc-only` / `.mobile-only`、`@media (max-width: 899px)`）
  - **PC（≥ 900px）**: ビューポート高 `100dvh` 固定シェル。上部ヘッダー → 左メインカラム（モード切替バー + お題/容量バナー + 正方形ボードステージ + 確認バー）＋ 右固定サイドバー → 下部投稿/仮配置フッター。
  - **スマホ（≤ 899px）**: 縦レイアウト。ヘッダーのハンバーガーボタンから右スライドドロワー（`w-[88vw] max-w-sm`）でサイドバー・補助メニューを展開。ボード外枠は `width: 100%; max-width: 560px;`。
- **補助ブレイクポイント**: Tailwind 標準 `sm`（`640px`）でパディング、ラベル省略、ボタン幅を微調整。
- **梨Portal コンテナ**: `max-width: 980px`、中央配置、`padding: 1.25rem 1rem 3rem`、`gap: 1.25rem`。

### 4.2 Spacing Scale（余白トークン実測値）

| 用途 | 現行値（Tailwind / CSS） |
| :--- | :--- |
| ページ・モーダル外周余白 | `p-4` (16px) / ボードステージ `p-1 sm:p-2` (4–8px) |
| ヘッダーパディング | `px-2.5 sm:px-5 py-2` (10–20px / 8px)、要素間 `gap-1.5 sm:gap-2` |
| フッターパディング | `px-3 py-2.5` (12px / 10px)、内部 `max-w-4xl mx-auto`、`gap-1.5`〜`gap-2` |
| セクション・カード内部余白 | 小 `p-2.5`〜`p-3` (10–12px)、標準 `p-3.5`〜`p-5` (14–20px)、ログインカード `p-7 sm:p-8` (28–32px) |
| ボタンパディング | コンパクト `px-2.5 py-1.5`、標準 `px-3 py-2`、プライマリCTA `px-5 py-2.5`〜`py-3.5` |
| リスト・カード間ギャップ | 密 `gap-1`〜`gap-1.5` (4–6px)、標準 `gap-2`〜`gap-3` (8–12px)、セクション間 `gap-5` (`1.25rem`) |

### 4.3 Border Radius Scale（角丸トークン）

| レベル | 値 | 使用箇所 |
| :--- | :--- | :--- |
| `rounded-lg` | `8px` (`0.5rem`) | ヘッダーロゴ枠、ズーム操作ボタン、確認バー内ボタン、仮配置セレクト・0°リセット（ボード内画像は `6px`） |
| `rounded-xl` | `12px` (`0.75rem`) | ヘッダーナビボタン、フォーム入力欄、ログリスト項目、トースト、サイドバータブ・Lvバッジ（ボード内枠は `10px`〜`12px`） |
| `rounded-2xl` | `16px` (`1rem`) | モード切替バー、お題バナー、確認バー、サイドバーカード、下部投稿ボタン、更新バナー、画像選択ドロップ枠（ボードスマホ `14px`、付箋 `14px`） |
| `rounded-3xl` | `24px` (`1.5rem`) | ログインカード、Portalセクション、大型モーダルカード（ボードPC外枠 `18px`、Portalアプリカード `1.35rem`） |
| `rounded-full` | `9999px` | アバター、XP/ストレージ進捗バー、ステータス/カテゴリピル、LIVEドット、返信バッジ |

### 4.4 Borders & Elevation（境界線と影）

- **境界線**:
  - 構造サーフェス（ヘッダー下線、フッター上線、ボード外枠、主要カード、入力欄、モーダル）: `2px solid`（`border-2 border-beige-300` / 強調時 `border-nashi-500`・`border-nashi-600`）
  - 補助ボタン・リスト項目・バナー: `1px solid`（`border border-beige-300` / `border-beige-200` / `border-nashi-300`）
- **シャドウ（`tailwind.config.ts` / `main.css`）**:
  - `shadow-sm`: ヘッダー・サイドバーカード・お題バナーの軽い浮き上がり
  - `shadow-soft`: `0 6px 24px -4px rgba(45, 40, 32, 0.10)`（プライマリボタン、フッター、確認バー、トースト）
  - `shadow-board`: `0 14px 40px -8px rgba(45, 40, 32, 0.16), inset 0 0 0 1px rgba(255,255,255,0.75)`（ログインカード、ボード外枠、ドロワー、更新バナー）
  - `shadow-sticky`: `0 6px 16px rgba(45, 40, 32, 0.15)`（ボード上付箋 `.sticky-card`: `0 8px 22px rgba(0, 0, 0, 0.22)`）
  - `shadow-draft`: `0 18px 36px rgba(27, 77, 46, 0.30)`（仮配置ドラッグ中 `.board-item-draft`: `0 18px 36px rgba(27, 77, 46, 0.35)`）

### 4.5 Motion & Interaction（モーション指針）

- **現行キーフレーム**:
  - `stampPlace`（`280ms cubic-bezier(0.22, 1, 0.36, 1)`）: 投稿決定時のスタンプ着地演出（`--post-rot` を維持）
  - `replyTargetPulse`（`1.6s ease-in-out infinite`）: 返信元投稿のハイライト点滅
  - `confettiFall`（`2.2s ease-in`）: レベルアップ・達成時の紙吹雪
  - `portal-app-card:hover`: `transform: translateY(-2px)`（`160ms ease`）
- **UI改修ルール**:
  - インタラクション遷移は `140ms〜240ms`・`cubic-bezier(0.22, 1, 0.36, 1)` を基本とし、対象プロパティ（`background-color`, `border-color`, `transform`, `opacity`）を明示指定する（`transition: all` の乱用を避ける）。
  - すべての新規アニメーションで `@media (prefers-reduced-motion: reduce)` に対応する。

---

## 5. Component Inventory（現行コンポーネント一覧）

| カテゴリ | コンポーネント | 実装ファイル | 役割・UI特徴 |
| :--- | :--- | :--- | :--- |
| **認証** | LoginGate | `src/features/auth/LoginGate.ts` | 中央配置カード、無加工ロゴ（`w-40 h-40`）、Discord OAuth CTA、`guilds`権限説明・免責、403遮断UI、右上テーマ切替 |
| **レイアウト** | HeaderBar | `src/features/layout/HeaderBar.ts` | ブランドロゴ・タイトル・バージョン・LIVE状態。PCは横並びナビ（Portal戻り/テーマ/更新/アーカイブ/更新履歴/ログアウト）、スマホは短縮導線＋Lvピル＋ハンバーガー |
| **レイアウト** | MobileDrawer | `src/features/layout/MobileDrawer.ts` | 右スライドシート（`w-[88vw] max-w-sm`）。2列クイックアクション＋`SidebarContent` 統合 |
| **フィードバック** | ToastAndConfetti | `src/features/layout/ToastAndConfetti.ts` | 右上フローティングトースト（`info` / `success` / `error`）＆紙吹雪演出 |
| **フィードバック** | UpdatePromptBanner | `src/features/layout/UpdatePromptBanner.ts` | 画面上部フローティング更新検知バナー（`#123820/95` 背景＋`#85C850` 枠＆更新ボタン） |
| **ボード本体** | BoardCanvas | `src/features/board/BoardCanvas.ts` | 1200×1200 固定仮想キャンバス、閲覧時ズーム（100%〜300%）＆パン制御、右下ズームコントロール、仮配置ドラッグ・返信誘導SVGライン |
| **ボード本体** | BoardItemRenderer | `src/features/board/BoardItemRenderer.ts` | 付箋・写真枠・手書きカード・セットログ時刻バッジ・Twitter返信バッジの DOM 描画 |
| **ボード本体** | InspectBar | `src/features/board/InspectBar.ts` | 確定済み投稿タップ時の下部確認カード（種別/モードタグ、投稿者、日時、URL自動リンク＆カード、拡大ボタン） |
| **ボード本体** | ImageLightboxModal | `src/features/board/ImageLightboxModal.ts` | 画像・手書き投稿の拡大ライトボックス |
| **モード切替** | ModeSwitcherBar | `src/features/board-modes/ModeSwitcherBar.ts` | 3モード（通常 / セットログ / Twitter）セグメントタブ＋仮配置中ガイドバナー |
| **モード画面** | SetlogModeView / Camera / Slideshow | `src/features/board-modes/SetlogModeView.ts` 他 | 朝4:00切替24時間タイムテーブル、スタンプ＆一言メモ、カメラ撮影モーダル、スライドショー |
| **モード画面** | TwitterModeView | `src/features/board-modes/TwitterModeView.ts` | 梨Inc.ベージュ＆緑タイムラインUI、リプライ作成・通常ボード配置連携 |
| **投稿・仮配置** | DraftToolbar | `src/features/composer/DraftToolbar.ts` | 下部固定フッター。通常時（付箋/画像＋ひとこと/手書きの3ボタン＋残クールタイム）と仮配置時（サイズ3段階・傾きスライダー・デコ選択・キャプション・キャンセル/決定）を切替 |
| **投稿モーダル** | TextPostModal / ImagePostModal / DrawPostModal / EmojiPicker | `src/features/composer/*.ts` | 付箋入力（120文字）、画像選択＆EXIF自動削除（静止画5MB/GIF 3MB）＆キャプション（80文字）、480px手書きキャンバス、共通絵文字ピッカー |
| **サイドバー** | SidebarContent | `src/features/sidebar/SidebarContent.ts` | 自プロフィール＆Lv進捗カード、レベル報酬導線、直近ログ / 4種ランキング（累計XP・月間XP・累計日数・連続日数）タブ |
| **バナー** | TopicBanner / StorageAlertBanner | `src/features/sidebar/*.ts` | 今日のお題バー、ストレージ使用率警告バナー |
| **機能モーダル** | ArchiveModal / ChangelogModal / RewardsModal | `src/features/{archive,changelog,rewards}/*.ts` | 定期アーカイブ閲覧、バージョン別更新履歴、Lv1〜100報酬着せ替えカタログ |
| **他アプリ画面** | PortalScreen | `src/features/portal/PortalScreen.ts` | 中継ハブ、アプリカード、総合梨ランク、サーバー全体ストレージモニター、初期表示ページ設定、18種着せ替えテーマ |
| **他アプリ画面** | LiveScreen / LiveStudioView / LiveSettingsModal / LiveOverlayScreen | `src/features/live/**` | Discord配信連動視聴者＆配信者画面、コメント装飾カスタム、OBS透過オーバーレイ |
| **他アプリ画面** | ArcadeScreen / Games / Previews / Spectate | `src/features/arcade/**` | 隔離スタイル（`.arcade-*`）の深夜ゲーセンロビー、3D/2Dゲーム、実績解除モーダル、リアルタイム観戦 |

---

## 6. Guardrails & Non-Negotiable Constraints（禁止事項・絶対ルール）

UI 改修・スタイル調整を行うすべての作業者および AI エージェントは、以下の禁止事項を**例外なく厳守**する。

### 6.1 技術スタック・0円運用の維持
- **素の HTML・CSS・JavaScript＋GitHub Pages の 0 円運用を維持し、React・Tailwind CSS・ビルドツール等を勝手に導入しない。**
  - ※現行リポジトリの運用構成（Vanilla DOM ヘルパー `src/utils/dom.ts` ＋ TypeScript ＋ 既存設定済みの静的配信パイプライン、`logboard.html` のレガシー構成含む）を勝手に刷新・肥大化させないこと。React / Vue / Svelte / Next.js 等の UI フレームワーク、追加の CSS ライブラリ、新規ビルドツールや有料ホスティング依存を一切追加しない。
- DOM 描画には必ず `textContent`（`el()` ヘルパー）を使用し、`innerHTML` / `outerHTML` / `insertAdjacentHTML` および動的 HTML 文字列結合を禁止する。

### 6.2 1200×1200px 仮想キャンバスの保護
- **1200×1200px 仮想キャンバスの座標系・スケーリング・描画ロジックを変更しない。**
  - 外側正方形ラッパー幅に応じた `transform: scale(wrapperWidth / 1200)` による PC / スマホ 100% 完全一致描画を厳守する。
  - 通常閲覧時のみズーム（100%〜300%）・パンを許可し、仮配置開始時は自動で 100% 固定へリセット＆ロックする仕様を維持する。
  - 仮配置ドラッグ移動量の基準 `scale` 除算（仮想座標 `0〜1200` 変換）を変更しない。
  - 確定済み投稿の削除・移動機能を追加しない（重ね貼り永続仕様）。
  - `.board-canvas` の固定フォントメトリクス（`Noto Sans JP Variable`, `font-kerning: none`, `width: max-content`）および `shared/game-config.json` のサイズ・座標仕様を変更しない。

### 6.3 バックエンド・外部連携・CI/CD の保護
- **Supabase の認証・データ読み書き、Discord 連携、GitHub Actions 関連の処理を変更しない。**
  - 保護対象: `src/api/*`, `supabase/functions/*`, `supabase/migrations/*`, `bot/*`, `.github/workflows/*`, `scripts/*`。
  - Fail-Closed 原則（未ログイン・未所属時はデータ取得・描画を一切行わない、RLS・Private Storage・短寿命署名URL・EXIF削除・マジックバイト検証・連投クールタイム行ロック）を一切弱めない。
  - Public リポジトリ前提のため、実在メンバー名・ダミー投稿・お題本文・機密値（`DISCORD_GUILD_ID` / Webhook URL / `service_role` キー等）をコードやドキュメントに一切含めない。

### 6.4 ビジュアル面の禁止事項（Aesthetic Anti-Patterns）
- **過度なネオンカラー**を梨LogBoard 本体・梨Portal・梨Live に使用しない（ネオン演出は既存隔離領域 `.arcade-*` 内のみ）。
- **派手な多色グラデーション**（虹色背景・強い紫/シアン系グラデーション等）を UI クロームへ適用しない。グラデーションはプライマリ CTA や進捗バーの同系深緑（`nashi-700` → `nashi-500` / `nashi-400`）に限定する。
- **汎用ダークモード**（無彩色黒・テック系スレート暗色テーマ）へ勝手に全面移行しない。ライトのナチュラルベージュ × セージグリーン × 深緑を標準とし、既存 `html.dark` 切替トグルのみ互換維持する。
- **過剰なグラスモーフィズムの全面適用**を行わない。`backdrop-blur` はヘッダー・フッター・モーダル背景等の限定箇所に留め、カード・入力欄・テキストは不透明な紙面サーフェスで高い可読性を確保する。
- **装飾的ノイズの乱用禁止**: 非インタラクティブな飾りバッジや不要なカード内カードの多重ネスト、意味のない番号見出し・フェイクステータス演出を追加しない。

### 6.5 バージョン・ロゴ運用ルール
- バージョン番号（`vMAJOR.MINOR.PATCH`）および `changelogs` の更新は、ユーザーから明示的な指示があるまで実施しない。
- 公式ロゴ `public/assets/Gemini_Generated_Image.jpeg` は無加工・1:1・`object-fit: contain` を厳守する。

---

## 7. UI Polish Guidelines（今後の UI 改修チェックリスト）

本 `DESIGN.md` を基準として `feat/ui-polish` ブランチで UI 改修を進める際は、以下を確認基準とする。

1. **余白と情報階層の整理**: カード内の過度な枠線ネストを減らし、オフホワイト（`#FBF7EE`）・クリーム（`#F6EFE2`）・ベージュ（`#F4EAD8`）の面差と余白で自然にグルーピングする。
2. **セージグリーンと深緑の役割分担**: 主操作（投稿・決定・アクティブ状態）は深緑（`#1B4D2E` / `#2E723C`）、状態補助・選択面・回遊導線はセージ系（`#F2FAEE` / `#E2F3DA` / `#C4E6B4`）に統一し、視線誘導を明快にする。
3. **操作性とレスポンシブ検証**: PC デスクトップ表示とモバイル（`390×844`）表示の双方で、ヘッダーの1行収まり、ボード正方形比率、仮配置操作性、横スクロール漏れゼロを確認する。
4. **コントラストとアクセシビリティ**: 本文・ラベルは WCAG AA（4.5:1 以上）を満たし、`prefers-reduced-motion: reduce` とキーボードフォーカス可視性を確保する。
