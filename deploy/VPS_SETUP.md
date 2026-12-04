# VPS setup (one time)

Run on the VPS as `dev3` (`ssh dev3@187.xxx.xxx.xxx`). Finance runs beside the Stocks Monitoring System on its own
subdomain alaehfinance.jampongcorp.tech, database, folder and service; Monitoring is not touched. After this, follow section B of
[DEPLOY.md](DEPLOY.md) to upload the app.

Replace `LONG_RANDOM_PASSWORD` in steps 3 and 4 with the same strong password (e.g. `openssl rand -hex 24`).

## 1. Pre-checks

```bash
sudo ss -ltnp | grep -E ":4100"       # must print nothing (port free)
node -v                                  # needs v20+; if older, do not change it yet (Monitoring shares it)
which node                               # the service below expects /usr/bin/node
```

## 2. Folder, owned by you

```bash
sudo mkdir -p /var/www/AlaEhFinance/shared
sudo chown -R dev3:dev3 /var/www/AlaEhFinance
sudo chmod 755 /var/www/AlaEhFinance
```

## 3. Database and its own user

```bash
sudo mysql
```
```sql
CREATE DATABASE alaeh_finance CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'finance'@'localhost' IDENTIFIED BY 'LONG_RANDOM_PASSWORD';
GRANT ALL PRIVILEGES ON alaeh_finance.* TO 'finance'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

## 4. Config file

Paste the same database password from step 3. Letters, digits, `-` and `_` are safe as they are; any other special
character must be URL-encoded (`@` becomes `%40`).

```bash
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

## 5. Service

If `which node` printed something other than `/usr/bin/node`, change `ExecStart` first.

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/AlaEhFinance.service <<'UNIT'
[Unit]
Description=Ala Eh Auditing & Finance API
After=network-online.target

[Service]
WorkingDirectory=/var/www/AlaEhFinance/current/server
EnvironmentFile=/var/www/AlaEhFinance/shared/.env
ExecStart=/usr/bin/node dist/server.js
Restart=on-failure
RestartSec=3
Environment=NODE_ENV=production
NoNewPrivileges=true
PrivateTmp=true
MemoryMax=512M

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable AlaEhFinance
sudo loginctl enable-linger dev3
```

## 6. DNS, nginx and HTTPS (subdomain, same as your other projects)

**6a. DNS.** At your DNS provider add an **A record**: `alaehfinance` -> the VPS IP (same IP as your other subdomains).
Check it from the VPS (it must print the VPS IP; wait a few minutes if empty):

```bash
dig +short alaehfinance.jampongcorp.tech
curl -s ifconfig.me; echo
```

**6b. nginx site** (HTTP only; certbot adds HTTPS in 6c):

```bash
sudo tee /etc/nginx/sites-available/AlaEhFinance >/dev/null <<'NGINX'
server {
    listen 80;
    listen [::]:80;
    server_name alaehfinance.jampongcorp.tech;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    server_tokens off;
    client_max_body_size 1m;

    root /var/www/AlaEhFinance/current/client/dist;
    index index.html;

    location /api/ {
        proxy_pass http://127.0.0.1:4100;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr; # set, not appended: the API trusts exactly one hop (TRUST_PROXY=1)
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Never serve the service worker or index stale, or users get stuck on an old build.
    location = /sw.js { add_header Cache-Control "no-cache"; }
    location = /index.html { add_header Cache-Control "no-cache"; }
    location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }

    location / { try_files $uri /index.html; }
}
NGINX
sudo ln -s /etc/nginx/sites-available/AlaEhFinance /etc/nginx/sites-enabled/
sudo nginx -t
```

Only continue if `nginx -t` reports OK:

```bash
sudo systemctl reload nginx
```

**6c. Certificate.** Certbot edits only this new site, like the "managed by Certbot" lines in your other sites:

```bash
sudo certbot --nginx -d alaehfinance.jampongcorp.tech
sudo nginx -t && sudo systemctl reload nginx
```

Choose to redirect HTTP to HTTPS if asked. Ports 80 and 443 are already open, so there is no firewall change.

## Expected state afterwards

- https://alaehfinance.jampongcorp.tech shows a 404 or empty page, and the service will not start yet. Both are normal
  until the first deploy creates `current/`.
- Next: section B of [DEPLOY.md](DEPLOY.md) (build, upload, start, create the first accounts).

## 7. Backups (required before the second deploy)

`deploy.sh` refuses to migrate an existing database without a verified backup. Set up the backup login and nightly job
as described in [DATABASE.md](DATABASE.md) (sections 1 and 2) before your second deploy.
