-- Money: exact decimal instead of DOUBLE PRECISION.
-- Every seeded amount has at most two decimals, so the cast is lossless.
ALTER TABLE "transactions" ALTER COLUMN "amount" TYPE NUMERIC(18, 2) USING round("amount"::numeric, 2);
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_has_side" CHECK ("account_from" IS NOT NULL OR "account_to" IS NOT NULL);
ALTER TABLE "transactions" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;

-- The seed inserted explicit ids, so the SERIAL sequences still start at 1
-- and the first INSERT without an id would fail with a duplicate key.
SELECT setval(pg_get_serial_sequence('"users"', 'id'), COALESCE((SELECT MAX("id") FROM "users"), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('"accounts"', 'id'), COALESCE((SELECT MAX("id") FROM "accounts"), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('"transactions"', 'id'), COALESCE((SELECT MAX("id") FROM "transactions"), 0) + 1, false);

-- Indexes for lookups by name, by owner and by account / parent.
CREATE INDEX "users_name_idx" ON "users"("name");
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");
CREATE INDEX "transactions_account_from_idx" ON "transactions"("account_from");
CREATE INDEX "transactions_account_to_idx" ON "transactions"("account_to");
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");
