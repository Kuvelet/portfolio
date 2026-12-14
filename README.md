# Can Kuvelet — Portfolio

Live website: https://kuvelet.github.io/portfolio/

A static portfolio hosted on GitHub Pages. The profile and introduction lead into [Talk to me](https://kuvelet.github.io/portfolio/#talk) and the [project gallery](https://kuvelet.github.io/portfolio/#work). No framework, dependency installation, or build command is required.

## Talk to me

The default assistant runs in the visitor’s browser. It matches English questions to the profile, project titles, descriptions, tools and public case studies. It can use the previous answer to handle follow-ups like “What tools does it use?” It links to the projects it found and offers a direct email link. Chat messages stay in page memory until the visitor clears the chat or reloads the page.

The assistant reads the current profile and `projects.json`. Adding a project makes it searchable without training a model. For richer answers, edit [project-details.json](assets/data/project-details.json). The keys are exact project titles. These short summaries come from the [app case study](az-nya/), [scraping overview](scraping/), [walkthrough](walkthrough/) and linked public project READMEs. Update them when the underlying results change. Keep confidential information out of every file in this public repository.

For a local preview, run `node server/preview.mjs` with Node 22.12+ and open [the preview](http://127.0.0.1:8080/). Leave `OPENAI_API_KEY` unset for local answers. Run `node --test` to check the search and the optional API with simulated responses.

### Optional OpenAI answers

GitHub Pages serves static files. A separate Cloudflare Worker can call the [OpenAI Responses API](https://developers.openai.com/api/docs/quickstart) with the public profile and projects as context. No model training or file uploads are needed. Leave `data-endpoint=""` in `index.html` for browser-only answers.

1. To try the AI locally, set `OPENAI_API_KEY` in the environment of the preview process and restart it. Use a dedicated API project with billing enabled. Keep the key out of the repository, page source and browser.
2. For public use, review [Cloudflare’s rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) and set up API usage monitoring. The defaults are 8 requests per visitor IP and 30 total per minute per Cloudflare location. These limits are approximate. A public endpoint can incur charges even with origin checks.
3. With the Cloudflare CLI authenticated, run `npx wrangler deploy` from the repository root. Then run `npx wrangler secret put OPENAI_API_KEY` and enter the key at its private prompt. See [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).
4. Set the chat section’s `data-endpoint` to the deployed HTTPS Worker URL with `/chat` appended. Publish that one change to Pages. Clear the attribute to switch back to local answers. To stop API traffic entirely, also disable the Worker or remove its secret.

When enabled, the Worker fetches the published site with a ten-minute cache setting. It sends the question, up to three recent exchanges and public portfolio facts to OpenAI with `store: false`. The Worker does not log message text. See [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data) for service retention details. On a timeout or error, the visitor sees a local answer and a notice. Project links always come from the gallery.

## Add a project

1. Publish the project repository and its README on GitHub.
2. Upload its preview image to `images/` in this portfolio repository.
3. Edit `projects.json` and add an object like the example below. Put it first to display it at the top of the portfolio.
4. Commit the image and project entry to `main`. GitHub Pages publishes the update automatically. The project count adjusts automatically.

```json
{
  "title": "Short project title",
  "category": "Workflow automation",
  "description": "What you built and the business problem it solves, in one or two sentences.",
  "tags": ["Python", "SQL Server"],
  "image": "images/project-preview.webp",
  "imageAlt": "A brief description of the preview image",
  "url": "https://github.com/Kuvelet/your-project-repository"
}
```

Separate objects with commas; don't add a trailing comma after the last object. Use two or three short tags. Landscape images near a 16:10 aspect ratio work best. Image paths are case-sensitive on GitHub Pages. Use a screenshot, diagram, or clearly illustrative image appropriate to the project.

Adding a repository to GitHub does not automatically add it to this website: the entry in `projects.json` controls what appears here.

The [ACES XML Export Automation](https://github.com/Kuvelet/ACES-XML-Export-Automation) cover is an original browser screenshot from August 3, 2026. The automation captured the export form when a dropdown timed out. Solid masks cover company identifiers, contact details and catalog records.

The Catalog Impact Reporting cover loops the actual app and email-report screenshots with the same plain video presentation as Parts Inquiry. A still image is shown for reduced-motion preferences; a GIF version is also available in `images/qdb-preview.gif`.

The QDB Mapping Automation cover, `images/qdb-mapping-source.jpg`, is a screenshot of the actual published `singleparameterauto.py` source in GitHub. It shows the Save action, loading wait, and per-row outcome logging; no mapping script was run to capture it. The full screenshot fits inside the gallery’s shared dimensions, borders, and hover styling. The earlier workflow SVG is retained as an unused asset.

The scraping cover, `images/scraping-workspace.jpg`, shows the actual JupyterLab interface with RockAuto source and saved results from the December 10, 2026 small-batch test. That test returned 12 listings. RockAuto represents one of the five scraper projects; no new scraping was performed to capture the cover, and the interface is not a synthetic mockup.

## Edit the website

- `index.html`: profile, introduction, and contact links.
- `az-nya/index.html` and `assets/css/az-nya.css`: AZ NYA app case study with real UI screenshots and fictional sample data.
- `scraping/index.html` and `assets/css/scraping.css`: a concise project overview with five scraper descriptions, implementation details, and sample output. The page and gallery use the real JupyterLab screenshot described above; the earlier `images/product-pricing-cover.svg` diagram is retained as an unused asset.
- `projects.json`: project titles, descriptions, tags, images, links, and display order.
- `assets/css/portfolio.css`: visual design and responsive layouts.
- `assets/js/portfolio.js`: project gallery rendering and error handling.

To preview locally, run `python -m http.server 8080` in the repository and open http://localhost:8080/. Use an HTTP server rather than opening the HTML file directly, so the browser can load `projects.json`.

Older site designs remain in Git history. Original Strata template assets and license files are retained; the current page uses its own layout and styles.
