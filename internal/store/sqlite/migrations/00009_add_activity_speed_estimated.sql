-- +goose Up
ALTER TABLE activity ADD COLUMN speed_estimated INTEGER NOT NULL DEFAULT 0;

-- +goose Down
ALTER TABLE activity DROP COLUMN speed_estimated;
