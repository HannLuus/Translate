DELETE FROM auth.schema_migrations WHERE version = '20250731150234';
ALTER ROLE postgres RESET search_path;
ALTER DATABASE postgres RESET search_path;