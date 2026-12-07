-- Capy Café "Top Smoothie Shops" leaderboard.
-- Applied to the tiny-mana-jams Supabase project as migration "capycafe_shops".
-- Shops are named by three word numbers (picked from fixed kid-safe word lists in the game),
-- so no free text is ever stored. Access only through the capycafe_* functions.

create table public.capycafe_shops (
  id uuid primary key,
  secret_hash text not null,
  name_adj smallint not null check (name_adj between 0 and 15),
  name_thing smallint not null check (name_thing between 0 and 15),
  name_place smallint not null check (name_place between 0 and 11),
  days int not null default 0,
  served int not null default 0,
  left_count int not null default 0,
  recent_stars smallint[] not null default '{}',
  rating numeric(3,2) not null default 0,
  review_count int not null default 0,
  total_profit int not null default 0,
  best_day int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.capycafe_shops is 'Capy Café shops on the Top Smoothie Shops leaderboard. Name = three word-list numbers. Access only via capycafe_* functions.';

create table public.capycafe_days (
  shop_id uuid not null references public.capycafe_shops(id) on delete cascade,
  payout_id text not null,
  served int not null,
  left_count int not null,
  profit int not null,
  created_at timestamptz not null default now(),
  primary key (shop_id, payout_id)
);
comment on table public.capycafe_days is 'One row per Capy Café shop day sent to the leaderboard (makes each day count once). Access only via capycafe_* functions.';

create index capycafe_shops_rating_idx on public.capycafe_shops (rating desc, review_count desc) where review_count >= 10;
create index capycafe_shops_profit_idx on public.capycafe_shops (total_profit desc);
create index capycafe_days_recent_idx on public.capycafe_days (shop_id, created_at);

alter table public.capycafe_shops enable row level security;
alter table public.capycafe_days enable row level security;
revoke all on public.capycafe_shops from anon, authenticated;
revoke all on public.capycafe_days from anon, authenticated;

-- Record one finished shop day. Creates the shop on its first day.
create or replace function public.capycafe_submit_day(
  p_shop uuid, p_secret text, p_name int[], p_payout text,
  p_served int, p_left int, p_stars int[], p_profit int
) returns json
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_hash text;
  v_row public.capycafe_shops%rowtype;
  v_inserted int;
  v_recent smallint[];
begin
  if p_shop is null or p_secret is null or length(p_secret) not between 20 and 128 then raise exception 'bad shop'; end if;
  if p_payout is null or length(p_payout) not between 1 and 80 then raise exception 'bad day'; end if;
  if p_name is null or array_length(p_name, 1) <> 3
     or p_name[1] not between 0 and 15 or p_name[2] not between 0 and 15 or p_name[3] not between 0 and 11 then
    raise exception 'bad name';
  end if;
  if p_served not between 0 and 20 or p_left not between 0 and 20 or p_served + p_left not between 1 and 20 then raise exception 'bad counts'; end if;
  if coalesce(array_length(p_stars, 1), 0) <> p_served + p_left then raise exception 'bad stars'; end if;
  if exists (select 1 from unnest(p_stars) s where s not between 1 and 5) then raise exception 'bad stars'; end if;
  if (select count(*) from unnest(p_stars) s where s = 1) > p_left then raise exception 'bad stars'; end if;
  if p_profit not between -100 and 300 then raise exception 'bad profit'; end if;

  v_hash := encode(digest(p_secret, 'sha256'), 'hex');
  select * into v_row from public.capycafe_shops where id = p_shop for update;
  if not found then
    insert into public.capycafe_shops (id, secret_hash, name_adj, name_thing, name_place)
    values (p_shop, v_hash, p_name[1], p_name[2], p_name[3]);
  elsif v_row.secret_hash <> v_hash then
    raise exception 'not your shop';
  end if;

  if (select count(*) from public.capycafe_days where shop_id = p_shop and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many days';
  end if;

  insert into public.capycafe_days (shop_id, payout_id, served, left_count, profit)
  values (p_shop, p_payout, p_served, p_left, p_profit)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    select (recent_stars || p_stars::smallint[]) into v_recent from public.capycafe_shops where id = p_shop;
    if array_length(v_recent, 1) > 50 then
      v_recent := v_recent[array_length(v_recent, 1) - 49 : array_length(v_recent, 1)];
    end if;
    update public.capycafe_shops set
      name_adj = p_name[1], name_thing = p_name[2], name_place = p_name[3],
      days = days + 1,
      served = served + p_served,
      left_count = left_count + p_left,
      recent_stars = v_recent,
      rating = (select round(avg(s)::numeric, 2) from unnest(v_recent) s),
      review_count = review_count + p_served + p_left,
      total_profit = total_profit + p_profit,
      best_day = greatest(best_day, p_profit),
      updated_at = now()
    where id = p_shop;
  end if;

  return public.capycafe_board('rating', p_shop);
end;
$$;

-- Top 20 shops by rating (shops with 10+ reviews) or by total profit ("cash flow"),
-- plus the asking shop's own rank.
create or replace function public.capycafe_board(p_kind text, p_shop uuid default null)
returns json
language sql stable security definer set search_path = public
as $$
  with ranked as (
    select id, name_adj, name_thing, name_place, rating, review_count, total_profit, best_day, days,
      case when review_count >= 10 then rank() over (partition by review_count >= 10 order by rating desc, review_count desc) end as rating_rank,
      rank() over (order by total_profit desc) as profit_rank
    from public.capycafe_shops
  ),
  top as (
    select * from ranked
    where (p_kind = 'profit') or (review_count >= 10)
    order by case when p_kind = 'profit' then profit_rank else rating_rank end, days desc
    limit 20
  )
  select json_build_object(
    'kind', p_kind,
    'top', coalesce((select json_agg(json_build_object(
        'name', json_build_array(name_adj, name_thing, name_place),
        'rating', rating, 'reviews', review_count, 'profit', total_profit, 'bestDay', best_day, 'days', days,
        'rank', case when p_kind = 'profit' then profit_rank else rating_rank end,
        'me', id = p_shop)) from top), '[]'::json),
    'me', (select json_build_object('ratingRank', rating_rank, 'profitRank', profit_rank, 'rating', rating, 'reviews', review_count, 'profit', total_profit)
           from ranked where id = p_shop),
    'shops', (select count(*) from public.capycafe_shops)
  );
$$;

revoke all on function public.capycafe_submit_day(uuid, text, int[], text, int, int, int[], int) from public;
revoke all on function public.capycafe_board(text, uuid) from public;
grant execute on function public.capycafe_submit_day(uuid, text, int[], text, int, int, int[], int) to anon, authenticated;
grant execute on function public.capycafe_board(text, uuid) to anon, authenticated;
