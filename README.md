# Can Kuvelet — Portfolio

Live website: https://kuvelet.github.io/portfolio/

A static portfolio hosted on GitHub Pages. The current design places the profile and introduction above the project gallery on both desktop and mobile. Catalog AI Agent leads the gallery, followed by Parts Catalog Gap Detection System, Parts Inquiry App, ACES Differential Automation, Parts Catalog Export Automation, QDB Mapping Automation, Catalog Impact Reporting, Multi-Site Product & Price Scraping, and the nine existing projects. No framework, dependency installation, or build command is required.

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

The [Parts Catalog Export Automation](https://github.com/Kuvelet/ACES-XML-Export-Automation) cover replays selected rows and log lines from a saved run, followed by the project's email table rendered with those results. Identifiers are replaced, load dates are shown by year and pauses are shortened. Creating the cover did not submit any exports or send email.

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
