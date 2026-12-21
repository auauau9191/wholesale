-- Disposable QA database only. Apply after the field, warehouse and expansion
-- fixtures. No grant to an existing login and no edits to the source tables.
create schema handoff;
revoke all on schema handoff from public;
create role lotwise_handoff_reader nologin;
create role lotwise_handoff_review nologin;
grant usage on schema handoff to lotwise_handoff_reader, lotwise_handoff_review;

create table handoff.publishers (
  staff uuid primary key references field.staff
);
create view handoff.reviewers as
  select s.id, s.code, p.staff is not null as publisher
  from field.staff s join expansion.access a on a.staff=s.id
  left join handoff.publishers p on p.staff=s.id
  where s.active and s.role='reviewer' and a.role='review';

-- Previous operators may have changed roles. Check every saved version
-- without granting the review service access to the visit history.
create view handoff.contributors as
  select e.visit, e.actor, e.snapshot->>'partner' as partner_code
  from field.events e where e.action in ('save','submit');

-- A replacement refers to the previous approval or withdrawal, even if the
-- shelf is now empty. No update or delete is needed to change the active set.
create table handoff.proposals (
  id uuid primary key,
  author uuid not null references field.staff,
  base integer not null check (base>=0),
  items jsonb not null check (jsonb_typeof(items)='array' and jsonb_array_length(items)>0),
  created_at timestamptz not null default clock_timestamp(),
  unique(id,author)
);
create table handoff.events (
  seq integer generated always as identity primary key,
  request_id uuid unique not null,
  proposal uuid not null,
  author uuid not null,
  actor uuid not null references field.staff,
  action text not null check (action in ('approve','return','withdraw')),
  reason text not null check (length(btrim(reason)) between 2 and 240),
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key(proposal,author) references handoff.proposals(id,author),
  check(actor<>author or action='withdraw')
);
create unique index one_decision on handoff.events(proposal) where action<>'withdraw';
create unique index one_withdrawal on handoff.events(proposal) where action='withdraw';
create view handoff.head as
  select seq, proposal, action, actor from handoff.events
  where action<>'return' order by seq desc limit 1;

-- Bind the exact reviewed fields and their provenance. The evidence stamp
-- changes even when only the private reference or accepted visit changes.
-- Restrict evidence to simple HTTPS file references for this rehearsal.
-- Mirror the selection predicates in expansion.catalogue on base tables.
-- Its security_invoker joins would require private data grants to the reader.
create view handoff.candidates as
with selected as (
  select l.spec, 'P-'||u.product_number as product_code, l.supplier,
    entries.product->>'name' as name, btrim(entries.product->>'category') as category,
    s.variant, s.revision, entries.product->>'model' as model,
    s.signed_on, s.document_ref, v.id as visit, v.version, v.owner, v.partner,
    e.actor, e.snapshot->>'date' as visited, l.approved_at, entries.product,
    count(*) over (partition by u.product_number) as matches
  from expansion.listings l
  join expansion.partners b on b.supplier=l.supplier and b.active
  join warehouse.specs s on s.ref=l.spec and s.status='signed'
  join field.units u on u.product=s.product
  join field.visits v on v.id=u.visit
  join field.supplier_visits sv on sv.visit=v.id and sv.supplier_number=l.supplier
  join field.events e on e.visit=v.id and e.version=sv.accepted_version
  join field.staff reviewer on reviewer.id=e.actor
  cross join lateral jsonb_array_elements(e.snapshot->'products') as entries(product)
  where entries.product->>'id'=u.product::text
    and l.retired_at is null and l.approved_at<=statement_timestamp()
    and upper(btrim(normalize(entries.product->>'model',NFKC)))=l.model_key
    and length(btrim(entries.product->>'name')) between 1 and 240
    and length(btrim(entries.product->>'category')) between 1 and 240
    and length(btrim(s.revision)) between 1 and 240
    and v.status='accepted' and v.version=sv.accepted_version and e.action='accept'
    and e.actor<>v.owner and e.actor is distinct from v.partner and reviewer.role='reviewer'
    and e.recorded_at<=statement_timestamp()
)
select spec, visit, actor, owner, partner,
  jsonb_build_object(
    'spec',spec, 'id',product_code, 'supplier','S-'||supplier,
    'name',btrim(name), 'category',category, 'colour',btrim(variant),
    'revision',btrim(revision), 'signed',to_char(signed_on,'YYYY-MM-DD'), 'visit',visited,
    'moq',case when product->>'moq' ~ '^[1-9][0-9]{0,8}$' then (product->>'moq')::integer end,
    'days',case when product->>'lead' ~ '^[1-9][0-9]{0,5}$' then (product->>'lead')::integer end,
    'proof',encode(sha256(convert_to(jsonb_build_array(
      visit,version,actor,model,extract(epoch from approved_at),document_ref
    )::text,'UTF8')),'hex')
  ) as item
from selected
where matches=1
  and document_ref ~ '^https://[a-zA-Z0-9][a-zA-Z0-9.-]*/[a-zA-Z0-9._/-]*[a-zA-Z0-9_-]$'
  and document_ref !~ '/[.]{1,2}/'
  and visited ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  and case when pg_input_is_valid(visited,'date')
           then visited::date <= (statement_timestamp() at time zone 'UTC')::date else false end
  and signed_on <= (statement_timestamp() at time zone 'UTC')::date;

-- The only relation visible to the member reader. Never expose JSON rows,
-- document references, fingerprints, evidence, staff or physical unit IDs.
-- Re-check approval and eligibility on every read. Sample counts stay live.
create view handoff.member_catalogue with (security_barrier=true) as
with approved as (
  select i.item
  from handoff.head h
  join handoff.proposals p on p.id=h.proposal
  join handoff.reviewers r on r.id=h.actor and r.publisher
  cross join lateral jsonb_array_elements(p.items) i(item)
  where h.action='approve'
), stock as (
  select u.spec, count(*) filter(where b.hub='BNE')::int as brisbane,
         count(*) filter(where b.hub='SYD')::int as sydney
  from warehouse.units u join warehouse.batches b on b.code=u.batch and b.spec=u.spec
  where u.kind='sample' and u.right_ref is null and u.dispatched_at is null
    and b.stage='passed' and b.arrived_at<=statement_timestamp()
  group by u.spec
)
select a.item->>'id' as id, a.item->>'supplier' as supplier, a.item->>'name' as name,
       a.item->>'category' as category, a.item->>'revision' as revision,
       a.item->>'colour' as colour, a.item->>'signed' as signed, a.item->>'visit' as visit,
       (a.item->>'moq')::int as moq, (a.item->>'days')::int as days,
       coalesce(s.brisbane,0) as brisbane, coalesce(s.sydney,0) as sydney
from approved a
join handoff.candidates c on c.spec=a.item->>'spec' and c.item=a.item
left join stock s on s.spec=c.spec;

revoke all on all tables in schema handoff from public;
grant select on handoff.member_catalogue to lotwise_handoff_reader;
grant select on handoff.reviewers, handoff.candidates, handoff.contributors,
  handoff.proposals, handoff.events, handoff.head, handoff.member_catalogue to lotwise_handoff_review;
grant insert(id,author,base,items) on handoff.proposals to lotwise_handoff_review;
grant insert(request_id,proposal,author,actor,action,reason) on handoff.events to lotwise_handoff_review;
