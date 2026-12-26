# PicProper

Passport photos, made simple.

You already have a camera. Take as many photos as you need at home, then pay only for a regular print.

PicProper is a free, open-source browser app **in development**. The first release will prepare photos for U.S. paper passport applications for adults, children and babies. It is not an [online renewal](https://travel.state.gov/en/passports/renew-replace/online/upload-digital-photo.html) photo editor.

## How it works

1. Choose one or more photos from your device for the same age group.
2. Check both eye centers and the chin, mark the top of the skull, then confirm all four points and review the crop. The [alpha](#try-the-alpha) suggests the eyes and chin automatically when possible.
3. Preview and save 4 × 6 inch sheets with two photos and cutting guides, or separate 2 × 2 inch photos without guides. Choose PNG or JPEG.

## Privacy

PicProper processes photos in your browser without uploading them. Once the built app finishes loading, you can disconnect and complete the whole workflow, including Help and the download. Starting over or leaving the page clears your photos and edits, not files you’ve downloaded. Please use synthetic examples rather than personal photos in issues and pull requests.

The host may log requests for app files, including your IP address. Your browser may check for service worker updates even while you edit. Use a trusted local browser, avoid screen sharing and check whether your file provider fetches originals or syncs downloads.

To work offline later, open the **Privacy** shield and check for **Ready to reopen offline**. Revisit the same address in the same browser for a fresh session. Only app files are cached. Installation is optional: use your browser’s **Install** or **Add to Home Screen** if offered. Check readiness again in the installed app, which may have separate storage.

If offline reopening is unavailable, keep the current tab open until you’ve saved your files. Reopen online with site storage enabled to try again. Clearing site data, private browsing or storage pressure can remove offline access.

To pick up an update, save your work, close every PicProper tab and window, then open the app online. That visit may still use the previous version while the update is checked. Close and reopen once more to use a completed update. PicProper never reloads an editor for you. Offline copies can’t receive fixes until they reconnect.

PicProper is independent of the U.S. Department of State. Check the [official photo requirements](https://travel.state.gov/en/passports/apply/help/photos.html) before applying.

## Run locally

Choose Adult, Child or Baby for photo tips, then open JPEG, still PNG or [supported HEIC/HEIF](docs/architecture.md#phone-originals-and-color) photos. One photo opens directly. For several, open any thumbnail to begin. Choose up to six photos, or twelve at 920 CSS pixels or wider. Narrowing the window keeps the whole batch.

To practice without opening a file, choose **Try 3 samples**. The demo uses three [original drawings](docs/dependencies.md#practice-portraits) for the selected age group. Mark and review them yourself. The downloads are real, but illustrations aren’t application photos. **Exit demo** clears the batch before you can choose your own photos.

Open **Photo tips** for photo and file guidance, **Help** for the whole process or the privacy shield for details about this tab. **Help → About PicProper** shows the build and source. The built editor includes the full license and notices even if offline reopening is unavailable. External links open separate sites and need a connection.

The production build includes `help.html`, `privacy.html` and `about.html` alongside the editor. These pages work without JavaScript and include the full license and notices. The editor prepares them for offline reopening along with its own files. Reading a standalone page alone doesn’t install an offline copy.

Mark the eye centers from left to right as pictured, the crown and the chin. Tap the photo or use the arrow keys and Enter. Select a point to tap again, drag it with the magnifier or nudge it with the arrow keys. Hold Shift for larger steps. Pinch or use the zoom buttons and pan arrows for a closer look.

The controls report point positions, not what’s in the photo. You may need sighted help to place the marks, judge the photo and check the print preview.

Confirm all four points together to review the clean crop. Undo reverses one point edit. Reset restores the original suggestions if present, otherwise it clears the marks. A failed replacement leaves the current photo and marks intact.

Choose **View full size** to preview the 600 × 600 output pixels, not the physical print size. Scroll to check details, then choose **Back to crop**. To move, zoom or rotate the photo, open **Adjust crop**.

**Measurements and checks** explains the framing and pixel checks. PicProper doesn’t judge photo quality or tell you whether the person is alone. Open **Photo tips** to check the face, background and age guidance yourself.

**Use this photo** records your choice, not official acceptance. **Use anyway** accepts the displayed warnings together. Errors must be fixed first. Changing a point, framing or age guidance requires another review.

In a batch, using or skipping a photo advances to the next undecided one. Return to **All photos** to add, remove or revisit photos. Open a skipped photo to reconsider it. Changing age guidance clears all print selections.

**Print sheets** pairs selected photos in import order. Use **Print copies** to change the number of copies of each photo. If one space is left, the last photo fills it for free. Swipe the preview or use the arrows to check each sheet. Choose **Save PNG** on each one. Look in your browser’s downloads for `picproper-4x6.png` or numbered sheets.

Each session starts with lossless PNG. If your print service needs JPEG, change **File format** to **JPEG**, check the new preview and choose **Save JPEG**. The `.jpg` files use high-quality compression, which can change colors slightly.

Order a standard 4 × 6 inch print without cropping or scaling. Before cutting, measure the black line below the photos: it should be exactly one inch (25.4 mm). Open **Printing tips** for details.

Choose **Individual** to save just the photo shown or **Save all** for one clean 600 × 600 file per selection. Print counts and spares don’t apply. If your browser blocks multiple downloads, open **Missing files? Save separately** and choose the missing photos.

Import limits are 32 MiB, 25 megapixels and 8,192 pixels per side. Your phone may supply a compatible JPEG instead of the original. If the browser can’t open the file or verify its colors, use your device’s photo editor to export a high-quality JPEG copy in sRGB, without filters or retouching. Keep the original. No upload or online converter is needed.

For offline reopening and the production privacy restrictions, use the built app (`npm run build` then `npx vite preview`) on loopback or HTTPS. The development server uses a live connection for updates and doesn’t register the offline worker.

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

## Try the alpha

The ordinary development server and `npm run build` remain manual. For `v0.1.0-alpha.1`, after `npm ci` use [these prerequisites](docs/models.md#reproduce) and a separate origin from the manual app. On a Mac:

```sh
npm run models:prepare
npm run build:alpha
python3 -m http.server 4180 --bind 127.0.0.1 --directory dist-alpha
```

Open `http://127.0.0.1:4180/` and look for **Alpha**. On a phone use the same build on a trusted, dedicated HTTPS origin with site storage enabled, not the Mac’s plain HTTP LAN address. The planned host is `picproper.amantalks.com`; this is not an announcement that it is live. Serve only the tested `dist-alpha/`, never the checkout or `.models/`. Distribution requires separate approval, notices and corresponding source.

Wait for **Choose a photo**. The first load includes about 18 MB of local model files before compression. Choose a photo from your device, not **Try 3 samples**. In a batch, open one thumbnail. Check the suggested eyes and chin carefully; accuracy on photographs hasn’t been established. Tap or drag to correct them. Mark the crown at the top of the skull beneath hair or a covering. If suggestions aren’t available, or you begin marking first, place all four points yourself. Confirm, review and save as usual.

To try offline reopening, check **Privacy**, close the tab after saving, disconnect and return to the same address. To run the [synthetic picker checks](docs/evaluation.md#alpha-editor) against the existing build, install the browsers as above and run `npm run test:alpha`.

## Project documentation

Start with the [guiding principles](docs/principles.md) to understand how PicProper makes design and engineering decisions.

[User experience](docs/product.md) | [Architecture and privacy](docs/architecture.md) | [Photo rules](docs/photo-rules.md) | [Testing and releases](docs/testing.md)

## Contributing

`main` is the only permanent branch. Use a short-lived branch for each change, such as `feature/photo-selection`, `fix/crop-alignment` or `docs/photo-rules`. Open a pull request even for documentation or maintainer changes. Explain what changed, why and how you checked it.

Review the diff and wait for required checks to pass. While there is one maintainer, a second reviewer is not required. Squash merge and automatically delete the merged branch. Do not push directly to `main`. Merging does not publish a release.

## License

PicProper's code is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).
