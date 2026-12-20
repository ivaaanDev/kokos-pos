ALTER TABLE `order_prints` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `order_prints` ADD `is_change` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `kitchen_revision` integer DEFAULT 0 NOT NULL;