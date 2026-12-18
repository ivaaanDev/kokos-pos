CREATE TABLE `order_item_modifiers` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`position` integer NOT NULL,
	`modifier_id` text NOT NULL,
	`name` text NOT NULL,
	`is_specialty` integer NOT NULL,
	`price_cents` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `order_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_item_modifiers_price_ck" CHECK(typeof(price_cents) = 'integer' AND price_cents >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_item_modifiers_item_position_uq` ON `order_item_modifiers` (`item_id`,`position`);--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`position` integer NOT NULL,
	`kind` text NOT NULL,
	`product_id` text,
	`zone_id` text,
	`name` text NOT NULL,
	`quantity` integer NOT NULL,
	`unit_price_cents` integer NOT NULL,
	`amount_cents` integer NOT NULL,
	`charges_delivery` integer,
	`free_specialties` integer,
	`extra_specialty_price_cents` integer,
	`charge_mode` text,
	`note` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_items_quantity_ck" CHECK(typeof(quantity) = 'integer' AND quantity >= 0),
	CONSTRAINT "order_items_unit_price_ck" CHECK(typeof(unit_price_cents) = 'integer' AND unit_price_cents >= 0),
	CONSTRAINT "order_items_amount_ck" CHECK(typeof(amount_cents) = 'integer' AND amount_cents >= 0),
	CONSTRAINT "order_items_kind_ck" CHECK((
      kind = 'product' AND quantity >= 1 AND product_id IS NOT NULL AND zone_id IS NULL AND charge_mode IS NULL
      AND charges_delivery IS NOT NULL AND typeof(free_specialties) = 'integer' AND free_specialties >= 0 AND typeof(extra_specialty_price_cents) = 'integer' AND extra_specialty_price_cents >= 0
    ) OR (
      kind = 'delivery' AND zone_id IS NOT NULL AND charge_mode IS NOT NULL AND charge_mode IN ('per_trip', 'per_item') AND product_id IS NULL
      AND charges_delivery IS NULL AND free_specialties IS NULL AND extra_specialty_price_cents IS NULL AND note IS NULL
    ))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_items_order_position_uq` ON `order_items` (`order_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_items_one_delivery_uq` ON `order_items` (`order_id`) WHERE kind = 'delivery';--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`business_date` text NOT NULL,
	`folio` integer NOT NULL,
	`service_type` text NOT NULL,
	`customer_name` text NOT NULL,
	`delivery_address` text,
	`note` text,
	`scheduled_for` text,
	`delivered_at` text,
	`cancelled_at` text,
	`cancel_reason` text,
	`operator_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "orders_folio_ck" CHECK(typeof(folio) = 'integer' AND folio >= 1),
	CONSTRAINT "orders_service_type_ck" CHECK(service_type IN ('dine_in', 'pickup', 'delivery')),
	CONSTRAINT "orders_address_ck" CHECK(delivery_address IS NULL OR service_type = 'delivery'),
	CONSTRAINT "orders_delivered_ck" CHECK(delivered_at IS NULL OR scheduled_for IS NOT NULL),
	CONSTRAINT "orders_cancelled_ck" CHECK((cancelled_at IS NULL) = (cancel_reason IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `orders_device_date_folio_uq` ON `orders` (`device_id`,`business_date`,`folio`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`device_id` text NOT NULL,
	`kind` text NOT NULL,
	`method` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`received_cents` integer,
	`operator_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payments_kind_ck" CHECK(kind IN ('payment', 'refund')),
	CONSTRAINT "payments_method_ck" CHECK(method IN ('cash', 'card', 'transfer')),
	CONSTRAINT "payments_amount_ck" CHECK(typeof(amount_cents) = 'integer' AND amount_cents > 0),
	CONSTRAINT "payments_received_ck" CHECK(received_cents IS NULL OR (kind = 'payment' AND method = 'cash' AND typeof(received_cents) = 'integer' AND received_cents >= amount_cents))
);
--> statement-breakpoint
CREATE INDEX `payments_order_idx` ON `payments` (`order_id`);--> statement-breakpoint
CREATE INDEX `payments_created_at_idx` ON `payments` (`created_at`);