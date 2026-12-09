DO $$
DECLARE
    current_type TEXT;
BEGIN
    SELECT data_type
    INTO current_type
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'uploaded_files'
      AND column_name = 'visit_count';

    IF current_type IS NULL THEN
        RAISE EXCEPTION 'uploaded_files.visit_count column is missing';
    END IF;

    IF current_type <> 'bigint' THEN
        ALTER TABLE uploaded_files
            ALTER COLUMN visit_count TYPE BIGINT;
    END IF;
END
$$;
