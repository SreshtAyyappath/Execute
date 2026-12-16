#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username postgres --dbname execute -v password="$DB_PASSWORD" <<'SQL'
CREATE ROLE execute LOGIN PASSWORD :'password';
ALTER DATABASE execute OWNER TO execute;
SQL
