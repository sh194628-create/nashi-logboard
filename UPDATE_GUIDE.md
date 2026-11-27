# 梨LogBoard アップデート・保守ガイド（UPDATE_GUIDE.md）

本ドキュメントは、**梨LogBoard** を `v1.0.0` 公開後に安全かつ効率的に改修・アップデート（`v1.0.1`, `v1.1.0`...）するための実務レシピ集です。作業前に必ず [AGENTS.md](./AGENTS.md) の絶対ルールを確認してください。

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
   npm run check:config
   supabase functions deploy create-post --no-verify-jwt
   ```

---

## レシピ 2：経験値バランス・クールタイム・サイズ制限を調整する

1. `shared/game-config.json` と `supabase/functions/_shared/gameConfig.ts` の該当値（`cooldownSeconds`, `dailyXpPostLimit`, `xpRewards`, `levelThresholds`, `sizeSpecs` 等）を更新します。
2. クールタイム・1日XP上限・XP付与量・レベル計算式を変更した場合は、**DB側RPCとも同期する**ため、新しい連番マイグレーション（例：`supabase/migrations/0005_adjust_balance.sql`）を作成し、`calculate_level` や `commit_post_atomic` を `CREATE OR REPLACE FUNCTION` で更新します。
3. 適用＆検証：
   ```bash
   supabase db push
   npm run check:all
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

## レシピ 4：新機能を追加して `v1.1.0` としてリリースする標準手順

1. **コード修正**：新しい機能は `src/features/<新機能名>/` にモジュール分割して実装（`innerHTML` 禁止・`textContent` 徹底）。
2. **DB変更がある場合**：`supabase/migrations/000X_<内容>.sql` を追加。既存投稿への拡張属性は `posts.meta jsonb` を利用し、既存行が壊れないようにする。
3. **バージョン更新（セマンティックバージョニング）**：
   - `package.json` の `"version"`
   - `shared/game-config.json` の `"appVersion"`
   - `supabase/functions/_shared/gameConfig.ts` の `appVersion`
   （例：バグ修正 `1.0.1` / 機能追加 `1.1.0` / 大規模刷新 `2.0.0`）
4. **更新履歴を追加**（下記レシピ5のSQLを実行）。
5. **ローカル総合検証**：
   ```bash
   npm run check:all
   ```
6. **デプロイ**：
   - DB変更があれば `supabase db push`
   - Edge Functions 変更があれば `supabase functions deploy <関数名> --no-verify-jwt`
   - `main` ブランチへ push（GitHub Actions が秘密情報チェック後に自動デプロイ）

---

## レシピ 5：更新履歴ページに新しいバージョンを追記する

新しいマイグレーション SQL（例：`supabase/migrations/0005_changelog_v1_1_0.sql`）または Supabase SQL Editor で以下を実行します。登録されると、未読ユーザーのヘッダーに自動で `NEW` バッジが表示されます。

```sql
INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v1.1.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '新デコレーション追加＆使い勝手改善',
  '[
    {"category": "新機能", "text": "Lv.4で解放される新しい付箋カラーを追加しました。"},
    {"category": "改善", "text": "スマホでの仮配置操作をよりスムーズに調整しました。"},
    {"category": "修正", "text": "一部の画像枠でキャプション余白がずれる問題を修正しました。"}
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

カテゴリバッジは `新機能` / `改善` / `修正` / `セキュリティ` に対応しています。

---

## レシピ 6：アップデート時に絶対にやってはいけないこと

- **ロゴ画像（`public/assets/Gemini_Generated_Image.jpeg`）の加工・リサイズ・SVG化・再圧縮**。
- **既存投稿データの破壊**（`posts` テーブルの削除・移動機能の追加、既存カラムの破壊的削除）。
- **RLS の無効化、または `anon` ロールへの権限付与**。
- **Storage バケット（`post-media`, `board-archives`）の Public 化**。
- **Public リポジトリへの秘密情報・内部情報のコミット**（`.env`、`service_role` キー、`DISCORD_GUILD_ID`、Webhook URL、実在メンバー名、身内向けお題・更新履歴）。
- **フロントコードでの `innerHTML` / 動的HTML文字列組み立ての使用**（XSS防止のため `textContent` のみ使用）。
- **1200×1200px 仮想キャンバス方式の廃止や自由ズームの有効化**（PC/スマホ100%見た目一致が崩れます）。
