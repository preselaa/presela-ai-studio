# Presela AI Studio

## Open frontend preview (no login)

The `docs/` directory is a standalone static preview. To publish it with GitHub Pages, open this repository's **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/docs**, then Save. Once GitHub completes deployment, open https://preselaa.github.io/presela-ai-studio/.

The preview intentionally opens directly into the studio. Image, video and audio selection, local media playback, generation settings, cost estimates, saved prompts and generation drafts work without a backend. Media stays in the browser; prompts and metadata drafts use local storage. No paid requests, external uploads, or live AI results are produced in this mode. The optional sign-in design can be previewed from the sidebar. The original protected Node backend and app remain in the repository. A future Supabase Auth + Edge Functions implementation will replace the backend before paid generation is enabled on Pages.

## Original protected Node application

# Presela AI Studio

A private-access, single-owner web application for Kie.AI Seedance 2.5 Flash and Standard. Responsive desktop/mobile interface, model selection, 480p/720p, audio, reference uploads, cost preview and explicit payment confirmation, up to five variations per batch, task polling, result playback/download links, balance, and saved prompts.

## Start locally

Requires Node.js 22+ (no third-party packages).

1. Copy .env.example to .env (Windows PowerShell: `Copy-Item .env.example .env`).
2. Open .env locally and set STUDIO_USER, a unique STUDIO_PASSWORD (14+ characters, ideally randomly generated), and KIE_API_KEY from https://kie.ai/api-key. Do not share this file or commit it.
3. Run `npm run dev`.
4. Go to http://localhost:3000 and sign in. For localhost-only access set HOST=127.0.0.1 in .env.
5. Run `npm test` for the local security/route smoke tests.

## Host the application

GitHub stores the code only; GitHub Pages is static and **cannot run this backend**. Deploy this repository as a Node web service to a host that supports persistent disk (or your own HTTPS server). Use Node 22 or newer, start command `npm start`, and set these environment variables through the host's secret settings:

- NODE_ENV=production
- APP_ORIGIN=https://your-exact-studio-domain (no trailing path; must match the browser)
- STUDIO_USER and STUDIO_PASSWORD (private deployment secrets; never put either password or key in GitHub)
- KIE_API_KEY (private deployment secret)
- DATA_DIR=/path/to/persistent/disk (ensure directory is writable by the service)
- PORT supplied by the host

Use a single server instance with HTTPS, persistent storage, and private access. A reverse proxy may terminate TLS; the app issues Secure cookies whenever APP_ORIGIN uses HTTPS. The service requires the password to start and refuses production without HTTPS. It uses scrypt, random server-side session tokens, HttpOnly/SameSite=Strict cookies, exact-origin checks on mutations, request limits, security headers, and login throttling. Sessions expire after 8 hours or restart. For Internet exposure, add host-level rate limiting or an access gateway with MFA. This is not a multi-user or audited enterprise identity service.

## Costs and media

Rates are estimates in USD at Kie's published base credit conversion ($0.005/credit): Flash 480p $0.0925/s, 720p $0.205/s; Standard 480p $0.14/s, 720p $0.315/s. Video references add billed duration at the lower reference-video rates. Actual billing is determined by Kie; discounts, rounding and provider changes can alter charges. Provider-reported credits are shown where returned. No request is made until the generation confirmation is accepted. Uploads are sent to Kie's file service, and are limited here to 10 MB per file. The reference video duration estimate is measured in the browser and should not be treated as a billing cap. Images/audio do not add billed seconds. References may expire after roughly 24 hours; reupload if needed. 

History and saved prompts are stored in the server's data/studio.json file, not GitHub. Keep the disk private and back it up. Result links point to Kie, whose files may expire after 14 days; download important videos promptly. The app polls while open and resumes polling existing tasks on return. In uncertain submit failures, don't retry until you've checked https://kie.ai/logs to avoid duplicate billing. This version uses Kie only; additional providers can be integrated later.

References:
- https://docs.kie.ai/market/bytedance/seedance-2-5-flash
- https://docs.kie.ai/market/bytedance/seedance-2-5
- https://docs.kie.ai/market/common/get-task-detail
- https://docs.kie.ai/file-upload-api/upload-file-stream
- https://kie.ai/pricing

No live paid generation is required to install the code; test first using a small credit balance.
