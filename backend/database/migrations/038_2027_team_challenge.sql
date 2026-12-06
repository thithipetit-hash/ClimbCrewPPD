create table team_challenge_2027_members (
  participant_id bigint primary key references participants(id) on delete cascade,
  team text not null check (team in ('monte-tes-pieds', 'pousse-sur-tes-jambes'))
);

-- Affectations établies à partir de l'historique du club au 4 décembre 2026.
insert into team_challenge_2027_members (participant_id, team)
select p.id, case
  when p.id in (277, 302, 309, 320, 325, 348, 361, 364, 389, 419, 421, 423, 424)
    then 'monte-tes-pieds'
  else 'pousse-sur-tes-jambes'
end
from participants p
where p.id in (
  277, 302, 309, 320, 325, 348, 361, 364, 389, 419, 421, 423, 424,
  271, 281, 282, 314, 319, 324, 326, 342, 344, 347, 422, 427, 437, 446
)
and exists (select 1 from realisations r where r.participant_id::text = p.id::text);

create function assign_team_challenge_2027_member(member_id bigint) returns void
language plpgsql as $$
begin
  -- Sérialise le choix d'équipe lors d'activations de comptes simultanées.
  perform pg_advisory_xact_lock(947220831);
  insert into team_challenge_2027_members (participant_id, team)
  select member_id, team.key
  from (values ('monte-tes-pieds'), ('pousse-sur-tes-jambes')) as team(key)
  left join team_challenge_2027_members membership on membership.team = team.key
  group by team.key
  order by count(membership.participant_id), random()
  limit 1
  on conflict (participant_id) do nothing;
end;
$$;

do $$
declare member_id bigint;
begin
  for member_id in
    select active_accounts.participant_id
    from (
      select distinct u.participant_id
      from users u
      where u.status = 'active' and u.participant_id is not null
      and not exists (
        select 1 from team_challenge_2027_members membership
        where membership.participant_id = u.participant_id
      )
    ) active_accounts
    order by random()
  loop
    perform assign_team_challenge_2027_member(member_id);
  end loop;
end;
$$;

create function enroll_team_challenge_2027_account() returns trigger
language plpgsql as $$
begin
  perform assign_team_challenge_2027_member(new.participant_id);
  return new;
end;
$$;

create trigger enroll_team_challenge_2027_account
after insert or update of status, participant_id on users
for each row
when (new.status = 'active' and new.participant_id is not null)
execute function enroll_team_challenge_2027_account();
