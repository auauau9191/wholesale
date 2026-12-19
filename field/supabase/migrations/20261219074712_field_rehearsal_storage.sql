-- Reserve the complete file once. The shared row serialises concurrent reservations.
create table field.media_budget (
  singleton boolean primary key default true check (singleton),
  reserved bigint not null default 0 check (reserved between 0 and 67108864)
);
insert into field.media_budget(singleton,reserved) select true,coalesce(sum(bytes),0) from field.files;
create table field.parts (
  file uuid not null references field.files,
  part integer not null check (part >= 0),
  content bytea not null check (octet_length(content) between 1 and 4194304),
  primary key(file,part)
);
alter table field.media_budget enable row level security;
alter table field.parts enable row level security;
revoke all on field.parts,field.media_budget from public;
grant select,insert on field.parts to lotwise_field_access;
grant select on field.media_budget to lotwise_field_access;
create policy budget_lookup on field.media_budget for select to lotwise_field_access using (true);
create policy part_service on field.parts to lotwise_field_access using (true) with check (true);

create function field.reserve_file_bytes() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  update field.media_budget set reserved=reserved+new.bytes where singleton and reserved+new.bytes<=67108864;
  if not found then raise exception 'Rehearsal storage full' using errcode='LW064'; end if;
  return new;
end;
$$;
revoke all on function field.reserve_file_bytes() from public;
create trigger reserve_media after insert on field.files for each row execute function field.reserve_file_bytes();

-- One immutable part per position, bounded by the file's reserved size.
create function field.check_part_bytes() returns trigger language plpgsql set search_path = '' as $$
declare expected bigint;
begin
  select least(bytes - new.part::bigint * 4194304,4194304) into expected from field.files where id=new.file;
  if expected is distinct from octet_length(new.content)::bigint then
    raise exception 'Unexpected file part size' using errcode='LW400';
  end if;
  return new;
end;
$$;
revoke all on function field.check_part_bytes() from public;
create trigger check_media before insert on field.parts for each row execute function field.check_part_bytes();
revoke update on field.files from lotwise_field_access;
grant update(visit,hashes) on field.files to lotwise_field_access;
