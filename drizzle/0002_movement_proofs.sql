ALTER TABLE "stock_movements" ADD COLUMN "client_id" text;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;