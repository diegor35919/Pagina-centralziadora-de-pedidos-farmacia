CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION lanzar_etl(p_proveedor TEXT DEFAULT 'all')
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token TEXT;
    v_solicitud BIGINT;
BEGIN
    IF p_proveedor NOT IN ('all', 'mediven', 'global_pharma', 'provefarma', 'gava') THEN
        RAISE EXCEPTION 'Proveedor no válido: %', p_proveedor;
    END IF;

    SELECT decrypted_secret INTO v_token
    FROM vault.decrypted_secrets
    WHERE name = 'github_etl_token';
    IF v_token IS NULL THEN
        RAISE EXCEPTION 'Falta el secreto github_etl_token en Vault';
    END IF;

    SELECT net.http_post(
        url := 'https://api.github.com/repos/diegor35919/Pagina-centralziadora-de-pedidos-farmacia/actions/workflows/scraper_cron.yml/dispatches',
        body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('provider', p_proveedor)),
        headers := jsonb_build_object(
            'Authorization', 'Bearer ' || v_token,
            'Accept', 'application/vnd.github+json',
            'X-GitHub-Api-Version', '2022-11-28',
            'User-Agent', 'farmacia-etl-cron',
            'Content-Type', 'application/json'
        ),
        timeout_milliseconds := 15000
    ) INTO v_solicitud;
    RETURN v_solicitud;
END;
$$;

REVOKE ALL ON FUNCTION lanzar_etl(TEXT) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('etl-manana', 'etl-tarde');
SELECT cron.schedule('etl-manana', '17 10 * * 1-6', $$SELECT public.lanzar_etl('all')$$);
SELECT cron.schedule('etl-tarde', '17 18 * * 1-6', $$SELECT public.lanzar_etl('all')$$);
