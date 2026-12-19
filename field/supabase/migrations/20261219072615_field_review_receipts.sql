create index tags_unit_product_visit_idx on field.tags(unit,product,visit);
alter table field.events add column rejected_digest text;
-- A disabled, passwordless account until a project owner provisions it securely.
create role lotwise_field_worker nologin inherit;
grant lotwise_field_access to lotwise_field_worker;
