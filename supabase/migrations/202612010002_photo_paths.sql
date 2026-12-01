-- Accept ordinary Unicode Git filenames and upper-case extensions inside photos/.
-- Edge validation separately checks each path segment and the actual blob contents.
begin;
-- Projects with restrictive default privileges still need this for Git-import ownership checks.
grant select on public.allowed_users to service_role;
alter table public.photos drop constraint photos_path_check;
alter table public.photos add constraint photos_path_check check (
  path ~* '^photos/[^[:cntrl:]]+\.(jpg|jpeg|png|webp)$' and
  path !~ '(^|/)\.\.?(/|$)' and path !~ '[\\%?#]' and path !~ '//' and length(path) <= 400
);
commit;
