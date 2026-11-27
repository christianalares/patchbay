ALTER TABLE `workspace` ADD `shortcut_prefix` text;
--> statement-breakpoint
-- Existing Shared Workspaces had no published prefix. Give each a distinct one.
UPDATE `workspace`
SET shortcut_prefix = 'workspace-' || printf('%x', rowid)
WHERE organization_id IS NOT NULL;
--> statement-breakpoint
-- Previously generated names can temporarily overlap the new names.
DROP INDEX `workspace_connection_shortcut_name_unique`;
--> statement-breakpoint
-- Keep complete names that fit. Overflow names get a distinct row-derived
-- suffix. Skip any candidate already used by a complete name in that Workspace.
WITH RECURSIVE
names AS MATERIALIZED (
  SELECT connection.rowid AS row_id, connection.workspace_id,
    'pbc-' || coalesce(workspace.shortcut_prefix, 'personal') || '-' AS stem,
    substr(connection.shortcut_name, 5) AS label
  FROM connection JOIN workspace ON workspace.id = connection.workspace_id
),
portable AS MATERIALIZED (
  SELECT row_id, workspace_id, stem || label AS name
  FROM names WHERE length(stem || label) <= 64
),
fallback(row_id, workspace_id, stem, attempt, name) AS (
  SELECT row_id, workspace_id, stem, 0, stem || printf('r%016x%x', row_id, 0)
  FROM names WHERE length(stem || label) > 64
  UNION ALL
  SELECT f.row_id, f.workspace_id, f.stem, f.attempt + 1,
    f.stem || printf('r%016x%x', f.row_id, f.attempt + 1)
  FROM fallback AS f
  WHERE EXISTS (SELECT 1 FROM portable AS p WHERE p.workspace_id = f.workspace_id AND p.name = f.name)
),
chosen AS (
  SELECT row_id, name FROM portable
  UNION ALL
  SELECT f.row_id, f.name FROM fallback AS f
  WHERE NOT EXISTS (SELECT 1 FROM portable AS p WHERE p.workspace_id = f.workspace_id AND p.name = f.name)
)
UPDATE connection SET shortcut_name = chosen.name
FROM chosen WHERE connection.rowid = chosen.row_id;
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_connection_shortcut_name_unique` ON `connection` (`workspace_id`,`shortcut_name`) WHERE "connection"."workspace_id" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `shared_connection_shortcut_name_unique` ON `connection` (`shortcut_name`) WHERE "connection"."workspace_id" is not null and "connection"."shortcut_name" not glob 'pbc-personal-*';
