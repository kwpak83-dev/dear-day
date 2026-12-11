# Gallery checks

These tests use a local PostgreSQL WASM engine and mock Storage; they never connect to a real Supabase project.

From the project root:

```powershell
pnpm --dir tests/gallery install
pnpm --dir tests/gallery test
```

On Windows, the equivalent isolated install is `npm.cmd install --prefix tests/gallery --no-package-lock` followed by `npm.cmd --prefix tests/gallery test`. The server fixture resolves the retention module through a file URL so Korean profile paths work.

For the additional thumbnail and reupload tests, use the gallery package's PGlite and a local PostgreSQL image when native `initdb` cannot handle the profile path. The thumbnail container uses a private Unix socket with no network or host DB mount. The native path still uses `TEST_POSTGRES_BIN` when no image is specified.

```powershell
$env:TEST_PGLITE_MODULE=(Resolve-Path 'tests/gallery/node_modules/@electric-sql/pglite/dist/index.js').Path
$env:TEST_POSTGRES_IMAGE='public.ecr.aws/supabase/postgres:17.6.1.166'
node --test tests/gallery-thumbnail-sql.test.mjs tests/gallery-reupload.test.mjs
```

The browser test expects Microsoft Edge and a Next development server on port 4318 with these **test-only** variables. Run this server in a separate terminal, not against real credentials:

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:4319'
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='test-key'
$env:SUPABASE_SERVICE_ROLE_KEY='test-service-key'
pnpm dev -p 4318
```

Then run `pnpm --dir tests/gallery test:browser`. The test starts its own mock Supabase endpoint on port 4319, intercepts gallery mutations, and exercises the actual editor/public components in a mobile browser. Screenshots are written to `tests/gallery/screenshots/`. Use a fresh terminal after testing to avoid retaining the test environment variables.

The SQL check runs the real migrations, excluding only the initial `pgcrypto` extension declaration (the test engine already provides `gen_random_uuid`), and stubs the Supabase auth schema/roles. It does not replace deployment verification on hosted Supabase.
