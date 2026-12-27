CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` integer,
	`before_json` text,
	`after_json` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `audit_log_date` ON `audit_log` (`created_at`);--> statement-breakpoint
CREATE TABLE `batches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`medicine_id` integer NOT NULL,
	`supplier_id` integer,
	`purchase_item_id` integer,
	`batch_no` text NOT NULL,
	`expiry_date` text NOT NULL,
	`units_per_pack` integer NOT NULL,
	`mrp_pack_paisa` integer NOT NULL,
	`sell_pack_paisa` integer NOT NULL,
	`units_received` integer NOT NULL,
	`cost_total_paisa` integer NOT NULL,
	`qty_on_hand` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`medicine_id`) REFERENCES `medicines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_item_id`) REFERENCES `purchase_items`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "batches_never_negative" CHECK("batches"."qty_on_hand" >= 0),
	CONSTRAINT "batches_below_mrp" CHECK("batches"."sell_pack_paisa" <= "batches"."mrp_pack_paisa"),
	CONSTRAINT "batches_pack" CHECK("batches"."units_per_pack" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `batches_purchaseItemId_unique` ON `batches` (`purchase_item_id`);--> statement-breakpoint
CREATE INDEX `batches_medicine_expiry` ON `batches` (`medicine_id`,`expiry_date`);--> statement-breakpoint
CREATE INDEX `batches_expiry` ON `batches` (`expiry_date`);--> statement-breakpoint
CREATE TABLE `cash_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`closing_id` integer,
	`method` text NOT NULL,
	`type` text NOT NULL,
	`amount_paisa` integer NOT NULL,
	`ref_id` integer,
	`reason` text,
	`idempotency_key` text,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`closing_id`) REFERENCES `daily_closings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cash_movements_idempotencyKey_unique` ON `cash_movements` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `cash_movements_closing` ON `cash_movements` (`closing_id`);--> statement-breakpoint
CREATE TABLE `customer_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`customer_id` integer NOT NULL,
	`method` text NOT NULL,
	`amount_paisa` integer NOT NULL,
	`note` text NOT NULL,
	`business_date` text NOT NULL,
	`voided_at` text,
	`voided_by` integer,
	`void_reason` text,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_payments_idempotencyKey_unique` ON `customer_payments` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `customer_payments_customer` ON `customer_payments` (`customer_id`);--> statement-breakpoint
CREATE TABLE `customers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`address` text NOT NULL,
	`opening_balance_paisa` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `customers_name` ON `customers` (`name`);--> statement-breakpoint
CREATE TABLE `daily_closings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_date` text NOT NULL,
	`opening_cash_paisa` integer NOT NULL,
	`expected_cash_paisa` integer NOT NULL,
	`counted_cash_paisa` integer NOT NULL,
	`esewa_paisa` integer NOT NULL,
	`khalti_paisa` integer NOT NULL,
	`note` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `medicines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`brand_name` text NOT NULL,
	`generic_name` text NOT NULL,
	`strength` text NOT NULL,
	`form` text NOT NULL,
	`manufacturer` text NOT NULL,
	`category` text NOT NULL,
	`shelf_location` text NOT NULL,
	`barcode` text,
	`units_per_pack` integer NOT NULL,
	`reorder_level_units` integer NOT NULL,
	`prescription_required` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`search_text` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "medicines_pack" CHECK("medicines"."units_per_pack" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `medicines_barcode_unique` ON `medicines` (`barcode`);--> statement-breakpoint
CREATE UNIQUE INDEX `medicines_identity` ON `medicines` (lower(brand_name),lower(strength),lower(form),lower(manufacturer));--> statement-breakpoint
CREATE INDEX `medicines_generic` ON `medicines` (`generic_name`);--> statement-breakpoint
CREATE TABLE `purchase_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`purchase_id` integer NOT NULL,
	`medicine_id` integer NOT NULL,
	`paid_units` integer NOT NULL,
	`free_units` integer NOT NULL,
	`rate_pack_paisa` integer NOT NULL,
	`line_total_paisa` integer NOT NULL,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`medicine_id`) REFERENCES `medicines`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `purchase_items_purchase` ON `purchase_items` (`purchase_id`);--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`supplier_id` integer NOT NULL,
	`supplier_bill_no` text NOT NULL,
	`bill_date` text NOT NULL,
	`discount_paisa` integer NOT NULL,
	`other_charges_paisa` integer NOT NULL,
	`total_paisa` integer NOT NULL,
	`voided_at` text,
	`voided_by` integer,
	`void_reason` text,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchases_idempotencyKey_unique` ON `purchases` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `purchases_supplier` ON `purchases` (`supplier_id`,`supplier_bill_no`);--> statement-breakpoint
CREATE INDEX `purchases_date` ON `purchases` (`bill_date`);--> statement-breakpoint
CREATE TABLE `return_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`return_id` integer NOT NULL,
	`sale_item_id` integer NOT NULL,
	`qty_units` integer NOT NULL,
	`refund_paisa` integer NOT NULL,
	`cost_paisa` integer NOT NULL,
	`condition` text NOT NULL,
	FOREIGN KEY (`return_id`) REFERENCES `returns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_item_id`) REFERENCES `sale_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `return_items_return` ON `return_items` (`return_id`);--> statement-breakpoint
CREATE INDEX `return_items_sale_item` ON `return_items` (`sale_item_id`);--> statement-breakpoint
CREATE TABLE `returns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sale_id` integer NOT NULL,
	`reason` text NOT NULL,
	`total_paisa` integer NOT NULL,
	`refund_udharo_paisa` integer NOT NULL,
	`refund_paid_paisa` integer NOT NULL,
	`refund_method` text NOT NULL,
	`business_date` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `returns_idempotencyKey_unique` ON `returns` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `returns_sale` ON `returns` (`sale_id`);--> statement-breakpoint
CREATE INDEX `returns_date` ON `returns` (`business_date`);--> statement-breakpoint
CREATE TABLE `sale_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sale_id` integer NOT NULL,
	`medicine_id` integer NOT NULL,
	`batch_id` integer NOT NULL,
	`medicine_name` text NOT NULL,
	`qty_units` integer NOT NULL,
	`units_per_pack` integer NOT NULL,
	`mrp_pack_paisa` integer NOT NULL,
	`price_pack_paisa` integer NOT NULL,
	`gross_paisa` integer NOT NULL,
	`net_paisa` integer NOT NULL,
	`cost_paisa` integer NOT NULL,
	`prescriber` text,
	`prescription_date` text,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`medicine_id`) REFERENCES `medicines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sale_items_sale` ON `sale_items` (`sale_id`);--> statement-breakpoint
CREATE INDEX `sale_items_batch` ON `sale_items` (`batch_id`);--> statement-breakpoint
CREATE TABLE `sale_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sale_id` integer NOT NULL,
	`method` text NOT NULL,
	`amount_paisa` integer NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sale_payments_sale` ON `sale_payments` (`sale_id`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`fiscal_year` text NOT NULL,
	`bill_seq` integer NOT NULL,
	`business_date` text NOT NULL,
	`customer_id` integer,
	`gross_paisa` integer NOT NULL,
	`discount_paisa` integer NOT NULL,
	`rounding_paisa` integer NOT NULL,
	`total_paisa` integer NOT NULL,
	`credit_paisa` integer NOT NULL,
	`voided_at` text,
	`voided_by` integer,
	`void_reason` text,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sales_credit_customer" CHECK("sales"."credit_paisa" = 0 or "sales"."customer_id" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_idempotencyKey_unique` ON `sales` (`idempotency_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_bill_no` ON `sales` (`fiscal_year`,`bill_seq`);--> statement-breakpoint
CREATE INDEX `sales_date` ON `sales` (`business_date`);--> statement-breakpoint
CREATE INDEX `sales_customer` ON `sales` (`customer_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`csrf_token` text NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` integer NOT NULL,
	`locked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`batch_id` integer NOT NULL,
	`qty_units` integer NOT NULL,
	`type` text NOT NULL,
	`ref_type` text NOT NULL,
	`ref_id` integer,
	`reason` text,
	`created_at` text NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stock_movements_not_zero" CHECK("stock_movements"."qty_units" <> 0)
);
--> statement-breakpoint
CREATE INDEX `stock_movements_batch` ON `stock_movements` (`batch_id`);--> statement-breakpoint
CREATE TABLE `supplier_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`supplier_id` integer NOT NULL,
	`purchase_id` integer,
	`method` text NOT NULL,
	`from_drawer` integer DEFAULT false NOT NULL,
	`amount_paisa` integer NOT NULL,
	`note` text NOT NULL,
	`voided_at` text,
	`voided_by` integer,
	`void_reason` text,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `supplier_payments_idempotencyKey_unique` ON `supplier_payments` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `supplier_payments_supplier` ON `supplier_payments` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `supplier_return_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`supplier_return_id` integer NOT NULL,
	`batch_id` integer NOT NULL,
	`qty_units` integer NOT NULL,
	`credit_paisa` integer NOT NULL,
	FOREIGN KEY (`supplier_return_id`) REFERENCES `supplier_returns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `supplier_return_items_return` ON `supplier_return_items` (`supplier_return_id`);--> statement-breakpoint
CREATE TABLE `supplier_returns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`supplier_id` integer NOT NULL,
	`credit_paisa` integer NOT NULL,
	`reason` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` integer NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `supplier_returns_idempotencyKey_unique` ON `supplier_returns` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `supplier_returns_supplier` ON `supplier_returns` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `suppliers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`address` text NOT NULL,
	`pan` text NOT NULL,
	`opening_due_paisa` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `suppliers_name_unique` ON `suppliers` (`name`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`username` text NOT NULL,
	`role` text NOT NULL,
	`password_hash` text NOT NULL,
	`recovery_code_hash` text,
	`lang` text DEFAULT 'en' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "users_role" CHECK("users"."role" in ('owner','staff'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);