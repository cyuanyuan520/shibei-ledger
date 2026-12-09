CREATE TABLE "ai_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"protocol" text NOT NULL,
	"base_url" text NOT NULL,
	"api_key" text NOT NULL,
	"model" text NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_channels_name_not_blank" CHECK (btrim("ai_channels"."name") <> ''),
	CONSTRAINT "ai_channels_protocol_valid" CHECK ("ai_channels"."protocol" in ('openai-compatible', 'openai', 'anthropic')),
	CONSTRAINT "ai_channels_base_url_not_blank" CHECK (btrim("ai_channels"."base_url") <> ''),
	CONSTRAINT "ai_channels_api_key_not_blank" CHECK (btrim("ai_channels"."api_key") <> ''),
	CONSTRAINT "ai_channels_model_not_blank" CHECK (btrim("ai_channels"."model") <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_channels_single_active_unique" ON "ai_channels" USING btree ("is_active") WHERE "ai_channels"."is_active" = true;