-- +goose Up
ALTER TABLE activity ADD COLUMN queue_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE activity ADD COLUMN cold_load INTEGER NOT NULL DEFAULT 0;

-- +goose Down
ALTER TABLE activity DROP COLUMN cold_load;
ALTER TABLE activity DROP COLUMN queue_ms;
