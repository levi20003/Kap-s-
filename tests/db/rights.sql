-- what anon and authenticated may do in "public": run.sh compares this list between a database without and with Supabase's default rights
select r || ': ' || c.relname || ' ' || string_agg(x, ',' order by x)
  from pg_class c, unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) x
 where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') and has_table_privilege(r, c.oid, x) group by r, c.relname order by 1;
select r || ': ' || c.relname || '.' || a.attname || ' ' || string_agg(x, ',' order by x)
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped, unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE']) x
 where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') and has_column_privilege(r, c.oid, a.attnum, x) and not has_table_privilege(r, c.oid, x)
 group by r, c.relname, a.attname order by 1;
select r || ': ' || c.relname || ' ' || string_agg(x, ',' order by x)
  from pg_class c, unnest(array['anon', 'authenticated']) r, unnest(array['USAGE', 'SELECT', 'UPDATE']) x
 where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and has_sequence_privilege(r, c.oid, x) group by r, c.relname order by 1;
select r || ': ' || p.oid::regprocedure from pg_proc p, unnest(array['anon', 'authenticated']) r
 where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'execute') order by 1;
