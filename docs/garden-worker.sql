-- Optional manual setup AFTER 007, garden deployment, pg_cron/pg_net, and Vault setup.
-- This file contains no token and is not an automatic database migration.
-- Vault names: ourlove_garden_function_url, ourlove_garden_worker_secret.
do $$
begin
  if not exists(select 1 from vault.decrypted_secrets where name='ourlove_garden_function_url')
    or not exists(select 1 from vault.decrypted_secrets where name='ourlove_garden_worker_secret' and length(decrypted_secret)>=32) then
    raise exception 'Configure the two garden Vault secrets before scheduling';
  end if;
end;
$$;
select cron.schedule(
  'ourlove-garden-outbox',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name='ourlove_garden_function_url'),
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'x-garden-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name='ourlove_garden_worker_secret')
      ),
      body := '{"operation":"drain"}'::jsonb,
      timeout_milliseconds := 5000
    ) where exists(
      select 1 from public.garden_notifications
      where (status='pending' and next_attempt_at<=clock_timestamp())
        or (status='sending' and lease_expires_at<clock_timestamp())
    );
  $job$
);
