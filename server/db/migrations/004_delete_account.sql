-- Deleting an account (Dec 2026): the person's finds stay on the map with no
-- name on them, so submitted_by may be empty. Nothing existing changes: every
-- find keeps the name it has, and the code from before this works as it did.
alter table pins alter column submitted_by drop not null;
