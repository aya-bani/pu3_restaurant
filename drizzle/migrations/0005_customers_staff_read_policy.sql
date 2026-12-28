CREATE POLICY "Staff with customers.read can view customers"
ON public.customers
FOR SELECT
TO authenticated
USING ((SELECT public.has_permission((SELECT auth.uid()), 'customers.read')));