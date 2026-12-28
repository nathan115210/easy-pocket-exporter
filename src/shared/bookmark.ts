export type Platform = "rednote" | "wechat" | "x" | "youtube" | "unknown";

export type BookmarkStatus = "unread" | "picked" | "done" | "archived";

export interface ExportedBookmarkItem {
  readonly id?: string;
  readonly note_id?: string;
  readonly platform?: Platform;
  readonly title?: string;
  readonly url?: string;
  readonly xsec_token?: string;
}

export interface ExportedBookmarksPayload {
  readonly platform: Platform;
  readonly exported_at: string;
  readonly page_url?: string;
  readonly total_items: number;
  readonly items: readonly ExportedBookmarkItem[];
}
