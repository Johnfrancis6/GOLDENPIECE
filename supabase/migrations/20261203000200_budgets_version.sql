-- B7.5: the 80 / 100 % bookkeeping (notified_80 / notified_100) is server-side state,
-- not a user edit: it must not bump row_version, or the app's next edit (base_version)
-- would conflict after every threshold crossing.
create function core.touch_budget() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.category_id, new.amount_minor, new.currency, new.recurring, new.month)
     is not distinct from (old.category_id, old.amount_minor, old.currency, old.recurring, old.month) then
    new.row_version := old.row_version;
  else
    new.row_version := old.row_version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger touch on core.budgets;
create trigger touch before update on core.budgets for each row execute function core.touch_budget();
revoke execute on function core.touch_budget() from public, anon, authenticated;
