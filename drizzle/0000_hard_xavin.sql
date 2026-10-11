CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"icon" text DEFAULT 'Wallet' NOT NULL,
	"seed_key" text,
	"initial_balance_cents" bigint DEFAULT 0 NOT NULL,
	"include_in_net_worth" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_name_not_blank" CHECK (btrim("accounts"."name") <> ''),
	CONSTRAINT "accounts_kind_valid" CHECK ("accounts"."kind" in ('cash', 'debit', 'credit', 'ewallet', 'investment', 'other'))
);
--> statement-breakpoint
CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_month" date NOT NULL,
	"category_id" uuid,
	"amount_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_amount_positive" CHECK ("budgets"."amount_cents" > 0),
	CONSTRAINT "budgets_period_is_first_day" CHECK (extract(day from "budgets"."period_month") = 1)
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_id" uuid,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"seed_key" text,
	"icon" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_id_kind_unique" UNIQUE("id","kind"),
	CONSTRAINT "categories_name_not_blank" CHECK (btrim("categories"."name") <> ''),
	CONSTRAINT "categories_kind_valid" CHECK ("categories"."kind" in ('expense', 'income')),
	CONSTRAINT "categories_not_own_parent" CHECK ("categories"."parent_id" is null or "categories"."id" <> "categories"."parent_id")
);
--> statement-breakpoint
CREATE TABLE "recurring_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"category_id" uuid,
	"account_id" uuid,
	"to_account_id" uuid,
	"note" text DEFAULT '' NOT NULL,
	"frequency" text NOT NULL,
	"interval_count" integer DEFAULT 1 NOT NULL,
	"day_of_month" smallint,
	"day_of_week" smallint,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"last_generated_on" date,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_amount_positive" CHECK ("recurring_rules"."amount_cents" > 0),
	CONSTRAINT "recurring_kind_valid" CHECK ("recurring_rules"."kind" in ('expense', 'income', 'transfer')),
	CONSTRAINT "recurring_frequency_valid" CHECK ("recurring_rules"."frequency" in ('daily', 'weekly', 'monthly', 'yearly')),
	CONSTRAINT "recurring_interval_positive" CHECK ("recurring_rules"."interval_count" >= 1),
	CONSTRAINT "recurring_ends_after_starts" CHECK ("recurring_rules"."ends_on" is null or "recurring_rules"."ends_on" >= "recurring_rules"."starts_on"),
	CONSTRAINT "recurring_day_of_month_range" CHECK ("recurring_rules"."day_of_month" is null or "recurring_rules"."day_of_month" between 1 and 31),
	CONSTRAINT "recurring_day_of_week_range" CHECK ("recurring_rules"."day_of_week" is null or "recurring_rules"."day_of_week" between 0 and 6),
	CONSTRAINT "recurring_transfer_shape" CHECK (("recurring_rules"."kind" <> 'transfer') or ("recurring_rules"."category_id" is null and "recurring_rules"."to_account_id" is not null)),
	CONSTRAINT "recurring_transfer_needs_two_accounts" CHECK (("recurring_rules"."kind" <> 'transfer') or ("recurring_rules"."account_id" is not null and "recurring_rules"."account_id" <> "recurring_rules"."to_account_id"))
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"occurred_on" date NOT NULL,
	"category_id" uuid,
	"account_id" uuid,
	"to_account_id" uuid,
	"recurring_rule_id" uuid,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "txn_amount_positive" CHECK ("transactions"."amount_cents" > 0),
	CONSTRAINT "txn_kind_valid" CHECK ("transactions"."kind" in ('expense', 'income', 'transfer')),
	CONSTRAINT "txn_transfer_shape" CHECK (("transactions"."kind" <> 'transfer') or ("transactions"."category_id" is null and "transactions"."to_account_id" is not null)),
	CONSTRAINT "txn_nontransfer_shape" CHECK (("transactions"."kind" = 'transfer') or ("transactions"."to_account_id" is null)),
	CONSTRAINT "txn_transfer_needs_two_accounts" CHECK (("transactions"."kind" <> 'transfer') or ("transactions"."account_id" is not null and "transactions"."account_id" <> "transactions"."to_account_id"))
);
--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_kind_fk" FOREIGN KEY ("parent_id","kind") REFERENCES "public"."categories"("id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_to_account_id_accounts_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_category_kind_fk" FOREIGN KEY ("category_id","kind") REFERENCES "public"."categories"("id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_to_account_id_accounts_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_rule_id_recurring_rules_id_fk" FOREIGN KEY ("recurring_rule_id") REFERENCES "public"."recurring_rules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "txn_category_kind_fk" FOREIGN KEY ("category_id","kind") REFERENCES "public"."categories"("id","kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_active_idx" ON "accounts" USING btree ("archived_at","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_seed_key_unique" ON "accounts" USING btree ("seed_key") WHERE "accounts"."seed_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "budgets_overall_unique" ON "budgets" USING btree ("period_month") WHERE "budgets"."category_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "budgets_category_unique" ON "budgets" USING btree ("period_month","category_id") WHERE "budgets"."category_id" is not null;--> statement-breakpoint
CREATE INDEX "categories_parent_idx" ON "categories" USING btree ("parent_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "categories_root_unique" ON "categories" USING btree ("kind","name") WHERE "categories"."parent_id" is null and "categories"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_child_unique" ON "categories" USING btree ("parent_id","name") WHERE "categories"."parent_id" is not null and "categories"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_seed_key_unique" ON "categories" USING btree ("seed_key") WHERE "categories"."seed_key" is not null;--> statement-breakpoint
CREATE INDEX "recurring_pending_idx" ON "recurring_rules" USING btree ("is_active","starts_on");--> statement-breakpoint
CREATE INDEX "txn_occurred_idx" ON "transactions" USING btree ("occurred_on" DESC NULLS LAST,"created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "txn_category_idx" ON "transactions" USING btree ("category_id","occurred_on");--> statement-breakpoint
CREATE INDEX "txn_account_idx" ON "transactions" USING btree ("account_id","occurred_on");--> statement-breakpoint
CREATE INDEX "txn_to_account_idx" ON "transactions" USING btree ("to_account_id","occurred_on");--> statement-breakpoint
CREATE UNIQUE INDEX "txn_recurring_unique" ON "transactions" USING btree ("recurring_rule_id","occurred_on") WHERE "transactions"."recurring_rule_id" is not null;