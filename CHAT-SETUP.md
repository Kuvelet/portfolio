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
