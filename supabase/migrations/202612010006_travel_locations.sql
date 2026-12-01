begin;

-- Nullable coordinates preserve the earlier place-only travel records.
alter table public.travels
  add column city_id text,
  add column city_name text,
  add column city_region text,
  add column country_code text,
  add column latitude double precision,
  add column longitude double precision;

alter table public.travels add constraint travel_location_complete check (
  (city_id is null and city_name is null and city_region is null and country_code is null and latitude is null and longitude is null)
  or (
    city_name is not null and length(trim(city_name)) between 1 and 120
    and latitude is not null and latitude between -90 and 90
    and longitude is not null and longitude between -180 and 180
    and (city_id is null or city_id ~ '^ne:[0-9]{1,20}$')
    and (city_region is null or length(city_region) <= 120)
    and (country_code is null or country_code ~ '^[A-Z]{2}$')
  )
);
grant insert(city_id,city_name,city_region,country_code,latitude,longitude),
      update(city_id,city_name,city_region,country_code,latitude,longitude)
  on public.travels to authenticated;
create index travels_city_idx on public.travels(city_id) where city_id is not null;
commit;
