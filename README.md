# Can Kuvelet — Portfolio

Live website: https://kuvelet.github.io/portfolio/

A static portfolio hosted on GitHub Pages. The profile and introduction lead into [Talk to me](https://kuvelet.github.io/portfolio/#talk) and the [project gallery](https://kuvelet.github.io/portfolio/#work). No framework, dependency installation, or build command is required.

## Talk to me

The default assistant runs in the visitor’s browser. It matches English questions to the profile, project titles, descriptions, tools and public case studies. It can use the previous answer to handle follow-ups like “What tools does it use?” It links to the projects it found and offers a direct email link. Chat messages stay in page memory until the visitor clears the chat or reloads the page.

The assistant reads the current profile and `projects.json`. Adding a project makes it searchable without training a model. For richer answers, optionally add a `details` string to the same project entry. Describe the problem, your contribution and the observed outcome in two or three sentences. This field is public. It takes precedence over the title-based summaries in [project-details.json](assets/data/project-details.json). Those summaries come from the [app case study](az-nya/), [scraping overview](scraping/), [walkthrough](walkthrough/) and linked public project READMEs.

For a local preview, run `node server/preview.mjs` with Node 22.12+ and open [the preview](http://127.0.0.1:8080/). Leave `OPENAI_API_KEY` unset for local answers. Run `node --test` to check the search and the optional API with simulated responses.

### First-person AI answers and automatic project updates

[Set up the chat in Cloudflare](CHAT-SETUP.md) to enable first-person answers with the [OpenAI Responses API](https://developers.openai.com/api/docs/quickstart). GitHub Pages stays in place. The chat labels AI replies and switches to labeled browser search if the service is offline or reaches its limit. Leave `data-endpoint=""` in `index.html` for browser-only answers.

The Worker reads the published bio, [professional background](assets/data/profile.json), gallery and curated details with a ten-minute cache setting. When configured, its scheduled job checks the gallery every ten minutes. Each run handles one linked public Kuvelet repository, prioritizing new entries. The job rechecks existing repositories after 24 hours and skips AI summarization if the default branch commit is unchanged. A link to a case study can include a separate optional `repositoryUrl` for this purpose. Repositories that are not in the gallery are excluded.

The job checks public visibility, reads up to five files (18,000 characters total) and sends filtered excerpts to OpenAI. It never executes repository code. A D1 database stores the generated summary, source paths, revision and refresh timestamps. It also stores two daily counters. Unavailable repositories lose their automatic notes when detected. Transient failures retry after two hours and cached notes expire after 48 hours. Removing a gallery entry excludes it from new answers when the gallery cache refreshes. Curated notes are maintained separately.

The Worker sends the question, up to three recent exchanges, public portfolio facts and up to four relevant repository summaries to OpenAI with `store: false`. It does not save chat transcripts. See [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data) for provider retention details. Project links come from the gallery. To test AI locally, set `OPENAI_API_KEY` in the preview process environment. Local preview uses the gallery and manual notes, without scheduled imports or the deployed daily counters.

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

Use the loopback preview above to serve the public files and load `projects.json` locally.

Older site designs remain in Git history. Original Strata template assets and license files are retained; the current page uses its own layout and styles.
