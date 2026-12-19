# Disposable free Render demo

This is an optional adapter for a temporary fictional demo. It does not use the existing Hostinger VPS, its domains, databases, containers or credentials. The existing `compose.hosted.yml` / `HOSTING_READY.md` path remains available for a later Hostinger trial.

## What is deployed

- One **Free Render web service** with the compiled React frontend, session gateway and Express/Socket.IO backend. Recruiters can click **Enter demo** without a shared access password. One public HTTPS `onrender.com` origin avoids cross-site access-cookie failures. PostgreSQL is a separate **Free Render Postgres** instance. No second paid/free web service, Redis, background worker, persistent disk, custom domain or automatic reset is requested.
- Keeping the frontend and API in one service avoids consuming the shared 750 free instance hours twice. Free services can sleep/restart, and other services in the workspace consume the same allowance. Monitoring is not an availability guarantee.
- `/health` is public, read-only and credential-free: it reports success only when the local API and dedicated database respond. Normal pages, API calls, uploads and Socket.IO require a signed session obtained with **Enter demo**. The Render demo is intentionally public: this entrance provides no secrecy or restriction on who may join. POS authentication remains independent, with fictional Admin/Waiter credentials displayed on `/login`.
- Application SQL uses a separate nonsuperuser role without database/role creation rights. The managed database owner is used only by startup maintenance and is not passed to the API process. The two processes still share the same container; this is not process-level protection against a compromised container.
- Initial setup uses guarded migrations and fictional seeding, and enables screen mode for this new demo. Later starts preserve database records and kitchen progress; existing Hostinger/local defaults remain printed-ticket mode. The paused sound experiment is excluded.

## Temporary storage is intentional

Render's free database expires **30 days after creation**. Free web-service storage is ephemeral. A restart/redeploy/spin-down can delete uploaded logos/menu images. Existing database references to lost custom files may show a missing-image fallback. Only original fictional fixture images are restored automatically. Existing data and the demo generation are not automatically reset when the web process restarts.

Keep this strictly a disposable demo: fictional information and simulated payments. The page banner states the storage limits. No production use, durable storage, Android deployment, physical printer acceptance or permanent uptime is claimed.

Sources checked December 19, 2026: [Render free services](https://render.com/docs/free), [Blueprint specification](https://render.com/docs/blueprint-spec), [health checks](https://render.com/docs/health-checks), [UptimeRobot free monitoring](https://uptimerobot.com/free-uptime-monitoring/).

## Prepare and push the release yourself

The Render work is isolated in a clean worktree at `.local/render-release` on branch `feat/render-temporary-demo`, based on the committed kitchen release. The original working directory and its uncommitted sound experiment are preserved.

From the original product root, review and push only when ready:

```sh
git -C .local/render-release status --short --branch
git -C .local/render-release log -3 --oneline
git -C .local/render-release push -u origin feat/render-temporary-demo
```

The only product repository is `https://github.com/RizzRioo06/pos-platform.git`. Nothing is pushed by this workflow's local preparation.

## Create new resources in Render

1. Sign in to your own Render workspace. Confirm that **pos-platform-temporary-demo** and **pos-platform-temporary-demo-db** do not already identify any existing service. A Blueprint can update an existing resource with a matching name: stop rather than reuse somebody else's service.
2. Choose **New → Blueprint**, connect the product repository, and select **feat/render-temporary-demo** with the root `render.yaml`.
3. Review the plan before creating anything: exactly one **Free** web service and one **Free** Postgres database, both Singapore. The estimated requested compute plans should be free. If Render requests a paid replacement, an upgrade, or reuse of an existing database due to the free-instance limit, stop and review; this release does not authorize those changes.
4. Keep the reserved database name **pos_platform_render_demo** and migration-owner username **pos_render_owner**. The connection is injected automatically by `fromDatabase`; do not paste a shop database URL. If the provider changes those names, startup refuses the target. Do not bypass its checks.
5. Render generates four independent values for JWT, application database credentials, access-cookie signing and the original demo gate password. Keep them private and stable for the lifetime of this database. The access password remains required by deployment validation for compatibility, but visitors do not enter it in the public Render flow. Regenerating the app-database secret without an intentional role rotation causes startup to fail closed.
6. Apply the Blueprint. It builds `deploy/render/Dockerfile`. The startup coordinator validates Render metadata and reserved targets, migrates as the owner, grants restricted application access, initializes/verifies fictional ownership and starts the loopback API plus public gateway. `/health` remains unavailable until dependencies are ready. Migrations/seeding never run during image build.
7. Open the web service's actual HTTPS URL and click **Enter demo**. The next page is `/login`, which displays the public fictional administrator/waiter credentials. No access password needs to be shared with recruiters. The kitchen is `/admin/kitchen` after staff login.

The actual service hostname is assigned by Render and injected into HTML at runtime; no domain purchase or manual frontend URL rebuild is needed. The build's placeholder domain is not a deployed service or a credential. The frontend rejects missing/mismatched Render configuration. Automatic deploys are **off**; updates require an intentional manual deploy from the selected branch.

## Update the existing Render demo entrance

After pushing `feat/render-temporary-demo`, open the existing **pos-platform-temporary-demo** web service, then choose **Manual Deploy → Deploy latest commit**. Wait for it to become Live. No new Blueprint, database, credentials or environment changes are needed. The redeploy can discard custom uploads as described above.

Open the same URL in a private browser window to test the first visit. It should show **Enter demo** with no password input, then lead to the login page displaying fictional staff credentials. This public-entry option is enabled only by the Render startup adapter; the separate hosted Compose gateway keeps its password requirement.

See [Render's manual deployment instructions](https://render.com/docs/deploys).

## Set up UptimeRobot after deployment

In UptimeRobot, create an **HTTP(S)** monitor:

- Name: **POS temporary demo**.
- URL: `https://<actual-render-service>.onrender.com/health` (use the service's real hostname).
- Interval: **5 minutes** on the Free plan.
- Expected HTTP status: **200**. No gate password, JWT or database credential is needed.
- Use your own notification contacts and confirm any verification prompts yourself.

Use the live `/health` URL, not a Render **deploy-hook** URL: a deploy hook starts a deployment and is a secret. Regular external health traffic does not remove restarts, free-hour/bandwidth limits, cold-start delays or database expiry. A sleeping/starting app may temporarily fail a check. Render also uses `/health` for its native readiness checks.

## Try the demo

1. In a private browser window, click **Enter demo** without entering a password. Sign in using a fictional staff account shown on the next page. Repeat on a second device. Add a fictional order; check New → Preparing → Ready → Handed over and the staff ready notice. Add extra items, acknowledge cancellation, and check cash/PromptPay simulation labels.
2. Verify live updates, menu images, a small fictional image upload, public menu and table QR URL. Hardware remains opt-in; do not connect the restaurant's production print agent.
3. Manually restart the new demo web service once if ready to lose its custom uploads. Confirm database orders/kitchen progress remain, original fixtures return and the temporary-storage notice remains visible.
4. Confirm UptimeRobot monitors the new URL and needs no credentials. No Hostinger checks or changes are part of this deployment.

## Stop or delete later

Suspend/delete only the two newly created demo resources in Render. Deleting the database destroys the fictional demo records. Verify their exact names/workspace first. Delete/pause the corresponding UptimeRobot monitor when the temporary URL is retired. No Hostinger cleanup is needed.

A future move to Hostinger should start from `HOSTING_READY.md` with independent configuration. This adapter does not promise to transfer temporary uploads or database records automatically.

## Local validation

```sh
npm run build
npm run test:unit
npm run test:frontend
npm run test:hosting
npm run test:render
npm run test:render:containers
npm run lint
python3 scripts/check-import.py
git diff --check
```

The container test requires local Docker Desktop/Engine, validates its Unix-socket context, creates randomly named disposable containers/network, uses a Render-style private database alias and no public DNS, and cleans only its own resources. It verifies startup, password-free entry and staff login, runtime-injected frontend configuration, restricted SQL privileges, kitchen progress, authenticated Socket.IO, an ephemeral restart, fixture restoration/custom-upload loss and failed database health. It does not deploy to Render or access the client VPS.

Validated locally on December 19, 2026: backend build and 46 unit tests; 193 frontend tests; frontend lint; 2 Render configuration/gateway tests; 5 existing hosting tests; the final Render image acceptance test under a 512 MB memory limit; and the existing hosted Compose acceptance test, including HTTPS proxying, reset and backup/restore. Import checks and whitespace checks passed. The Blueprint YAML parses, and its free plans, region, PostgreSQL version and deploy-trigger values were reviewed against Render's published schema. Actual Render provisioning, browser/device acceptance, UptimeRobot setup and physical hardware remain manual checks after deployment.

The recruiter-entry update additionally passes 4 Render configuration/gateway tests and the 5 existing hosting tests. These cover the password-free entrance, rejected cross-origin requests, signed cookies, logout, and the preserved default password gate. The updated local Render container acceptance test also checks that entering the public demo does not authenticate staff-only kitchen requests.

## Import/compatibility review

No source import is performed. The new adapter adds a Docker build, provider-specific target validation, gateway runtime configuration and disposable startup/test tooling. Existing migrations, schema, hardware protocols, Android identifiers, source/license/font notices and customer-independent product identity are preserved. The image includes the root license/provenance files. The original hosted Compose adapter remains distinct.

Fresh-demo seeding now recognizes the untouched `kitchenMode=PRINT` and `kitchenModeVersion=0` fields added by the kitchen migration. Non-default kitchen settings still count as a configured profile and refuse unowned replacement. This corrects an initial-seed compatibility issue rather than relaxing ownership or reset checks.
