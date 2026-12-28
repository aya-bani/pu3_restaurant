-- New tables only: remove the broad default access so each role holds just what its policies use.
revoke all on public.customer_accounts, public.customer_addresses, public.customer_preferences,
              public.staff_permissions, public.audit_log from anon;

revoke all on public.customer_accounts from authenticated;
grant select on public.customer_accounts to authenticated;

revoke all on public.staff_permissions from authenticated;
grant select on public.staff_permissions to authenticated;

revoke all on public.audit_log from authenticated;
grant select on public.audit_log to authenticated;
revoke all on public.audit_log from service_role;
grant select, insert on public.audit_log to service_role;

revoke all on public.customer_addresses from authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;

revoke all on public.customer_preferences from authenticated;
grant select, insert, update on public.customer_preferences to authenticated;