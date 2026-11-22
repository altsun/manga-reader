CREATE TABLE IF NOT EXISTS reading_progress (
  account_sub text NOT NULL,
  manga_slug text NOT NULL,
  language text NOT NULL,
  chapter text NOT NULL,
  number double precision NOT NULL,
  read_at_ms bigint NOT NULL,
  revision text NOT NULL,
  PRIMARY KEY (account_sub, manga_slug, language)
);
