# Jestin Villegas — Portfolio

Personal portfolio and resume of Jestin Villegas, web developer in Cebu City, Philippines.

Plain HTML, CSS and JavaScript — no build step and no dependencies to run the site.

- `index.html` — portfolio
- `resume.html` — resume (printable A4)
- `assets/Jestin-Villegas-Resume.pdf` — resume PDF
- `assets/Jestin-Villegas-Portfolio.pdf` — portfolio PDF (generated from `index.html`, do not edit)
- `tools/pdf` — layout and generator for the portfolio PDF
- `assets/css`, `assets/js`, `assets/img` — styles, interactions and images

## Updating the portfolio PDF

Edit `index.html` as usual. On every push to `main`, `.github/workflows/portfolio-pdf.yml` rebuilds
the PDF if the site changed and publishes it. To build it locally (Node 22+ and Chrome or Edge):

    node tools/pdf/build.mjs

- Text, images, links, colors and fonts are read from `index.html` and `assets/css/styles.css`.
- `tools/pdf/portfolio.css` controls the page design; content that doesn't fit moves to a new page.
- Add `data-pdf="skip"` to anything on the site that should not appear in the PDF.

## Updating the resume PDF

The phone number is kept off the public pages and is only added when exporting the PDF:

1. Open `resume.html#phone=<number with country code, digits only>` in Chrome or Edge.
2. Print → Save as PDF, margins **None**, background graphics **on**.
3. Save over `assets/Jestin-Villegas-Resume.pdf`.

Hosted with GitHub Pages. Any push to `main` updates the live site within a minute or two.
