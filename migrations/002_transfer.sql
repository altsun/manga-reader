-- Quyền chuyển một lần từ manga-reader sang manga-translator.
-- Chỉ lưu hash của mã/phiên; mã gốc chỉ xuất hiện ở phản hồi tạo hoặc đổi mã.
CREATE TABLE IF NOT EXISTS transfer_tickets (
  code_hash text PRIMARY KEY,
  manga_slug text NOT NULL,
  language text NOT NULL,
  chapter_slug text,
  created_at_ms bigint NOT NULL,
  expires_at_ms bigint NOT NULL,
  redeemed_at_ms bigint
);

CREATE INDEX IF NOT EXISTS transfer_tickets_created_idx
  ON transfer_tickets (created_at_ms);

CREATE TABLE IF NOT EXISTS transfer_sessions (
  token_hash text PRIMARY KEY,
  manga_slug text NOT NULL,
  language text NOT NULL,
  chapter_slug text,
  created_at_ms bigint NOT NULL,
  last_used_ms bigint NOT NULL,
  idle_expires_at_ms bigint NOT NULL,
  hard_expires_at_ms bigint NOT NULL,
  revoked_at_ms bigint,
  manifest_requests integer NOT NULL DEFAULT 0,
  image_requests integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS transfer_sessions_expiry_idx
  ON transfer_sessions (hard_expires_at_ms);
