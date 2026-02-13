-- Add Gitea/Forgejo support columns to projects table
ALTER TABLE `projects` ADD COLUMN `forge_type` text;
ALTER TABLE `projects` ADD COLUMN `gitea_repository` text;
ALTER TABLE `projects` ADD COLUMN `gitea_connected` integer DEFAULT 0 NOT NULL;
ALTER TABLE `projects` ADD COLUMN `tea_login` text;
