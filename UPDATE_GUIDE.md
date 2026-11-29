# 梨システム（梨Portal / 梨LogBoard / 梨Arcade）アップデート・保守ガイド（UPDATE_GUIDE.md）

本ドキュメントは、**梨LogBoard・梨Portal・梨Arcade** を安全かつ効率的に改修・アップデートするための実務レシピ集です。作業前に必ず [AGENTS.md](./AGENTS.md) の絶対ルールを確認してください。

---

## レシピ 1：レベル解放デコ（付箋色・写真枠・ペン色）を追加・変更する

デコ定義は `shared/game-config.json`（SSOT）で管理しており、`npm.cmd run check:config` を実行すると `supabase/functions/_shared/gameConfig.ts` へ自動同期されます。

1. `shared/game-config.json` の `decorations.sticky` / `frame` / `pen` 配列に要素を追加します。
2. 整合性同期＆Edge Function 再デプロイを実行します：
   ```powershell
   npm.cmd run check:config
   npx.cmd supabase functions deploy create-post --project-ref nxcgtyuzcblcbfmqhfcx --no-verify-jwt
   ```

---

## レシピ 2：経験値バランス・クールタイム・サイズ制限を調整する

1. `shared/game-config.json` または `shared/arcade-config.json` の該当値を編集し、`npm.cmd run check:config` でバックエンド側へ同期します。
2. クールタイム・1日XP上限・レベル閾値配列を変更した場合は、**DB側RPC（`calculate_level` / `calculate_arcade_level` 等）とも同期する**ため、新しい連番マイグレーションを作成して `CREATE OR REPLACE FUNCTION` で更新します。

---

## レシピ 3：梨LogBoard の「今日のお題」を追加・入れ替える

お題データは **フロントコードに直書き禁止**（必ず Supabase の `daily_topics` テーブルで管理）です。

```sql
INSERT INTO public.daily_topics (topic_text, is_active, sort_order)
VALUES
  ('最近買ってよかったもの', TRUE, 10),
  ('今週末やりたいこと', TRUE, 11);
```

---

## レシピ 4：新機能を開発するときの通常フロー（都度バージョンは上げない）

1. 新機能は責務ごとに `src/features/<機能名>/` へモジュール分割して実装します（`innerHTML` 禁止・`textContent` 徹底）。
2. 新システムのスタイルは `.portal-*` / `.arcade-*` のように専用プレフィックス配下へ隔離し、梨LogBoard の 1200×1200 仮想キャンバスへ干渉させません。
3. DB変更がある場合は `supabase/migrations/00XX_<内容>.sql` を追加し、既存データを破壊しないようにします。
4. リリースの区切りでバージョンを引き上げる際は、**「レシピ 9：まとめてバージョンアップ・リリースする手順」** を実施します。

---

## レシピ 5：更新履歴（`changelogs`）の対象システムラベル仕様

`public.changelogs.items`（`JSONB` 配列）の各要素には、従来の `category`・`text` に加えて、任意で **`system`（対象システムラベル）** を指定できます。

- 対応ラベル例：`"梨Portal"` / `"梨LogBoard"` / `"梨Arcade"` / `"共通"`
- `category` 対応値：`"新機能"` / `"改善"` / `"修正"` / `"セキュリティ"`
- **後方互換性**：既存の `v1.0.0`〜`v1.3.0` のように `system` が省略されているレコードも従来どおり安全に表示されます。

---

## レシピ 6：アップデート時に絶対にやってはいけないこと

- **ロゴ画像（`public/assets/Gemini_Generated_Image.jpeg`）の加工・リサイズ・SVG化・再圧縮**。
- **既存投稿・ハイスコアデータの破壊**（`posts` の削除・移動機能追加や、稼働中の `game_id` の無断変更。例：『タマコロ』は既存スコア保護のため内部 `game_id: 'slope_nashi'` を維持）。
- **RLS の無効化、または `anon` ロールへの権限付与**（特に `arcade_icchi_answers` はカンニング防止のためクライアント直接 `SELECT` も厳禁）。
- **Storage バケット（`post-media`, `board-archives`, `icchi-drawings`）の Public 化**。
- **Public リポジトリへの秘密情報・内部情報のコミット**（`.env`、`service_role` キー、`DISCORD_GUILD_ID`、Webhook URL、実在メンバー名）。
- **フロントコードでの `innerHTML` / 動的HTML文字列組み立ての使用**（`textContent` のみ使用）。

---

## レシピ 7：梨Portalへ新しい「梨システム」を追加する手順

1. `src/config/apps.ts` の `NashiAppId` と `APPS_REGISTRY` に新システムを追加します。
2. `src/features/<新システム>/` に `mount...Screen` を作成し、`src/main.ts` の `navigateToApp` に動的 `import()` 分岐を追加します。
3. 専用レベルがある場合は `public.get_portal_summary` RPC の `'systems'` にサマリー出力を追加します。

---

## レシピ 8：梨Arcadeへ新しいミニゲーム＆筐体デモを追加する手順

1. `src/features/arcade/previews/<Name>Preview.ts` に 24fps 制限の軽量 2D Canvas デモを作成します（Three.js 不使用）。
2. `src/features/arcade/games/<name>/` に `mountGame(ctx)` を実装し、`unmount()` で `rAF`・イベントリスナー・`AudioContext`・WebGL/Realtime購読を完全解放します。
3. `src/features/arcade/games.ts` の `ARCADE_GAMES` に登録します。
4. ハイスコア型ゲームの場合は `shared/arcade-config.json` にルール値を追加して `npm.cmd run check:config` を実行し、`supabase/functions/_shared/arcadeValidators.ts` の `GAME_VALIDATORS` に検証ロジックを追加して `arcade-play` を再デプロイします。

---

## レシピ 9：バージョン番号の付け方ルール ＆ まとめリリース手順

1. `src/config/version.ts` の **`SYSTEM_VERSION`**（1か所のみ）を新しい番号（例：`'2.2.0'`）に書き換えます。
2. `npm.cmd run check:all` を実行すると、`package.json`・`shared/*.json`・`supabase/functions/_shared/*.ts` が自動同期され、型検査・本番ビルド・秘密情報＆XSS検査まで一括実行されます。
3. Supabase SQL Editor で未適用の連番マイグレーションおよび `changelogs` 追加SQL（UTF-8）を実行します：
   ```powershell
   Get-Content -Encoding UTF8 -Raw supabase\migrations\00XX_changelog_vX_Y_Z.sql | Set-Clipboard
   ```
4. 変更のあった Edge Functions を `--no-verify-jwt` 付きでデプロイし、Git で `main` ブランチへ push します。

---

## レシピ 10：『一致するまで終われまテン』のお題を追加・非表示にする手順

『一致するまで終われまテン』のお題は `public.arcade_icchi_prompts` テーブルで管理しています（フロントコードへの直書きは禁止）。

- **新しいお題を追加する（Supabase SQL Editor）**：
  ```sql
  INSERT INTO public.arcade_icchi_prompts (genre, prompt_text, is_active)
  VALUES
    ('食べ物・飲み物', '夏に食べたい冷たいデザートといえば？', TRUE),
    ('学校・日常あるある', '休日に早起きした朝にしたいことといえば？', TRUE)
  ON CONFLICT (prompt_text) DO NOTHING;
  ```
  ※ 既存ジャンル名：`食べ物・飲み物` / `生き物・自然` / `学校・日常あるある` / `エンタメ・遊び` / `色・モノ・連想` / `もしも・シチュエーション` / `季節・イベント` / `ちょっと難問・センス`
- **特定のお題を出題停止にする**：
  ```sql
  UPDATE public.arcade_icchi_prompts
  SET is_active = FALSE
  WHERE prompt_text = '対象のお題テキスト';
  ```

---

## レシピ 11：Lv.1〜100 報酬ラインナップ・必要XPを調整する手順

Lv.1〜100 の全報酬（LogBoard 100段階 ＋ Arcade 100段階 ＝ 計200種）は **`shared/rewards-config.json`** が単一の真実の源（SSOT）です。

1. `shared/rewards-config.json` の該当レベルの報酬オブジェクト（`label`, 色コード, スタイル等）を編集します。
   - **注意**：Lv.1〜Lv.100 の全レベルで空レベルが発生しないよう、必ず各トラック `1`〜`100` の全レベルに1件以上の報酬を維持してください（`check:config` が自動で欠番チェックを行います）。
   - すでにユーザーが装備中の `id` は変更せず、表示名や見た目パラメータのみ調整することを推奨します。
2. LogBoard用の付箋・写真枠・ペンを追加／変更した場合は `shared/game-config.json` の `decorations` にも対応項目を反映します。
3. 同期＆全体検証を実行し、`update-cosmetics` を再デプロイします：
   ```powershell
   npm.cmd run check:all
   npx.cmd supabase functions deploy update-cosmetics --project-ref nxcgtyuzcblcbfmqhfcx --no-verify-jwt
   ```
