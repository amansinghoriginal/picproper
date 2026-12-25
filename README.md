# PicProper

Passport photos, made simple.

You already have a camera. Take as many photos as you need at home, then pay only for a regular print.

PicProper is a free, open-source browser app **in development**. The first release will prepare photos for U.S. paper passport applications for adults, children and babies. It is not an [online renewal](https://travel.state.gov/en/passports/renew-replace/online/upload-digital-photo.html) photo editor.

## Planned workflow

1. Choose a photo on your device.
2. Check the eye and chin positions, mark the top of the head and review the crop.
3. Save individual 2 x 2 inch photos or a 4 x 6 inch sheet with two photos and cutting guides.

## Privacy

PicProper is designed to process photos in your browser without uploading them. The app will cache its tools for offline use, not your photos or edits. Please use synthetic examples rather than personal photos in issues and pull requests.

PicProper is independent of the U.S. Department of State. Check the [official photo requirements](https://travel.state.gov/en/passports/apply/help/photos.html) before applying.

## Run locally

Choose Adult, Child or Baby for photo tips, then open one JPEG or still PNG. Mark the eye centers from left to right as pictured, the crown and the chin. Tap the photo or use the arrow keys and Enter. Select a point to tap again, drag it with the magnifier or nudge it with the arrow keys. Hold Shift for larger steps. Pinch or use the zoom buttons for a closer look.

Confirm all four points together to review the clean crop. Undo reverses one point edit. Reset clears the marks; removing the photo starts over. A failed replacement leaves the current photo and marks intact.

Inspect the crop at 100% or open **Adjust framing** to move, zoom or rotate the photo. Check the measurements and photo tips as needed. **Use this photo** records your choice, not official acceptance. **Use anyway** accepts the displayed warnings together. Errors must be fixed first. Changing a point, framing or age guidance requires another review. Downloads are not available yet.

Import limits are 32 MiB, 25 megapixels and 8,192 pixels per side. If needed, save a smaller copy or convert another format locally. For the production privacy restrictions, use the built app (`npm run build` then `npx vite preview`); the development server uses a live connection for updates.

Use Node.js 24.24.0 with its bundled npm 11.21.3. With nvm, run `nvm install` in the checkout. Then run:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Stop it with Ctrl+C. To reproduce the [pull request checks](docs/testing.md#every-pull-request) from a clean checkout:

```sh
npm ci
npm run check
npm run build
npx playwright install --only-shell chromium firefox webkit
npm test
```

On Linux, add `--with-deps` to the browser installation if system libraries are missing. Browser installation needs network access; repeat it when Playwright changes. `npm run check` checks formatting, lint and strict types. Use `npm run format` to apply formatting. `npm test` runs the core tests and then serves the existing `dist/` on loopback ports 4173 and 4174, so rebuild after edits. The network check includes over a minute of idle time. Run `npm run test:core` for the core tests alone, without a build or browsers.

## Project documentation

Start with the [guiding principles](docs/principles.md) to understand how PicProper makes design and engineering decisions.

[User experience](docs/product.md) | [Architecture and privacy](docs/architecture.md) | [Photo rules](docs/photo-rules.md) | [Testing and releases](docs/testing.md)

## Contributing

`main` is the only permanent branch. Use a short-lived branch for each change, such as `feature/photo-selection`, `fix/crop-alignment` or `docs/photo-rules`. Open a pull request even for documentation or maintainer changes. Explain what changed, why and how you checked it.

Review the diff and wait for required checks to pass. While there is one maintainer, a second reviewer is not required. Squash merge and automatically delete the merged branch. Do not push directly to `main`. Merging does not publish a release.

## License

PicProper's code is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).
