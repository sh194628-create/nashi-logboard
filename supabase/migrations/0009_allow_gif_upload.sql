-- 0009_allow_gif_upload.sql
-- Private Storage バケット post-media の許可 MIME タイプに image/gif を追加（Private 設定・5MB全体上限は維持、GIFの3MB上限は Edge Function で強制）

UPDATE storage.buckets
SET
  public = FALSE,
  allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif']
WHERE id = 'post-media';
