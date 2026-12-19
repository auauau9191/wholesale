-- Project-specific credential provisioning, no secrets included in this migration.
do $provision$
declare
  credential text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not exists (select 1 from pg_roles where rolname='lotwise_field_worker' and not rolcanlogin and not rolsuper and not rolcreaterole and not rolcreatedb and not rolbypassrls)
    or not pg_has_role('lotwise_field_worker','lotwise_field_access','member') then
    raise exception 'Expected a disabled field-only user';
  end if;
  if has_schema_privilege('lotwise_field_worker','vault','usage') or has_schema_privilege('lotwise_field_worker','auth','usage') then
    raise exception 'Unexpected permissions';
  end if;
  perform vault.create_secret(credential, 'lotwise_field_worker_staging', 'Database login for the isolated field rehearsal Worker');
  execute format('alter role lotwise_field_worker login connection limit 8 password %L', credential);
  alter role lotwise_field_worker set statement_timeout = '15s';
  alter role lotwise_field_worker set idle_in_transaction_session_timeout = '20s';
end
$provision$;
