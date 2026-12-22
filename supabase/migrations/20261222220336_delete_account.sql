-- Delete my account: the person, every workspace only they own, and everything in it.

-- Runs as one transaction. The caller must have signed in with their password in the
-- last five minutes (the token's `amr` claim, which refreshing does not renew), so an
-- unattended or stolen session cannot delete an account by calling this directly.
create function public.delete_my_account()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_claims jsonb := coalesce((select auth.jwt()), '{}'::jsonb);
  v_signed_in timestamptz;
  v_owned uuid[];
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if coalesce((v_claims ->> 'is_anonymous')::boolean, false) then
    raise exception 'demo sessions end with "Exit demo"' using errcode = '42501';
  end if;

  select max(to_timestamp((m ->> 'timestamp')::bigint)) into v_signed_in
  from jsonb_array_elements(
    case when jsonb_typeof(v_claims -> 'amr') = 'array' then v_claims -> 'amr' else '[]'::jsonb end
  ) as m
  where m ->> 'method' = 'password';
  if v_signed_in is null or v_signed_in < now() - interval '5 minutes' then
    raise exception 'recent password sign-in required' using errcode = '42501';
  end if;

  -- Lock every workspace this person owns before looking at who else is in it: nobody can
  -- join meanwhile (a new membership needs a share lock on its workspace), and if two owners
  -- delete their accounts at once, the second waits and then sees that it is the last one.
  perform 1
  from public.workspaces w
  where not w.is_template
    and exists (
      select 1 from public.workspace_members m
      where m.workspace_id = w.id and m.user_id = v_uid and m.role = 'owner'
    )
  order by w.id
  for update of w;

  -- Workspaces that would be left without an owner.
  select array_agg(w.id) into v_owned
  from public.workspaces w
  where not w.is_template
    and exists (
      select 1 from public.workspace_members m
      where m.workspace_id = w.id and m.user_id = v_uid and m.role = 'owner'
    )
    and not exists (
      select 1 from public.workspace_members m
      where m.workspace_id = w.id and m.user_id <> v_uid and m.role = 'owner'
    );

  -- Other people's work is never deleted with this account.
  if exists (
    select 1 from public.workspace_members m
    where m.workspace_id = any (v_owned) and m.user_id <> v_uid
  ) then
    raise exception 'a workspace has other members and no other owner' using errcode = '55000';
  end if;

  delete from public.workspaces where id = any (v_owned);
  -- Cascades to the profile, memberships, notifications and agent conversations; in shared
  -- workspaces the person's name disappears from records they created (set null).
  delete from auth.users where id = v_uid;
  return coalesce(cardinality(v_owned), 0);
end;
$$;

revoke execute on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
