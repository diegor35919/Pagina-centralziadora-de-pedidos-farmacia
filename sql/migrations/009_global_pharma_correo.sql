SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'etl-global-pharma-correo';
SELECT cron.schedule('etl-global-pharma-correo', '17 0,2,12,14,16,20,22 * * *', $$SELECT public.lanzar_etl('global_pharma')$$);
