CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`emoji` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_key_uq` ON `categories` (`name_key`);--> statement-breakpoint
CREATE TABLE `delivery_zones` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`cost_cents` integer NOT NULL,
	`charge_mode` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "delivery_zones_cost_ck" CHECK(typeof(cost_cents) = 'integer' AND cost_cents >= 0),
	CONSTRAINT "delivery_zones_charge_mode_ck" CHECK(charge_mode IN ('per_trip', 'per_item'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_zones_branch_name_key_uq` ON `delivery_zones` (`branch_id`,`name_key`);--> statement-breakpoint
CREATE TABLE `modifier_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`is_specialty` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `modifier_groups_category_name_key_uq` ON `modifier_groups` (`category_id`,`name_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `modifier_groups_one_specialty_uq` ON `modifier_groups` (`category_id`) WHERE is_specialty = 1;--> statement-breakpoint
CREATE TABLE `modifiers` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`price_cents` integer NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `modifier_groups`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "modifiers_price_ck" CHECK(typeof(price_cents) = 'integer' AND price_cents >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `modifiers_group_name_key_uq` ON `modifiers` (`group_id`,`name_key`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`price_cents` integer NOT NULL,
	`charges_delivery` integer DEFAULT false NOT NULL,
	`free_specialties` integer DEFAULT 0 NOT NULL,
	`extra_specialty_price_cents` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "products_price_ck" CHECK(typeof(price_cents) = 'integer' AND price_cents >= 0),
	CONSTRAINT "products_extra_specialty_price_ck" CHECK(typeof(extra_specialty_price_cents) = 'integer' AND extra_specialty_price_cents >= 0),
	CONSTRAINT "products_free_specialties_ck" CHECK(typeof(free_specialties) = 'integer' AND free_specialties >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_category_name_key_uq` ON `products` (`category_id`,`name_key`);