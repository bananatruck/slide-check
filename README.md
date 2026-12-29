# Slide Check

Find the slides your students cannot read, before the lecture.

Slide Check is a web page that takes a lecture slide deck saved as PDF and lists, slide by slide, the reading barriers it puts up: text too small to read when projected or on a phone, low contrast, pictures with no text alternative, a reading order that scrambles for a screen reader, and slides whose words exist only as a picture.
Every finding shows the slide, a numbered box where the problem is with the measured value beside it, the same value in the finding, and how to fix it: the size or ratio to reach, which way to change the colours, or where alt text and reading order are set.
It also builds a plain text version of the deck, one heading per slide, that a screen reader handles well and that can be saved and read offline; it ends with a section for the deck's author that repeats each finding and how to fix it.

The PDF never leaves the browser tab: there is no server, no upload, no account and no analytics.
After the first visit the landing page, the app and both sample decks work with no network at all.
A deck of your own whose fonts need a character map (CMap, used mostly by Chinese, Japanese and Korean fonts) that no earlier deck needed while online may not open offline; character maps are saved the first time they are used, not up front, to keep the first visit small.

- Live site: https://bananatruck.github.io/slide-check/ (published by the Pages workflow in this repository). The site opens on a landing page whose hero runs the app on the sample deck with problems in your tab; the app itself is at https://bananatruck.github.io/slide-check/app/, and the privacy page is at https://bananatruck.github.io/slide-check/privacy/.
- Two made-up sample decks are built in, so it can be tried without a file of your own.

![The landing page: the headline "Find the slides your audience cannot read, before class", and below it the live light-table stage showing slide 1 of the sample deck with its 2.07:1 contrast finding](docs/landing.png)

![Slide 1 of the sample deck with problems: a box around a light grey title with a tag reading 2.07:1, and a box around a footer with a tag reading 12 pt, each repeated at the head of the finding that explains it](docs/slide-1-findings.png)

## Who it is for

- A teacher or teaching assistant checking a deck before class, so that a student with low vision is not the one who finds the problem.
- A student who has been handed a PDF deck and needs a version a screen reader can read, today, on their own device.

## What it measures

| Check | Measured from | Rule |
|---|---|---|
| Text too small | The size of every text line in the PDF's text layer, scaled to a standard 7.5 inch tall slide | Below the minimum in Settings (default 18 pt, a common rule of thumb for projected slides). A portrait page is judged as a printed handout instead: real size, at least 12 pt, the minimum in clear print guidance |
| Low contrast | The slide rendered in the browser; the text colour and the background colour behind each line are read from the pixels | WCAG 2 contrast ratio: at least 4.5:1, or 3:1 for large text (18 pt, or 14 pt bold) |
| Image with no text alternative | Every image drawn on the slide (the PDF operator list), checked against the PDF's structure tags | Needs `/Alt` text on its tag, or an Artifact mark that says it is decoration |
| Reading order out of place | The order a screen reader gets (the tag order, or the order text is written in the file when there are no tags) against where each line sits | A line read after a line below it in the same column |
| Text only in a picture | Slides with pictures and no readable text: no text layer at all, or only text marked as decoration | Any such slide |

The whole file is also checked for tags, a document language, a title, and whether any slide has a text layer at all or readable text that is not marked as decoration, so a scanned deck, or one whose text was exported as pictures or outlines, is reported as such rather than passed with no findings.

Where a finding has a value that is estimated rather than read exactly from the file (contrast), it carries an "Estimate" label and says why.

## What a PDF cannot tell, and what this tool does not do

- **Decoration.** Whether an untagged picture is decoration is something only its author knows. A tagged PDF can say so with an Artifact mark, and only then is it trusted.
- **Quality of alt text.** Alt text that exists is shown in full for a person to judge. It is not graded.
- **Words inside pictures.** There is no text recognition. A slide with no text layer and a picture is flagged; a picture of words on a slide that also has real text is not.
- **Contrast is an estimate.** It is measured on pixels rendered in the browser. Anti-aliasing, very thin fonts, gradients and photos all move the number. When no single colour covers half of a line's box (a picture or a gradient), or a second colour fills the whole height of the box across part of the line (a line that runs off a coloured banner), the line is read in pieces and the finding gives the lowest ratio found along it, marked "about". Very thin or light fonts can read lower than they are, because their strokes are only partly covered by whole pixels. Text hidden under another object, or invisible text (as in scanned slides with a hidden text layer), is measured against whatever is drawn on top, and lines where no text colour stands out, or with a size of zero, are listed in a note as not visible, and neither their size nor their contrast is judged.
- **Projected size depends on the room.** The size check uses one stated rule that the user can change.
- **Reading order.** The rule catches a line read after a line below it in the same column, such as a title read last. It does not judge the order of separate columns or of text boxes that sit side by side.
- **Hyphenated words in the text version.** A word split by a hyphen at the end of a line is joined again when the next line in the same column starts with a lower-case letter. A compound split at its own hyphen, such as "run-" and "off", loses its hyphen.
- **Repaired order in the text version.** The text version keeps the file's order except that a line above another line in the same column comes first. Slides where this changed the order are marked in the text version.
- It reports problems; it does not fix the PDF. Fixes belong in the original slides, then a fresh export.
- It reads PDF only. Export PowerPoint, Keynote or Google Slides decks to PDF first, with the option for accessibility tags turned on where there is one.

## Run it

Needs Node 22.18 or later (the scripts are TypeScript files run directly by Node, which needs type stripping on by default) and pnpm 10.

```sh
pnpm install
pnpm dev          # development server: landing page at http://localhost:5173/slide-check/, app at http://localhost:5173/slide-check/app/
pnpm test         # unit and extraction tests (Vitest)
pnpm lint         # ESLint with type information
pnpm typecheck
pnpm build        # static site in dist/, for a server at /slide-check/
pnpm e2e          # browser test of dist/ in headless Chromium
pnpm size         # size of dist/: the scripts, and what the first visit saves for offline use
```

The browser test needs a Chromium: set `CHROMIUM_PATH` to one, or run `pnpm exec playwright-core install chromium` first.
It checks the landing page (its hero runs the app on the sample deck and shows the 2.07:1 finding with its fix, the walkthrough pauses, it is a still under reduced motion, including reduced motion turned on while the walkthrough runs, it says so in its caption and stops saying it is checking when the sample cannot be checked, "Open the app" reaches the app in one click, and axe-core in light and dark at 1440 and 390 pixels wide), then, in the app, the planted findings from real rendered pixels, that a minimum text size outside the 8 to 60 pt the setting allows is brought into range and said, and that one changed during a check applies to it without an early "Done.", keyboard-only use (including that focus stays put when a file cannot be read), that a file the browser cannot read from the device is named with what to do, that each finding's number is read out, axe-core in light and dark colour schemes, the 390 pixel layout, that every finding says how to fix it and the download carries the same advice, the text version download and its axe-core result, that a file dropped during a check is named rather than lost, that no request goes to another origin, and that the app works offline after a first visit to it, and the landing page and the app after a first visit to the landing page alone.

`pnpm samples` rewrites the two sample decks in `public/samples/` from `scripts/lib/decks.ts`; a test fails if the committed files differ from what the generator writes, comparing compressed pictures by their decompressed content, since zlib builds can compress the same pixels to different bytes.
`scripts/make-chromium-fixture.ts` writes `tests/fixtures/chromium-slides.pdf`, a tagged PDF printed by Chromium from made-up HTML slides, so the extractor is also tested against a real PDF producer with embedded subset fonts.
`scripts/demo/capture.ts` records the screenshots and the captioned demo video from the production build.

## How it works

1. `src/extract.ts` reads each page with pdf.js: the text layer (with marked content ids), the structure tree, and the operator list. It groups text into lines with their box, size, weight and the position a screen reader reads them in, and lists every image with the transform it is drawn under and the tag around it.
2. `src/render.ts` renders the page to a canvas at about 2000 pixels on its long side. For each line, `src/contrast.ts` groups the pixels in the middle half of its box by colour (the top and bottom quarters, where an underline, a rule or the next line can sit, are left out); the most common colour is the background, and among the other common colours the one with the highest contrast to it is the text colour, which is the solid core of the glyphs rather than their blended edges. When one exact colour covers half the box it is the background, so light text only a level or two from it still counts as ink. When no colour covers half the box, or the colour taken for the text fills the whole height of the box across a stretch at least one band height wide (a second background, not a glyph), the same is done in pieces about two band heights wide, the text colour is the one most pieces agree on, and the lowest ratio of any piece is reported. The ratio is the WCAG 2 formula.
3. `src/checks.ts` turns those measurements into findings, each with its measured value and how to fix it, and `src/deck.ts` adds the file-level ones.
4. `src/companion.ts` builds the text version as HTML (headings, paragraphs, lists, pictures with their alt text) and as plain text, escaping everything taken from the PDF, with the findings and their fixes in a closing section for the author.
5. `scripts/vite-offline.ts` serves pdf.js's fonts, colour profile, CMaps and WebAssembly decoders from the site itself, and writes a service worker that saves the app and both samples for offline use. The page itself comes from the network when it answers within 4 seconds, and from the saved copy when offline or when the network hangs. CMaps, which only some fonts need, are saved the first time they are used.

Standard PDF fonts are rendered from the fonts shipped with pdf.js rather than system fonts, so the pixels measured are the same on every machine.

The page follows what it checks: native controls with labels, a skip link, visible focus, a polite status line for progress, focus moved to the results when they are ready, light and dark colour schemes with text at 7:1 or more (WCAG AAA, checked by a unit test), one accent colour that always comes with a second cue (a box, a tag with words, a bar with a mark), no motion in the app, and a single-column layout at phone width.
The landing page has one moving part, a replay of the check of the sample deck that ran when the page opened, with a "Pause the walkthrough" control; under reduced motion it is a still, and turning reduced motion on with the page open stops the replay on its result.
The accent is calibrated optical teal `#085263` in the light scheme (`#ffffff` text on it reaches 8.76:1) and `#6ad1e6` in the dark scheme (`#0b1214` text on it reaches 10.69:1). Accent ink is `#064756` in light and `#80d9eb` in dark, and the marks drawn on the slide pictures are `#064756` with white text (10.28:1).
It is set in DM Sans for UI, headings, and body text and JetBrains Mono for measured values, all served from the site itself.
It has been checked with axe-core and keyboard-only use in headless Chromium. It has not been tried with a real screen reader yet.

## Size, for slow connections and old phones

Measured with `pnpm build && pnpm size`:
at the time of writing, the shared analysis script is 475.4 kB (143.2 kB gzipped), the app script is 7.3 kB (3.0 kB gzipped), the landing script is 5.4 kB (2.4 kB gzipped), the privacy script is 0.5 kB (0.3 kB gzipped), the shared theme and view style sheets are 3.5 kB and 7.4 kB (1.4 kB and 2.0 kB gzipped), the landing style sheet is 10.2 kB (2.6 kB gzipped), the summits footer style sheet is 92.1 kB (66.8 kB gzipped), the three bundled font files are 50.4 kB, the pdf.js worker is 1271.9 kB (378.4 kB gzipped), and the first visit saves 46 files, 3226.4 kB, for offline use (1376.4 kB if every file is sent gzipped).
The service worker saves all of it, with the pages' own typefaces, pdf.js's fonts and decoders, and both sample decks, during the first visit; character maps are left out until a deck needs them, and crawler/social files (`robots.txt`, `sitemap.xml`, `og-image.png`) are skipped.

## Status

Working browser app; the app itself uses no AI model and runs locally on pdf.js.
Test counts are in the latest CI run; at the time of writing, `pnpm test` runs 130 tests in 13 files and `pnpm e2e` runs 35 browser checks, all passing.
Not yet tried on real lecture decks exported from PowerPoint, Keynote or Google Slides; the samples are synthetic and the third test file is printed by Chromium.

## What still needs work

Known gaps in the code, each found by reading or testing it, not yet fixed:

- **Work on the main thread.** pdf.js parses the file in its worker, but drawing each slide onto a canvas, reading its pixels and grouping the colours behind each line run on the page's main thread, one slide at a time. It has not been timed on an old phone.
- **Very large files.** A deck is read into memory whole before it is checked, so files over 200 MB are turned away with a message before they are read. How large a deck a given phone can check below that limit has not been measured.
- **Pages that are not slides.** A portrait page is judged as a printed handout, at its real size against 12 pt. A landscape page that is really a document, not a slide, is still judged as a slide.
- **Vertical text with its own glyph placement.** A vertical run is boxed as a column centred on the pen, the PDF default; a font that sets its own vertical metrics (/W2 or /DW2) may be boxed a little off.
- **Offline character maps.** See the size section: a deck needing a character map that was never used online may not open offline.
- **Real decks and real screen readers.** See Status.

## Third-party software and licences

Shipped in the site:

| Part | Licence |
|---|---|
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist` 6.5.438) | Apache-2.0 |
| DM Sans 400 and 700, Latin (`@fontsource/dm-sans` 5.3.0) | SIL Open Font License 1.1, `assets/LICENSE-dm-sans.txt` |
| JetBrains Mono 600, Latin (`@fontsource/jetbrains-mono` 5.3.0) | SIL Open Font License 1.1, `assets/LICENSE-jetbrains-mono.txt` |
| Liberation Sans fonts, shipped with pdf.js | Liberation font licence (GPLv2 with font exception), `pdfjs/standard_fonts/LICENSE_LIBERATION` |
| Foxit fonts from PDFium, shipped with pdf.js | BSD-3-Clause style, `pdfjs/standard_fonts/LICENSE_FOXIT` |
| Adobe CMaps, shipped with pdf.js | BSD-3-Clause style, `pdfjs/cmaps/LICENSE` |
| CMYK colour profile, shipped with pdf.js | CC0-1.0, `pdfjs/iccs/LICENSE` |
| OpenJPEG, JBIG2 and qcms decoders compiled to WebAssembly, shipped with pdf.js | BSD-2-Clause, BSD-3-Clause style with Apache-2.0, and MIT; licence files in `pdfjs/wasm/` |

The licence files are copied next to the files they cover in the built site.

Used only to build and test: Vite (MIT), Vitest (MIT), TypeScript (Apache-2.0), ESLint and `@eslint/js` (MIT), typescript-eslint (MIT), globals (MIT), `@types/node` (MIT), playwright-core (Apache-2.0), axe-core (MPL-2.0).

## Licence

MIT, see [LICENSE](LICENSE).
