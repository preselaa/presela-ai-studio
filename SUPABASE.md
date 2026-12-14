# Presela AI Studio — Supabase integration

The public Pages frontend opens in guest mode. Guest drafts and prompts stay on the device; no paid API requests are made. Signed-in approved users can save private prompts, upload reference files for generation, and track paid tasks. The project database is managed separately from this repository.

## Activation
1. In Supabase Authentication > Users, create an email/password user with the approved studio email; verify the address. The owner allowlist is configured in the database, not in public source code. Only approved verified users can invoke the studio API.
2. In Supabase Edge Functions > Secrets, add `KIE_API_KEY` with your Kie.AI key. Never place the key in this repository, browser code, or screenshots.
3. Open the published site and sign in via the workspace account button. The connection status indicates when the secret is configured. Confirm a small test generation to check your provider account, pricing, and output.
4. Check credits, status, and history. If a submission is uncertain, check Kie logs rather than submitting it again.

The six tables and private `studio-media` bucket are described in `supabase/schema.sql`. The deployed JWT-protected function lives at `supabase/functions/studio-api/index.ts`. The browser uses only the Supabase publishable key; all protected database, storage and Kie actions run server-side.

Each approved member starts with a $25/day estimated reservation budget and a maximum of 20 unresolved jobs. This is an app-side guardrail, not a guaranteed provider spending cap. Uploaded metadata is client-derived; the reservation uses a conservative full video reference duration. Actual charges and pricing may differ. Provider result URLs may expire; permanent output archival is not yet implemented. The guest login gate remains disabled.
