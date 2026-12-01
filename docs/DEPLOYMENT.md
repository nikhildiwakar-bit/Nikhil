# Deploying JUMBISH

The app is a Next.js server with a PostgreSQL database, so it needs a host that runs Node.js. **GitHub Pages can't host it**, because Pages serves static files only. The repository already has everything needed to deploy to **Vercel**, either automatically from GitHub Actions or with Vercel's own GitHub integration. A Docker setup is included for self-hosting.

## 1. Database (Neon or Supabase, both have free tiers)
1. Create a PostgreSQL database.
2. Copy its connection string, for example `postgresql://USER:PASSWORD@HOST/DB?sslmode=require`.
   On Neon, use the **pooled** connection string.

## 2. Vercel project
1. On vercel.com, choose **Add New → Project** and import `nikhildiwakar-bit/Nikhil`.
2. Leave the framework as Next.js. Vercel runs the `vercel-build` script, which runs `prisma migrate deploy` and then `next build`, so the database schema is updated on every deploy.
3. Under **Settings → Environment Variables**, add:

| Variable | Value |
|---|---|
| `DATABASE_URL` | the connection string from step 1 |
| `APP_URL` | `https://<your-project>.vercel.app` (or your domain) |
| `NEXT_PUBLIC_APP_URL` | same as `APP_URL` |
| `RESEND_API_KEY`, `MAIL_FROM` | from resend.com (needed for invites, password reset and e-mail notifications) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | optional; enables photo and video uploads |

4. Deploy. After that, every push to `main` deploys automatically.

## 3. First Super Admin
Run this once, from a computer that can reach the database:
```bash
DATABASE_URL="<production url>" ALLOW_PRODUCTION_SEED=true SEED_ADMIN_EMAIL="you@example.com" SEED_ADMIN_PASSWORD="<strong password>" NODE_ENV=production npx tsx prisma/seed.ts
```
It creates only the team and one Super Admin, and only if none exists. Sign in, change the password under **Account**, then add the roster with **Players → Import**.

## Optional: deploy from GitHub Actions instead
`.github/workflows/deploy.yml` deploys `main` after CI passes, provided these repository secrets are set (**Settings → Secrets and variables → Actions**):
- `VERCEL_TOKEN`: create at vercel.com/account/tokens
- `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`: from `.vercel/project.json` after running `npx vercel link` locally

Without these secrets the job is skipped. Don't use both this workflow and Vercel's GitHub integration, or each push deploys twice.

## Self-hosting with Docker
```bash
docker compose up --build
```
This starts PostgreSQL and the app on http://localhost:3000. Migrations run on start, and the first Super Admin is taken from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` in `docker-compose.yml` (change them first). Put a TLS proxy in front of it for real use.

## After going live: checklist
- [ ] `/api/health` returns `{"status":"ok","database":"up"}`
- [ ] Sign in, change the Super Admin password
- [ ] Invite one coach and check that the e-mail arrives
- [ ] Upload a photo (if Cloudinary is configured)
- [ ] Set brand colours and logo under **Settings**
