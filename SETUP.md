# 梨LogBoard v1.0 初期構築＆公開前セキュリティテスト手順書（SETUP.md）

本ドキュメントは、**梨LogBoard v1.0** を Discord / Supabase / GitHub Pages & Actions 上で本番稼働させるための手順と、公開前に必ず実施すべきセキュリティテスト手順をまとめたものです。

---

## 1. Discord Developer Portal 設定
1. [Discord Developer Portal](https://discord.com/developers/applications) で新規 Application を作成。
2. **OAuth2 → General** で `Client ID` と `Client Secret` を控える。
3. **Redirects** に Supabase のコールバックURLを追加：
   `https://<YOUR_PROJECT_REF>.supabase.co/auth/v1/callback`
4. 対象 Discord サーバーの **サーバーID（Guild ID）** を控える（開発者モードON → サーバーアイコン右クリック → サーバーIDをコピー）。
5. 定期投稿先チャンネルの **Webhook URL** を作成して控える（チャンネル設定 → 連携サービス → ウェブフック）。

---

## 2. Supabase プロジェクト構築
1. [Supabase](https://supabase.com/) で新規プロジェクトを作成し、`Project URL`・`anon public key`・`service_role secret key` を控える。
2. **Authentication → Providers → Discord** を有効化し、手順1の `Client ID` と `Client Secret` を設定。
3. **Authentication → URL Configuration**：
   - **Site URL**: `https://<YOUR_GITHUB_USER>.github.io/<REPO_NAME>/`
   - **Redirect URLs**: 上記URLおよびローカル開発用 `http://localhost:5173/**` を追加。
4. **DBマイグレーション適用**（Supabase CLI または SQL Editor で順番に実行）：
   - `supabase/migrations/0001_init_schema.sql`
   - `supabase/migrations/0002_rls_and_security.sql`
   - `supabase/migrations/0003_rpc_functions.sql`
   - `supabase/migrations/0004_seed_v1_0_0.sql`
   ```bash
   supabase link --project-ref <YOUR_PROJECT_REF>
   supabase db push
   ```
5. **Edge Functions Secrets 設定**：
   ```bash
   supabase secrets set DISCORD_GUILD_ID="<対象サーバーID>"
   supabase secrets set ALLOWED_ORIGINS="https://<YOUR_GITHUB_USER>.github.io,http://localhost:5173"
   ```
   ※本番運用のみにする場合は `http://localhost:5173` を外してください。
6. **Edge Functions デプロイ**：
   ```bash
   supabase functions deploy verify-membership --no-verify-jwt
   supabase functions deploy get-board-data --no-verify-jwt
   supabase functions deploy create-post --no-verify-jwt
   supabase functions deploy refresh-media-urls --no-verify-jwt
   supabase functions deploy get-archives --no-verify-jwt
   supabase functions deploy get-changelogs --no-verify-jwt
   ```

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
   - `DISCORD_WEBHOOK_URL`: `<Discord Webhook URL>`
   - `PUBLIC_SITE_URL`: `https://<YOUR_GITHUB_USER>.github.io/<REPO_NAME>`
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
