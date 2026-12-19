-- Enrol existing active accounts without changing established teams.
create function backfill_team_challenge_2027_members() returns void
language plpgsql as $$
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

select backfill_team_challenge_2027_members();
