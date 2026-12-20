-- Keep each file's original backend when switching the default for new files.
-- The existing budget trigger applies to both backends in staging.
alter table field.files add column storage text not null default 'capped-postgres'
  check (storage in ('capped-postgres','private-r2'));
