# 梨システム（梨Portal / 梨LogBoard / 梨Arcade）アップデート・保守ガイド（UPDATE_GUIDE.md）

本ドキュメントは、**梨LogBoard・梨Portal・梨Arcade** を安全かつ効率的に改修・アップデートするための実務レシピ集です。作業前に必ず [AGENTS.md](./AGENTS.md) の絶対ルールを確認してください。

---

## レシピ 1：レベル解放デコ（付箋色・写真枠・ペン色）を追加・変更する

デコ定義は `shared/game-config.json`（フロント）と `supabase/functions/_shared/gameConfig.ts`（バックエンド）で宣言的に管理しています。

1. `shared/game-config.json` の `decorations.sticky` / `frame` / `pen` 配列に要素を追加します。
   ```json
   {
     "id": "matcha",
     "label": "抹茶",
     "requiredLevel": 4,
     "bg": "#E4F0DC",
     "border": "#8EB878",
     "text": "#1B4D2E",
     "styleClass": "sticky-matcha"
   }
   ```
2. `supabase/functions/_shared/gameConfig.ts` に同じ要素を追加します。
3. 付箋・写真枠の場合は `src/styles/main.css` に `.sticky-matcha` 等のCSSクラスを追加します。
4. 整合性チェック＆Edge Function 再デプロイを実行します：
   ```bash
   npm.cmd run check:config
   npx.cmd supabase functions deploy create-post --no-verify-jwt
   ```

---

## レシピ 2：経験値バランス・クールタイム・サイズ制限を調整する

1. `shared/game-config.json` と `supabase/functions/_shared/gameConfig.ts` の該当値（`cooldownSeconds`, `dailyXpPostLimit`, `xpRewards`, `levelThresholds`, `sizeSpecs` 等）を更新します。
2. クールタイム・1日XP上限・XP付与量・レベル計算式を変更した場合は、**DB側RPCとも同期する**ため、新しい連番マイグレーションを作成し、`calculate_level` や `commit_post_atomic` を `CREATE OR REPLACE FUNCTION` で更新します。
3. 適用＆検証：
   ```bash
   npm.cmd run check:all
   ```

---

## レシピ 3：今日のお題を追加・入れ替える

お題データは **フロントコードに直書き禁止**（必ず Supabase の `daily_topics` テーブルで管理）です。

- **新しいお題を追加する（Supabase SQL Editor またはマイグレーション）**：
  ```sql
  INSERT INTO public.daily_topics (topic_text, is_active, sort_order)
  VALUES
    ('最近買ってよかったもの', TRUE, 10),
    ('今週末やりたいこと', TRUE, 11);
  ```
- **不要なお題を非表示にする（削除せず `is_active = FALSE` 推奨）**：
  ```sql
  UPDATE public.daily_topics
  SET is_active = FALSE
  WHERE id = 1;
  ```

---

## レシピ 4：新機能を開発するときの通常フロー（都度バージョンは上げない）

複数の機能改善やシステム追加を段階的に開発する場合、**毎回の修正ごとにバージョン番号や `changelogs` を更新する必要はありません**。

1. 新機能は責務ごとに `src/features/<機能名>/` へモジュール分割して実装します（`innerHTML` 禁止・`textContent` 徹底）。
2. 新システムのスタイルは `.portal-*` / `.arcade-*` のように専用プレフィックス配下へ隔離し、梨LogBoard の 1200×1200 仮想キャンバスへ干渉させません。
3. DB変更がある場合は `supabase/migrations/00XX_<内容>.sql` を追加し、既存データを破壊しないようにします。
4. `npm.cmd run check:all` が通ることを確認します。
5. リリースの区切りでバージョンを引き上げる際は、後述の **「レシピ 9：まとめてバージョンアップ・リリースする手順」** を実施します。

---

## レシピ 5：更新履歴（`changelogs`）の対象システムラベル仕様

`public.changelogs.items`（`JSONB` 配列）の各要素には、従来の `category`・`text` に加えて、任意で **`system`（対象システムラベル）** を指定できます。

- 対応ラベル例：`"梨Portal"` / `"梨LogBoard"` / `"梨Arcade"` / `"共通"`
- `category` 対応値：`"新機能"` / `"改善"` / `"修正"` / `"セキュリティ"`
- **後方互換性**：既存の `v1.0.0`〜`v1.3.0` のように `system` が省略されているレコードもエラーにならず従来どおり表示されます。

---

## レシピ 6：アップデート時に絶対にやってはいけないこと

- **ロゴ画像（`public/assets/Gemini_Generated_Image.jpeg`）の加工・リサイズ・SVG化・再圧縮**。
- **既存投稿データの破壊**（`posts` テーブルの削除・移動機能の追加、既存カラムの破壊的削除）。
- **RLS の無効化、または `anon` ロールへの権限付与**。
- **Storage バケット（`post-media`, `board-archives`）の Public 化**。
- **Public リポジトリへの秘密情報・内部情報のコミット**（`.env`、`service_role` キー、`DISCORD_GUILD_ID`、Webhook URL、実在メンバー名、身内向けお題・更新履歴）。
- **フロントコードでの `innerHTML` / 動的HTML文字列組み立ての使用**（XSS防止のため `textContent` のみ使用）。
- **1200×1200px 仮想キャンバス方式の廃止や投稿中ズームの有効化**（PC/スマホ100%見た目一致が崩れます）。

---

## レシピ 7：梨Portalへ新しい「梨システム」を追加する手順

将来、第3・第4のシステム（例：`梨Gallery` 等）を追加する場合は、以下の手順で Portal のカード・レベルサマリー・初期表示ページ設定に自動連動できます。

1. **`src/config/apps.ts` の更新**：
   - `NashiAppId` ユニオン型に新ID（例：`| 'gallery'`）を追加します。
   - `APPS_REGISTRY` 配列にシステム定義オブジェクトを追加します（`showInPortalCards: true`, `selectableAsDefault: true`、専用レベルがある場合は `supportsLevel: true` と `getLevelProgress` を設定）。
2. **画面モジュールの実装と `src/main.ts` ルーティング接続**：
   - `src/features/<新システム>/` に `mount...Screen(container, callbacks): { unmount: () => void }` を実装し、`src/main.ts` の `navigateToApp` に動的 `import()` 分岐を1つ追加します。
3. **（レベル制度がある場合）`get_portal_summary` RPC の拡張**：
   - 新しい連番マイグレーション SQL で `public.get_portal_summary` の返却 JSON 内の `'systems'` に新システム用の `{ level, total_xp, sub_metric_label, sub_metric_value }` を追加します。

---

## レシピ 8：梨Arcadeへ新しいミニゲーム＆筐体デモを追加する手順

梨Arcade は複数ゲーム拡張前提のレジストリ設計になっており、既存ゲームやランキング・Arcade総合レベルを壊さずに新筐体を増設できます。

1. **軽量2Dデモ映像の作成（Three.js 不使用）**：
   - `src/features/arcade/previews/<GameName>Preview.ts` を作成し、`CabinetPreviewController`（`setPaused`, `setStaticOnly`, `unmount`）を実装します（24fps以下・2D Canvas推奨）。
2. **ゲーム本体の作成（遅延読み込みモジュール）**：
   - `src/features/arcade/games/<game_name>/` 配下に `mountGame(ctx): ArcadeGameInstance` をエクスポートするモジュールを作成します。
   - `unmount()` 内で `requestAnimationFrame`・全イベントリスナー・`AudioContext`・Canvas/WebGL リソースを確実に解放してください。
3. **フロントエンドのゲームレジストリ登録（`src/features/arcade/games.ts`）**：
   - `ARCADE_GAMES` 配列に新しい `gameId`（英小文字・数字・アンダースコア `^[a-z0-9_]{2,40}$`）、タイトル、`scoreOrder`（高得点順 `'desc'` または 短タイム順 `'asc'`）、`mountPreview`、`loadModule: () => import(...)` を追記します。
   - 空き筐体プレースホルダーを減らす／消す場合は `ARCADE_LOBBY_CONFIG` を調整します。
4. **ゲーム設定＆サーバー側スコア妥当性検証の追加**：
   - `shared/arcade-config.json` と `supabase/functions/_shared/arcadeConfig.ts` の `games` に新 `gameId` の上限値・XP換算係数を追加します。
   - `supabase/functions/_shared/arcadeValidators.ts` の `GAME_VALIDATORS` に新 `gameId` 専用の検証関数を追加します（DBスキーマはすでに `(user_id, game_id)` 分離済みのためテーブル変更不要です）。
5. **検証＆デプロイ**：
   ```bash
   npm.cmd run check:all
   npx.cmd supabase functions deploy arcade-play --project-ref nxcgtyuzcblcbfmqhfcx --no-verify-jwt
   ```

---

## レシピ 9：バージョン番号の付け方ルール ＆ 複数機能をまとめてバージョンアップ・リリースする手順

梨システムでは、梨LogBoard・梨Portal・梨Arcade ごとに別々の番号を持たせず、**「梨システム全体で1つのセマンティックバージョン（`vMAJOR.MINOR.PATCH`）」** として統一管理します。

### 9-1. バージョン番号の付け方ルール
- **`MAJOR`（例：`1.3.0` → `2.0.0`）**：梨Portalによるハブ化＋梨Arcade新設など、システム全体構成の大きな節目・大規模刷新。
- **`MINOR`（例：`2.0.0` → `2.1.0`）**：梨Arcadeへの新ミニゲーム追加、梨LogBoardへのまとまった新機能追加など。
- **`PATCH`（例：`2.0.0` → `2.0.1`）**：バグ修正、UI・文言の微調整、ゲームバランスやセキュリティ設定の細かな改善。

### 9-2. まとめリリース実行チェックリスト

- [ ] **1. バージョン設定ファイル（1か所のみ）の書き換えと一括同期**
  1. `src/config/version.ts` の **`SYSTEM_VERSION`** を新しいバージョン文字列（例：`'2.0.0'`、先頭の `v` なし）に書き換えます。
  2. 以下のコマンドを実行すると、`package.json`・`shared/game-config.json`・`supabase/functions/_shared/gameConfig.ts` へ新バージョンが自動同期され、整合性・型・ビルド・秘密情報チェックまで一括検証されます：
     ```bash
     npm.cmd run check:all
     ```

- [ ] **2. 対象システムラベル付き更新履歴（`changelogs`）の追加**
  Supabase SQL Editor（または新しい連番マイグレーション `supabase/migrations/00XX_changelog_vX_Y_Z.sql`）で以下のテンプレートを実行します：
  ```sql
  INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
  VALUES (
    'v2.0.0',
    (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
    '梨Portal ＆ 梨Arcade（Slope:梨 Edition）公開アップデート',
    '[
      {"system": "梨Portal", "category": "新機能", "text": "各システムへの切り替え・レベルまとめ確認・初期表示ページ設定ができる中継ハブ「梨Portal」を追加しました。"},
      {"system": "梨Arcade", "category": "新機能", "text": "ゲームセンター風ロビーとオリジナル3Dランナー「Slope:梨 Edition」を公開しました。"},
      {"system": "梨LogBoard", "category": "改善", "text": "ヘッダーおよびスマホメニューから梨Portalへいつでも移動できるようになりました。"},
      {"system": "共通", "category": "改善", "text": "梨システム全体のバージョン管理と更新履歴ラベル表示を統合しました。"}
    ]'::jsonb,
    TRUE
  )
  ON CONFLICT (version) DO UPDATE
  SET
    release_date_jst = EXCLUDED.release_date_jst,
    title = EXCLUDED.title,
    items = EXCLUDED.items,
    is_published = EXCLUDED.is_published;
  ```

- [ ] **3. バックエンド＆フロントエンドのデプロイ**
  1. 未適用のDBマイグレーションがある場合は Supabase SQL Editor で実行します。
  2. 新規・更新した Edge Functions をデプロイします（例：`get-portal-summary`, `arcade-play`, バージョン定数を参照する `get-board-data`）：
     ```bash
     npx.cmd supabase functions deploy get-portal-summary --project-ref nxcgtyuzcblcbfmqhfcx --no-verify-jwt
     npx.cmd supabase functions deploy arcade-play --project-ref nxcgtyuzcblcbfmqhfcx --no-verify-jwt
     npx.cmd supabase functions deploy get-board-data --project-ref nxcgtyuzcblcbfmqhfcx --no-verify-jwt
     ```
  3. Git でコミット＆ `main` ブランチへ push します（GitHub Actions がビルド＆秘密情報検査後に GitHub Pages へ自動反映します）。

- [ ] **4. リリース後の動作確認**
  - 梨Portal・梨LogBoard・梨Arcade の全ヘッダーで同じ新バージョン（例：`v2.0.0`）が表示されていること。
  - 未読状態で「更新履歴」ボタンに `NEW` バッジが付き、開くと対象システムラベル（`梨Portal` / `梨Arcade` / `梨LogBoard` / `共通`）が表示され、閉じたあと `NEW` が消えること。
  - 既存の `v1.0.0`〜`v1.3.0` の履歴も崩れず表示されていること。
