ALTER TABLE `connection` ADD `shortcut_name` text;--> statement-breakpoint
-- Scan the saved UTF-8 bytes so an embedded NUL acts like any other separator.
UPDATE `connection`
SET `shortcut_name` = (
  WITH RECURSIVE normalized_label(label_bytes, byte_offset, slug) AS (
    SELECT CAST(`name` AS BLOB), 1, ''
    UNION ALL
    SELECT label_bytes, byte_offset + 1,
      slug || CASE
        WHEN substr(label_bytes, byte_offset, 1) BETWEEN x'30' AND x'39'
          OR substr(label_bytes, byte_offset, 1) BETWEEN x'41' AND x'5A'
          OR substr(label_bytes, byte_offset, 1) BETWEEN x'61' AND x'7A'
          THEN lower(CAST(substr(label_bytes, byte_offset, 1) AS TEXT))
        WHEN slug <> '' AND substr(slug, -1) <> '-' THEN '-'
        ELSE ''
      END
    FROM normalized_label
    WHERE byte_offset <= length(label_bytes) AND length(slug) < 60
  )
  SELECT 'pbc-' || coalesce(nullif(rtrim(slug, '-'), ''), 'connection')
  FROM normalized_label
  WHERE byte_offset > length(label_bytes) OR length(slug) = 60
);--> statement-breakpoint
ALTER TABLE `connection` ALTER COLUMN `shortcut_name` SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `connection_shortcut_name_unique` ON `connection` (`shortcut_name`);
