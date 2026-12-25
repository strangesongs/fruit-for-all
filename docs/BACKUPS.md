# Backups

Every night at about 2:30 am in Los Angeles, a GitHub job (`.github/workflows/backup.yml`) copies the live database, restores the copy into a throwaway database to prove it works, encrypts it, and saves it to a private Cloudflare R2 bucket. It keeps 30 days, and never fewer than the newest 7.

- The repository and its Actions logs are public. The job never prints database output and never saves the copy on GitHub.
- GitHub only has the **public** half of the encryption key, which can lock a backup but not open one. The private half is with the owner. **If it's lost, the backups can't be opened.**
- If a run fails, the job opens an issue called "the nightly backup failed", assigned to the owner.
- GitHub turns off schedules in public repositories after 60 quiet days. The job switches itself back on every night to prevent that. If GitHub ever emails that it was turned off: Actions → nightly backup → Enable workflow.
- The job reaches the database through Railway's public address, so keep public networking **on** for `ffa-production`.

## Setup (once)

1. **Make the key.** On a Mac:

   ```sh
   brew install age
   age-keygen -o ~/ffa-backup-key.txt
   ```

   It prints a public key that starts with `age1`. Since age 1.4 that's about 2,000 characters long, so copy it with `age-keygen -y ~/ffa-backup-key.txt | pbcopy`. Save the whole file in a password manager.

2. **Make the bucket.** Cloudflare dashboard → R2 object storage (accept the R2 subscription if asked) → Create bucket → name it `ffa-backups`, Standard storage class. Leave public access off.

3. **Make its key.** R2 object storage → Account Details → Manage, next to API Tokens → Create Account API token → Object Read & Write, only the `ffa-backups` bucket, no expiry. The last page shows the values for step 4, once.

4. **Give them to GitHub.** Repository → Settings → Secrets and variables → Actions → New repository secret, five times:

   | Name | Value |
   |---|---|
   | `BACKUP_DATABASE_URL` | Railway → `ffa-production` → Variables → `DATABASE_PUBLIC_URL` (not `DATABASE_URL`) |
   | `BACKUP_PUBLIC_KEY` | the `age1…` line from step 1 (never the `AGE-SECRET-KEY` one) |
   | `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
   | `R2_ACCESS_KEY_ID` | Access Key ID |
   | `R2_SECRET_ACCESS_KEY` | Secret Access Key |

5. **Try it.** Actions → nightly backup → Run workflow. It ends with "saved ffa-… and checked that it restores".

If the database password changes in Railway, update `BACKUP_DATABASE_URL`.

Optional: give the job an account that can only read. Run this on `ffa-production`, then put that name and password in `BACKUP_DATABASE_URL`:

```sql
create role ffa_backup login password '<a long random one>' in role pg_read_all_data;
```

## Restoring

`scripts/restore-db.sh` always makes a **new** database and never touches an existing one.

1. Cloudflare dashboard → R2 → `ffa-backups` → `nightly/` → download the backup you want.
2. Have the tools: `brew install age`, and either Docker running or `brew install libpq` (18 or newer, on your `PATH`).
3. From a clone of this repository:

   ```sh
   scripts/restore-db.sh ~/Downloads/ffa-….dump.age --key ~/ffa-backup-key.txt --to '<DATABASE_PUBLIC_URL>'
   ```

   It prints the new database's name, `restored_<date>_<time>`. If `ffa-production` itself is gone, make a new PostGIS service in Railway first and use its address.
4. Look at it before switching: put that name at the end of the address in place of the old database name, and connect.
5. To make it live: Railway → `loquat` → Variables → `DATABASE_URL`, with the new name at the end. Use the internal address (`….railway.internal`). Do the same to `BACKUP_DATABASE_URL` in GitHub.

Anything added after the backup was made isn't in it.

It's worth restoring one into `ffa-dev` now and then: that's the only check that the private key still opens them.
