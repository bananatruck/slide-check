# Slide Check - specification

## Idea in one sentence

Drop a lecture slide deck saved as PDF into a web page and get, for every slide, the reading barriers it puts up, each with its measured value, plus a plain-text version of the deck that a screen reader reads well, all without the file ever leaving the browser.

## Who it is for

- A teacher or teaching assistant who wants to find the slides some students cannot read before the lecture, not after.
- A student with low vision or who uses a screen reader, who has been given a PDF deck and wants a version they can actually read, today, on their own device.

## The barriers it measures

Every finding is computed from the file and shown with the slide thumbnail, a numbered box on the thumbnail where the finding has a position, with the measured value in a tag beside it, and the measured value in the finding.
Nothing is guessed.
Where a value is an estimate, the finding says so and says why.
Every finding also says how to fix it, in plain words, with the number to reach where there is one.

| Check | What is measured | Rule used | Source of the number |
|---|---|---|---|
| Small text | Height of each text run, scaled to a standard 7.5 inch tall slide | Below the minimum size the user sets (default 18 pt); a portrait page is a printed handout, judged at its real size against 12 pt | The PDF text layer (pdf.js `getTextContent`) |
| Low contrast | Contrast ratio between the text colour and the background colour behind it | WCAG 2 contrast ratio formula; below 4.5:1, or 3:1 for large text | Pixels of the slide rendered in the browser (an estimate, see limits) |
| Image with no text alternative | Images drawn on the slide that are not inside a tagged Figure with `/Alt` text and not marked as decoration | Every drawn image needs a text alternative or an Artifact mark | The PDF operator list and structure tree |
| Scrambled reading order | Pairs of text lines where the lower line, in the same column, is read before the upper one | Any such pair | The order a screen reader gets (the tag order when the PDF is tagged, the content stream order when it is not) compared with positions on the slide |
| Text only in pictures | A slide with images and no readable text: no text layer at all, or only text marked as decoration | Any such slide | The text layer and the operator list |

Deck-level facts, reported once: whether the PDF is tagged, whether it declares a document language, whether it has a title, and the page count.

## What a PDF cannot tell us, said in the UI and the README

- Whether an untagged image is decorative: only the author knows; tagged PDFs can mark decoration as an Artifact, and only then do we trust it.
- Whether alt text is good: we show it, we do not grade it.
- Words inside a picture: there is no OCR, so a slide that has some real text and also a picture of words is not caught.
- Contrast is estimated from rendered pixels: anti-aliasing, thin fonts, gradients and photos behind text all move the number; a busy background is labelled as such.
- Projected size depends on the room; the size check uses one stated rule of thumb that the user can change.

## User flow

1. Open the page. It explains in two sentences what it does and that the file is not uploaded.
2. Choose a PDF with the file picker (or drop it on the page), or press one of the two sample buttons.
3. A status line announces progress slide by slide.
4. The summary shows deck-level facts and the count of findings per check.
5. Each slide is a section with its heading, its thumbnail with numbered boxes, and its numbered findings with measured values.
   A filter shows only the slides with findings.
6. The text version panel previews the companion document and offers two downloads: an HTML file with one heading per slide, and a plain text file.
7. After the first visit the page works offline.

## Out of scope

- Fixing the PDF. The tool reports; the author fixes the source slides.
- PowerPoint, Keynote or Google Slides files. Export to PDF first.
- OCR, language models, or any server.
- Grading the quality of alt text.
- Checks that need the original slide software (slide titles as layout placeholders, speaker notes).

## Test plan

- Unit tests (Vitest, Node): the WCAG contrast formula against known pairs; the pixel colour estimator on synthetic pixel arrays (solid text, anti-aliased text, busy background); size scaling; the reading order rule on hand-made line sets, including a two-column slide that must not be flagged; the companion document builder, including HTML escaping; the sample PDF writer.
- Extraction tests (Vitest, Node, pdf.js legacy build): both sample decks are analysed and every planted problem is found on the right slide, and the accessible deck has no findings.
- Browser test (headless Chromium through playwright-core): the production build loads, the problem sample gives the expected contrast findings from real rendered pixels, keyboard-only use reaches every control, axe-core reports no violations, the page works offline after the first load, and nothing is fetched from another origin.
- CI runs lint, type-check, unit tests and the build on every push.

## Demo script

1. Open the page and point out the privacy line.
2. Load the sample deck with problems; read the summary.
3. Walk two slides: low contrast with the measured ratio and colours, and the scrambled reading order with the order a screen reader gets.
4. Show the slide that is only a picture of words.
5. Open the text version and download it.
6. Load the accessible sample deck and show it passes, with the deck-level facts.
7. Show keyboard-only use and the 390 pixel layout.
