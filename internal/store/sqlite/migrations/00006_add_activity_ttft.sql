-- +goose Up
ALTER TABLE activity ADD COLUMN ttft_ms INTEGER NOT NULL DEFAULT -1;

-- +goose Down
ALTER TABLE activity DROP COLUMN ttft_ms;
