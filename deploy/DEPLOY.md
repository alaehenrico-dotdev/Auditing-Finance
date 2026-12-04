# Upload Finance to the VPS (next to the Monitoring System)

Server: `dev3@187.xxx.xxx.xxx` (Ubuntu, native MySQL). Finance gets its **own subdomain, port, database, folder and service**,
so the Monitoring System is not touched:

| | Monitoring (existing) | Finance (new) |
|---|---|---|
| API (localhost only) | 4000 | **4100** |
| Public URL | https://jampongcorp.tech | **https://alaehfinance.jampongcorp.tech** |
| Database | its own | **alaeh_finance** |
| Folder | wherever it is now | `/var/www/AlaEhFinance` |

Finance gets its own subdomain, like your other projects.

> Before you start, run `sudo ss -ltnp | grep -E ':4100'` on the VPS. It must print nothing (port free).

---

## A. One-time setup on the VPS

SSH in: `ssh dev3@187.xxx.xxx.xxx`

**1. Node 20.** Check `node -v`. If Monitoring already runs on Node 20 or newer, skip this. Otherwise ask before changing
the system Node, since it would affect Monitoring. Systemd below uses `/usr/bin/node`; if yours is elsewhere (`which node`), edit `ExecStart` in step 4.

**2. Database** (a separate user that can only touch this one database):

```bash
sudo mysql
```
```sql
CREATE DATABASE alaeh_finance CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'finance'@'localhost' IDENTIFIED BY 'LONG_RANDOM_PASSWORD';
GRANT ALL PRIVILEGES ON alaeh_finance.* TO 'finance'@'localhost';
FLUSH PRIVILEGES;
```

**3. Folders and config:**

```bash
sudo mkdir -p /var/www/AlaEhFinance/shared && sudo chown -R dev3:dev3 /var/www/AlaEhFinance && sudo chmod 755 /var/www/AlaEhFinance
mkdir -p ~/.config/systemd/user
cd /var/www/AlaEhFinance/shared
cat > .env <<ENV
DATABASE_URL="mysql://finance:LONG_RANDOM_PASSWORD@127.0.0.1:3306/alaeh_finance"
PORT=4100
JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")"
CORS_ORIGIN="https://alaehfinance.jampongcorp.tech"
TRUST_PROXY=1
ENV
chmod 600 .env
```

(URL-encode special characters in the password, e.g. `@` becomes `%40`.)

**4. Service** (no root needed). Create `~/.config/systemd/user/AlaEhFinance.service` with the contents of
`deploy/AlaEhFinance.service` from the repo, then:

```bash
systemctl --user daemon-reload
systemctl --user enable AlaEhFinance
sudo loginctl enable-linger dev3
```

**5. DNS, nginx and HTTPS:** follow step 6 of [VPS_SETUP.md](VPS_SETUP.md) (A record for `alaehfinance`, the nginx site, then certbot).

---

## B. Upload and start (from your PC)

Run in **Git Bash** from the project folder. `deploy.sh` does the install, migration, switch, health check and rollback.

```bash
npm ci
DATABASE_URL="mysql://x:x@127.0.0.1:3306/x" npm run build
SHA=$(git rev-parse --short HEAD)       # any 7+ hex id works; commit first so it is meaningful

tar -czf release.tgz package.json package-lock.json .nvmrc \
  server/package.json server/dist server/prisma \
  client/package.json client/dist deploy/deploy.sh

ssh dev3@187.xxx.xxx.xxx "mkdir -p /var/www/AlaEhFinance/incoming"
scp release.tgz dev3@187.xxx.xxx.xxx:/var/www/AlaEhFinance/incoming/$SHA.tgz
ssh dev3@187.xxx.xxx.xxx "cd /var/www/AlaEhFinance && tar -xzf incoming/$SHA.tgz -O deploy/deploy.sh > deploy.sh && chmod 700 deploy.sh && ./deploy.sh $SHA"
```

If the build complains about a locked Prisma file (EPERM), stop your local `npm run dev` first.
Success ends with `Healthy. Deployed <sha>`.

**First time only, create the accounts:**

```bash
ssh dev3@187.xxx.xxx.xxx
cd /var/www/AlaEhFinance/current/server
set -a; . ../../shared/.env; set +a
SEED_ADMIN_PASSWORD='long-password-1' SEED_ENCODER_PASSWORD='long-password-2' npx tsx prisma/seed.ts
history -c
```

Open **https://alaehfinance.jampongcorp.tech** and log in.

Every later update is just the three commands in section B (build, tar, scp and run).

---

## Handy commands

```bash
systemctl --user status AlaEhFinance
journalctl --user -u AlaEhFinance -f
curl -s http://127.0.0.1:4100/health                 # {"ok":true,"db":"up"}
```

Roll back to an older release:

```bash
cd /var/www/AlaEhFinance && ls releases
ln -sfn /var/www/AlaEhFinance/releases/<older-sha> current.new && mv -T current.new current
systemctl --user restart AlaEhFinance
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Missing shared/.env` or `must be chmod 600` | redo step A3 |
| Health check fails | `journalctl --user -u AlaEhFinance -n 50`: bad `DATABASE_URL`, or `JWT_SECRET` under 32 characters |
| `Failed to connect to bus` | `sudo loginctl enable-linger dev3`, log in again |
| Site not reachable | DNS A record for `alaehfinance` missing, or certbot (step 6c) not run |
| 403 / blank page | `ls -ld /var/www/AlaEhFinance` must be readable by others (755); check `root` in the nginx file |
| Browser says certificate mismatch | certbot (step 6c) was not run for `alaehfinance.jampongcorp.tech` |
| Login works, API calls fail | `CORS_ORIGIN` must be exactly `https://alaehfinance.jampongcorp.tech` |

---

## Optional: automatic deploys later

`.github/workflows/` already contains CI (tests, migration check, npm audit, secret scan), CodeQL, and a deploy job that
does section B for you after CI passes on `main`. It needs the secrets `VPS_HOST`, `VPS_USER` (`dev3`),
`VPS_SSH_KEY` (a dedicated deploy key) and `VPS_KNOWN_HOSTS` in a GitHub environment named `production`.
Do the manual deploy first and switch on auto-deploy once it works.
