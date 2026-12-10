# 梨LogBoard v1.0 初期構築＆公開前セキュリティテスト手順書（SETUP.md）

本ドキュメントは、**梨LogBoard v1.0** を Discord / Supabase / GitHub Pages & Actions 上で本番稼働させるための手順と、公開前に必ず実施すべきセキュリティテスト手順をまとめたものです。

---

## 1. Discord Developer Portal 設定
1. [Discord Developer Portal](https://discord.com/developers/applications) で新規 Application を作成。
2. **OAuth2** 画面で **`Client ID`** と **`Client Secret`**（「Reset Secret」で発行し、画面下の Save Changes を押す）を控える。
3. **Redirects** に Supabase のコールバックURLを追加：
   `https://<YOUR_PROJECT_REF>.supabase.co/auth/v1/callback`
4. 対象 Discord サーバーの **サーバーID（Guild ID）** を控える（開発者モードON → サーバーアイコン右クリック → サーバーIDをコピー）。
5. **Bot アカウント設定（定期投稿リンクボタン＆梨Live配信連動用・最小権限の原則）**：
   - Discord Developer Portal の **Bot** 画面で Bot Token を発行して控える。
   - **Privileged Gateway Intents** は `MESSAGE CONTENT INTENT` のみ ON にする（`PRESENCE` や管理者権限は不要）。
   - Bot を対象サーバーへ招待する際は必要最小限の権限（`View Channels`, `Send Messages`, `Attach Files`, `Read Message History`）のみを付与する。

---

## 2. Supabase プロジェクト構築
1. [Supabase](https://supabase.com/) で新規プロジェクトを作成し、`Project URL`・`anon public key`・`service_role secret key` を控える。
2. **Authentication → Providers → Discord** を有効化し、手順1の `Client ID` と `Client Secret` を設定。
3. **Authentication → URL Configuration**：
   - **Site URL**: `https://<YOUR_GITHUB_USER>.github.io/<REPO_NAME>/`
   - **Redirect URLs**:
     - `https://<YOUR_GITHUB_USER>.github.io/<REPO_NAME>/`
     - `https://<YOUR_GITHUB_USER>.github.io/<REPO_NAME>/**`
4. **DBマイグレーション適用**（Supabase の **SQL Editor** に貼って Run する、または CLI で適用）：
   - `supabase/migrations/0001_init_schema.sql`
   - `supabase/migrations/0002_rls_and_security.sql`
   - `supabase/migrations/0003_rpc_functions.sql`
   - `supabase/migrations/0004_seed_v1_0_0.sql`
   - `supabase/migrations/0005_service_role_access.sql`

   *PowerShell から5ファイル一括でクリップボードにコピーする場合：*
   ```powershell
   Get-Content supabase\migrations\0001_init_schema.sql, supabase\migrations\0002_rls_and_security.sql, supabase\migrations\0003_rpc_functions.sql, supabase\migrations\0004_seed_v1_0_0.sql, supabase\migrations\0005_service_role_access.sql -Encoding UTF8 | Set-Clipboard
   ```
   - `supabase/migrations/0017_logboard_modes.sql`（セットログ・Twitterモード拡張）
   - `supabase/migrations/0018_nashi_live.sql`（梨Live・OBS閲覧専用トークン管理）
   - `supabase/migrations/0019_arcade_spectate.sql`（梨Arcade リアルタイム観戦）

5. **Edge Functions Secrets 設定**（Windows PowerShell では `npx.cmd` を使用）：
   ```powershell
   npx.cmd supabase login
   npx.cmd supabase secrets set DISCORD_GUILD_ID="<対象サーバーID>" --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase secrets set DISCORD_BOT_TOKEN="<Discord Bot Token>" --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase secrets set ALLOWED_ORIGINS="https://<YOUR_GITHUB_USER>.github.io" --project-ref <YOUR_PROJECT_REF>
   ```
   ※ `ALLOWED_ORIGINS` にはリポジトリ名や末尾の `/` を含めないこと。
6. **Edge Functions デプロイ**：
   ```powershell
   npx.cmd supabase functions deploy verify-membership --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy get-board-data --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy create-post --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy refresh-media-urls --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy get-archives --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy get-changelogs --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy get-portal-summary --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy update-cosmetics --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy arcade-play --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy arcade-icchi --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy logboard-setlog --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy nashi-live --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   npx.cmd supabase functions deploy arcade-spectate --no-verify-jwt --project-ref <YOUR_PROJECT_REF>
   ```
7. **梨Live Discord Gateway 常駐Botの起動**（Go Live / ステージ自動検知＆リアルタイムコメント受信用）：
   - サーバー側環境変数（`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`）を設定のうえ、`npm run bot:live` を常駐プロセス（PM2 / systemd / コンテナ等）で起動します。

---

## 3. GitHub リポジトリ設定（Pages & Actions）
1. リポジトリの **Settings → Pages → Source** を **GitHub Actions** に設定。
2. **Settings → Secrets and variables → Actions → Variables（公開可）** に以下を登録：
   - `VITE_SUPABASE_URL`: `https://<YOUR_PROJECT_REF>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY`: `<Supabase anon key>`
   - `VITE_BASE_PATH`: `/<REPO_NAME>/`（カスタムドメイン直下なら `/`）
3. **Settings → Secrets and variables → Actions → Secrets（厳重秘匿）** に以下を登録：
   - `SUPABASE_URL`: `https://<YOUR_PROJECT_REF>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY`: `<Supabase service_role key>`
   - `DISCORD_BOT_TOKEN`: `<Discord Bot Token>`
   - `DISCORD_CHANNEL_ID`: `<定期投稿先テキストチャンネルID>`
   - `PUBLIC_SITE_URL`: `https://<YOUR_GITHUB_USER>.github.io/<REPO_NAME>`（末尾の `/` なし）
4. `main` ブランチへ push すると `.github/workflows/deploy-pages.yml` が自動実行され、シークレット検査を通過後に GitHub Pages へ公開されます。

---

## 4. 公開前セキュリティテスト手順（必須チェックリスト）

本番URLをメンバーへ共有する前に、以下すべてを確認してください。

- [ ] **未認証アクセス遮断（anon）**：ブラウザのシークレットウィンドウでサイトを開き、ログイン画面のみが表示され、DevTools Network にボードデータ・画像・お題・更新履歴の取得が一切走らないこと。
- [ ] **Supabase REST 直接クエリ拒否**：`curl` 等で `apikey: <anon_key>` のみを使い `/rest/v1/posts`, `/rest/v1/daily_topics`, `/rest/v1/changelogs`, `/rest/v1/archives`, `/rest/v1/access_overrides` へアクセスし、すべて拒否（401/403 または空配列）されること。
- [ ] **未参加アカウント 403 拒否**：対象サーバーに未参加の Discord アカウントでログインし、「403 アクセスできません」画面が表示され、ボード中身が一切見えないこと。
- [ ] **Storage 完全 Private 確認**：署名なしの `/storage/v1/object/public/post-media/...` や `/board-archives/...` にアクセスして 400/404 になること。
- [ ] **ファイル偽装アップロード拒否**：`.svg` や `.html` を `.png` にリネームして投稿を試み、サーバー側マジックバイト検証（`INVALID_IMAGE_MAGIC_BYTES`）で拒否されること。
- [ ] **連投・競合制限確認**：連続投稿時に1分クールタイム（429 `COOLDOWN_ACTIVE`）が働き、1日10回以降の投稿でXPが付与されないこと。
- [ ] **PC / スマホ 100%見た目一致確認**：PC幅（1280px）とスマホ幅（390px）でボード内部の文字改行・マステ太さ・重なり位置が完全一致し、ピンチズームが無効であること。
- [ ] **週2回定期投稿テスト**：GitHub Actions の `Periodic Board Archive & Discord Post` を `workflow_dispatch` で手動実行し、Private Storage への保存と Discord チャンネルへの直接画像添付＋サイトURL投稿が成功すること。
