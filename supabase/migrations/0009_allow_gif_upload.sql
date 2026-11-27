-- 0009_allow_gif_upload.sql
-- 1. post-media バケットに image/gif を追加（GIF 3MB上限は Edge Function で強制）
-- 2. board-archives バケットに image/webp を追加（毎日のアーカイブ容量を約1/4に軽量化）

UPDATE storage.buckets
SET
  public = FALSE,
  allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
WHERE id = 'post-media';

UPDATE storage.buckets
SET
  public = FALSE,
  allowed_mime_types = ARRAY['image/png', 'image/webp']
WHERE id = 'board-archives';
