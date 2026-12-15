# Turn on the portfolio assistant

The website stays on GitHub Pages. Cloudflare runs the small service that calls OpenAI. No domain changes, terminal commands or local software are needed.

## 1. Create the Worker

1. Sign in to [Cloudflare](https://dash.cloudflare.com/) or [create a free account](https://dash.cloudflare.com/sign-up). Verify your email if prompted. You can skip adding a domain.
2. Go to **Workers & Pages** and choose **Create application**. Choose **GitHub** to [import an existing repository](https://developers.cloudflare.com/workers/ci-cd/builds/). If asked for GitHub permissions, select only **Kuvelet/portfolio**.
3. Choose **Kuvelet/portfolio**. Use the following settings. If asked to choose a workers.dev subdomain, pick an available name.

| Field | Value |
| --- | --- |
| Worker or project name | `kuvelet-portfolio-chat` |
| Production branch | `main` |
| Root directory | Repository root |
| Build command | Leave blank |
| Deploy command | `npx wrangler deploy` |

4. Select **Save and Deploy**. Cloudflare reads [wrangler.jsonc](wrangler.jsonc) for the schedule, rate limits and [automatic D1 database setup](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning). Wait for deployment to succeed.

## 2. Put the API key in Cloudflare

Use a dedicated [OpenAI project key](https://platform.openai.com/api-keys) with API billing enabled. Keep it out of GitHub, the website source, chat, screenshots and build settings.

1. Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) and select **kuvelet-portfolio-chat**. This opens the Worker's **Overview**. The **Visit** link shows its public address.
2. Open the Worker's **Settings** tab. Under **Variables and secrets**, choose **Add variable**.
3. Select **Production**, check **Secret** and enter `OPENAI_API_KEY` in **Key**. Paste the OpenAI key only into **Value**.
4. Select **Add variable and deploy**. See the [Cloudflare secret instructions](https://developers.cloudflare.com/workers/configuration/secrets/#via-the-dashboard).

The model is set to `gpt-5.4-mini` in [server/model.mjs](server/model.mjs). You don't need to enter a model in Cloudflare.

The original deployment uses an encrypted secret named `OPENAI_MODEL` for its key. The Worker recognizes that name for compatibility. Keep the binding encrypted. If you rotate the key, add the replacement as `OPENAI_API_KEY`, verify that chat works, then remove the older secret. The new name takes priority.

Saving the key allows the scheduled job to start using OpenAI. Only public Kuvelet repositories linked in the gallery are eligible. The Worker allows up to **50 chat requests and 20 automatic summary requests per UTC day**. Failed attempts can count. These are request limits, not dollar limits. Monitor the [API usage dashboard](https://platform.openai.com/usage).

## 3. Verify the connection

The portfolio already points to the production Worker. Open the [health check](https://kuvelet-portfolio-chat.cankuvelet.workers.dev/health). A response of `{"configured":true}` means the required settings are present. It does not test billing or the key. The bare address can return 404.

Open [Talk to me](https://kuvelet.github.io/portfolio/#talk) and ask “How did you handle follow-up questions in the Catalog AI Agent?” Check that the answer is in first person and shows the right project. The fallback notice means portfolio search answered instead.

If the Worker address changes, update `data-endpoint` in [index.html](index.html) to the new public address followed by `/chat` and commit to `main`.

## Keeping it up to date

Add a project to [projects.json](projects.json) as usual. Its gallery information becomes available after publication and cache refresh. The Worker checks for new public GitHub links every ten minutes, one repository per run. The initial 16 linked repositories can take about three hours to process. README, selected code, documentation and test changes are checked again daily. Case studies without a GitHub link use the descriptions and [curated summaries](assets/data/project-details.json). You can supply an optional `repositoryUrl` on the same project to include a public repository.

If the GitHub API is temporarily unavailable, the Worker checks the public repository page for the same owner, repository, visibility and default branch. It can use a README from that exact commit, then add technical detail when the full check works again. Failed imports are eligible for retry after two hours.

To stop all OpenAI calls, remove both key secrets (`OPENAI_API_KEY` and `OPENAI_MODEL`, if present) from the Worker and deploy. To restore browser-only mode, also clear `data-endpoint` in the portfolio. Clearing the website setting alone leaves scheduled imports running.

## Individual conversation emails

Delivery stays off until the Worker has a valid `TRANSCRIPT_KEY_HASH` secret. To configure it, create a private standalone project in [Google Apps Script](https://script.google.com/home). Copy [PortfolioMail.gs](tools/PortfolioMail.gs) into the editor and check the destination address and Worker URL. Keep the project private. It needs no web app deployment.

1. Run `install` once. Authorize sending email, connecting to the Worker and running on a timer. The script creates one trigger and prints a SHA-256 fingerprint in the execution log. Rerunning it shows the same fingerprint.
2. In the Worker's production settings, add the fingerprint alone as the secret `TRANSCRIPT_KEY_HASH` and deploy. The actual key stays in the script's user properties.
3. Run `deliverMail` in Apps Script to verify the connection. The log reports a count. A new conversation becomes eligible after 15 minutes of inactivity. The trigger checks once per minute.

Only completed AI exchanges are queued. Local fallback replies and unsent drafts are excluded. A page reload or **Clear chat** starts a new conversation. Clearing the display does not withdraw submitted turns. Messages may contain personal details visitors choose to type. Delivery removes the queued copy, and an interrupted delivery retries for up to 24 hours after the last turn. Gmail retains delivered emails.

Each email starts with the time in New York, elapsed time from the first question to the last AI answer, and the total number of questions and answers. The 15-minute wait is excluded. Projects come from verified gallery links and titles mentioned in the chat. The summary uses the first exchange for approximate city, region and country, device type, browser, operating system, primary browser language and referring site when available. These are estimates. A missing referral can mean the browser withheld it.

Below the transcript, the email includes details that arrived with the first successful chat request. These can include the connecting IP address, network operator and ASN, Cloudflare location estimates (coordinates, postal and region codes, time zone), and connection measurements. The network operator may be an ISP, VPN or mobile carrier. IP estimates can be far from the person’s location. The browser never requests GPS access.

The browser section includes the user agent, language preferences and any device or version hints already sent. The connection section includes HTTP and TLS details, handshake fingerprints and bot information where available. These can be shared by many devices. No browser probes, persistent identifiers or identity lookups are used. Names, employers and contact details visitors type remain in the transcript.

The Worker selects the fields in [connection.mjs](server/connection.mjs) explicitly. The email includes no cookie or authorization headers, client certificates, forwarded IP chains, referral paths, or query strings. The AI receives the chat and portfolio information separately from the visit details. The new fields follow the same queue deletion schedule as the conversation. Gmail retains the IP address and other supplied details with the transcript.

When updating an existing installation, replace the private script source with the current [PortfolioMail.gs](tools/PortfolioMail.gs) and save. The same trigger and key continue to work. Older queued transcripts can still be delivered without summaries.

To switch off collection and delivery, remove the Worker secret, deploy and delete the `deliverMail` trigger in Apps Script. The scheduled cleanup continues to remove expired queue entries.
