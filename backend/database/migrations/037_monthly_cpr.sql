-- Une clôture par mois, y compris les mois sans grimpeur admissible.
create table if not exists monthly_cpr_periods (
  month_start date primary key check (extract(day from month_start) = 1),
  finalized_at timestamptz not null default now()
);

create table if not exists monthly_cpr_results (
  month_start date not null references monthly_cpr_periods(month_start) on delete cascade,
  participant_id bigint not null references participants(id) on delete cascade,
  start_cpr double precision not null,
  end_cpr double precision not null,
  delta numeric(8,2) not null,
  rank integer not null check (rank > 0),
  primary key (month_start, participant_id)
);
