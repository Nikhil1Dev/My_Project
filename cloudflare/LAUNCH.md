# Launching the KAGE store

The full store uses `wrangler.store.jsonc`. The original `wrangler.jsonc` builds the catalog preview. Run commands from the directory containing `package.json`.

## Local checks

Run `npm ci`, `npm run test:store`, then `npm run dev:store`. Wrangler applies the migrations to local D1. The eight sample products start with zero stock. Browse the catalog anonymously. Hosted sign-in requires identity configuration.

## Configure the production account

1. Create a D1 database named `kage-store` in your Cloudflare account. Add its `database_id` to the existing DB binding in `wrangler.store.jsonc`. Migrations seed the product catalog. Existing development accounts and orders stay in the local JSON files.
2. Create a Google OAuth **Web application** for customer sign-in. Register the exact callback `https://my-project.passiniks.workers.dev/account/callback`. Configure the consent screen for your intended customers. Use a staging client and test users for the first sign-in check.
3. Create one self-hosted Cloudflare Access application covering **both** paths on the Worker hostname: `/account/seller` and `/account/api/seller/*`. Give it an Allow policy limited to the exact seller emails and require MFA via your identity provider. Keep public browsing and customer login outside this application.
4. In the Worker configuration, set `GOOGLE_CLIENT_ID`, `ACCESS_ISSUER` (the HTTPS team URL without a trailing slash), and `SELLER_AUD` (the seller application's audience). Set `GOOGLE_CLIENT_SECRET` and the comma-separated `SELLER_EMAILS` as Worker secrets. Configure secrets directly in Cloudflare. Use a separate staging Worker and D1 database for acceptance testing.
5. For a custom domain, add the hostname to the Worker, register its exact Google callback, and cover both seller paths on that hostname in the same Access application. Keep protection on every hostname that remains enabled.

## Release and acceptance

After confirming the target account, database and Worker name, run `npm run build:store` and `npx wrangler deploy --dry-run --config wrangler.store.jsonc`. When ready for a real release, apply the remote migrations with `npx wrangler d1 migrations apply DB --remote --config wrangler.store.jsonc`, then publish with `npx wrangler deploy --config wrangler.store.jsonc`.

On staging, sign into the seller dashboard at `/account/seller`, set a test product's stock, then place a cash-on-delivery order from a separate customer browser. Mark it shipped and confirm the shopper sees the updated status. Verify a second customer sees only their own orders, and that signing out closes access. Enter actual prices and stock before opening the public store.
