// src/config/version.ts
// 梨システム全体のバージョン数値・単一の真実の源（SSOT）
// ※ まとめリリース時はこの SYSTEM_VERSION の1か所のみを更新し、npm run check:config を実行すると他設定へ自動同期されます。

export const SYSTEM_VERSION = '2.0.0';
export const DISPLAY_VERSION = `v${SYSTEM_VERSION}`;
