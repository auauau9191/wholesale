alter table lab_handoff.publishers enable row level security;
alter table lab_handoff.proposals enable row level security;
alter table lab_handoff.events enable row level security;
create policy reviewer on lab_handoff.proposals to lotwise_lab_handoff_review using (true) with check(true);
create policy reviewer on lab_handoff.events to lotwise_lab_handoff_review using (true) with check(true);
-- Exclude other personas of the same tester when considering prior contributions.
create or replace view lab_handoff.contributors as
 select e.visit,coalesce(reviewer.actor,e.actor) as actor,coalesce(r.code,e.snapshot->>'partner') as partner_code
 from lab_field.events e
 left join lab.seats writer on writer.actor=e.actor
 left join lab.seats reviewer on reviewer.person=writer.person and reviewer.mode='review'
 left join lab_field.staff p on p.code=e.snapshot->>'partner'
 left join lab.seats other on other.actor=p.id
 left join lab.seats peer on peer.person=other.person and peer.mode='review'
 left join lab_field.staff r on r.id=peer.actor
 where e.action in ('save','submit');
