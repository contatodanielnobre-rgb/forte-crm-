-- Os ajustes com IA terminam sozinhos, sem ninguém com a tela aberta: a cada minuto o banco chama de novo a função
-- para o que ficou parado. Um por aprovação de cada vez, para duas retomadas não disputarem o mesmo servidor.
-- Pode rodar mais de uma vez.
create or replace function public.crm_approval_revive() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_secret text; n int := 0;
begin
  select value->>'secret' into v_secret from public.settings where key = 'agent_secret';
  if v_secret is null then return 0; end if;
  for r in
    select distinct on (approval_id) id from public.approval_revisions
     where status in ('FILA','ANALISANDO','GERANDO','CONFERINDO')
       and updated_at < now() - interval '60 seconds'
       and (locked_until is null or locked_until < now())
     order by approval_id, failures, updated_at
     limit 8
  loop
    perform net.http_post(url := 'https://vxbvpyoytszbcgcuimhe.supabase.co/functions/v1/approval-agent',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-agent-secret', v_secret),
      body := jsonb_build_object('action', 'tick', 'revision_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.crm_approval_revive() from public, anon, authenticated;
select cron.schedule('crm-approval-revive', '* * * * *', $$select public.crm_approval_revive()$$);

-- o mesmo para o Kriar AI: um ajuste por link de cada vez nas retomadas
create or replace function public.kreator_fix_revive() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_secret text; n int := 0;
begin
  select value->>'secret' into v_secret from public.settings where key = 'agent_secret';
  if v_secret is null then return 0; end if;
  for r in
    select distinct on (share_id) id from public.kreator_share_revisions
     where status in ('FILA','ANALISANDO','GERANDO','CONFERINDO')
       and updated_at < now() - interval '60 seconds' and (locked_until is null or locked_until < now())
     order by share_id, failures, updated_at
     limit 8
  loop
    perform net.http_post(url := 'https://vxbvpyoytszbcgcuimhe.supabase.co/functions/v1/kreator-fix',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-agent-secret', v_secret),
      body := jsonb_build_object('action', 'tick', 'revision_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.kreator_fix_revive() from public, anon, authenticated;
