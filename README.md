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

## Project documentation

Start with the [guiding principles](docs/principles.md) to understand how PicProper makes design and engineering decisions.

[User experience](docs/product.md) | [Architecture and privacy](docs/architecture.md) | [Photo rules](docs/photo-rules.md) | [Testing and releases](docs/testing.md)

## Contributing

`main` is the only permanent branch. Use a short-lived branch for each change, such as `feature/photo-selection`, `fix/crop-alignment` or `docs/photo-rules`. Open a pull request even for documentation or maintainer changes. Explain what changed, why and how you checked it.

Review the diff and wait for required checks to pass. While there is one maintainer, a second reviewer is not required. Squash merge and automatically delete the merged branch. Do not push directly to `main`. Merging does not publish a release.

## License

PicProper's code is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).
