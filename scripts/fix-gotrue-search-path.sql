ALTER ROLE supabase_auth_admin IN DATABASE postgres SET search_path TO auth, public, extensions;
ALTER ROLE postgres IN DATABASE postgres SET search_path TO auth, public, extensions;