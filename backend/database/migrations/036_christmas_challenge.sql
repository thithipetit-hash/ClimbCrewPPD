alter table challenge_results add column if not exists objective_progress jsonb not null default '{}'::jsonb;
insert into challenges (name, description, starts_on, ends_on, criteria, target_mode)
select 'Le sapin des grimpeurs', 'Dix objectifs, 200 points. Les voies réussies en tête ou en moulinette comptent, sans obligation de grimper à vue. Une décoration par objectif validé.', date '2026-12-01', date '2026-12-31', '{"kind":"christmas-2026"}'::jsonb, 'dynamic'
where not exists (select 1 from challenges where criteria->>'kind' = 'christmas-2026');
