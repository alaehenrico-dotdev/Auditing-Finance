# Keeping the database safe across updates

Financial records must survive every release. Four layers protect them.

## 1. Deploys can never migrate without a verified backup
`deploy.sh` dumps the database (`mysqldump --single-transaction`), checks the gzip and that it contains the tables,
and **aborts before touching the DB** if that fails or the tooling is missing. Only the very first deploy (empty DB) skips it.

One-time setup on the VPS (backup user is the same `finance` user):
```bash
cat > /var/www/AlaEhFinance/shared/backup.cnf <<'CNF'
[client]
user=finance
password=LONG_RANDOM_PASSWORD
CNF
chmod 600 /var/www/AlaEhFinance/shared/backup.cnf
which mysqldump || sudo apt install -y mysql-client
```

## 2. Nightly backups
Copy `deploy/backup.sh` to `/var/www/AlaEhFinance/backup.sh` (the deploy does not manage it), `chmod 700` it, then `crontab -e`:
```
15 2 * * * /var/www/AlaEhFinance/backup.sh >> /var/www/AlaEhFinance/backups/backup.log 2>&1
```
30 days kept. **A backup on the same disk is not a backup against disk loss:** copy `backups/` off the VPS regularly
(from your PC: `scp dev3@HOST:/var/www/AlaEhFinance/backups/*nightly* D:\finance-backups\`), or use your provider's snapshots.

**Test the restore once** (an untested backup is a hope):
```bash
mysql -uroot -p -e "CREATE DATABASE restore_test"
gunzip -c backups/<file>.sql.gz | mysql -uroot -p restore_test
mysql -uroot -p restore_test -e "SELECT COUNT(*) FROM Report"
mysql -uroot -p -e "DROP DATABASE restore_test"
```
Real restore: stop the service, restore into `alaeh_finance`, start the service.

## 3. Migrations are reviewed for data loss
CI runs `scripts/check-migrations.mjs`. A new migration that drops/renames/modifies columns, drops tables, truncates, deletes rows,
or runs `UPDATE` without `WHERE` **fails CI** unless it contains `-- destructive-ok: <reason>`.
CI also applies every migration from scratch on a real MySQL 8.4 and fails if `schema.prisma` and the migrations drift apart.

Rules for schema changes (expand / contract):
1. **Add, don't replace.** New column nullable or with a default; deploy code that writes both.
2. **Backfill** existing rows in a migration with a `WHERE` clause.
3. **Switch reads** to the new column in a later release.
4. **Only then remove** the old column, in a separate release, with `-- destructive-ok:` and a backup taken first.
Never edit a migration that already ran in production; add a new one. Never run `prisma migrate dev`/`reset` against the VPS.
Rollback is code-only, so the previous release must still work with the new schema (that is what steps 1 to 4 guarantee).

## 4. The database refuses bad money data
Migration `20261204000000_integrity_checks` adds CHECK constraints: amounts and totals can't be negative, sukli can't exceed
the amount, a RETURNED sheet must have a reason. Existing rules still hold: money is `Decimal(12,2)`, foreign keys are
`Restrict` (no deleting reports or lines), `reportDate` is unique. If old rows violate a check, the migration fails and the deploy
aborts with the data untouched, which is the intended behaviour.

`AuditLog` append-only is enforced by the app only. A DB trigger would be stronger, but creating triggers needs
`log_bin_trust_function_creators=1` or SUPER on a server that also hosts Monitoring, so it is left out on purpose.
