CREATE TABLE `order_prints` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`paper` text NOT NULL,
	`is_reprint` integer NOT NULL,
	`sent_at` text NOT NULL,
	`result` text,
	`resolved_at` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_prints_paper_ck" CHECK(paper IN ('ticket', 'kitchen')),
	CONSTRAINT "order_prints_result_ck" CHECK(result IS NULL OR result IN ('printed', 'unknown', 'failed', 'cancelled')),
	CONSTRAINT "order_prints_resolved_ck" CHECK((result IS NULL) = (resolved_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX `order_prints_order_idx` ON `order_prints` (`order_id`);--> statement-breakpoint
CREATE INDEX `order_prints_pending_idx` ON `order_prints` (`sent_at`) WHERE result IS NULL;