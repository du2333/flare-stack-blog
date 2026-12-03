-- A Moment's images and videos are one ordered list (ADR 0040). Videos get a
-- table of their own beside `moment_images`; `position` is an attachment's
-- place in the whole list, so the two tables share one sequence of positions.
-- Each Moment's video moves to the place after its images (a released
-- database never has both on one Moment). `moments.video` stays: nothing
-- reads it any more, but every write still sets it to the list's first video
-- so the previous version shows that video after a rollback. The next major
-- drops it.
CREATE TABLE `moment_videos` (
	`moment_id` integer NOT NULL,
	`position` integer NOT NULL,
	`video` text NOT NULL,
	PRIMARY KEY(`moment_id`, `position`),
	FOREIGN KEY (`moment_id`) REFERENCES `moments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `moment_videos` (`moment_id`, `position`, `video`)
SELECT
	`moments`.`id`,
	(SELECT coalesce(max(`moment_images`.`position`) + 1, 0) FROM `moment_images` WHERE `moment_images`.`moment_id` = `moments`.`id`),
	`moments`.`video`
FROM `moments`
WHERE `moments`.`video` IS NOT NULL;
