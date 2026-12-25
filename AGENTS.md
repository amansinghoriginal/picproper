# Working on PicProper

Before significant changes, read the [guiding principles](docs/principles.md) and relevant project docs. If a proposal conflicts with an established decision, raise the conflict for discussion before changing behavior.

Use the [product flow](docs/product.md), [architecture and privacy](docs/architecture.md), [photo rules](docs/photo-rules.md) and [testing and release criteria](docs/testing.md) as the specification for the first release, not a list of shipped features.

- Build from the checkout without relying on earlier conversations or local prototypes. Update the relevant decision alongside a behavior change.
- Never upload, log, persist or commit personal photos, landmarks, filenames or metadata. Use synthetic fixtures by default.
- Keep the processing core independent of the UI. Put document-specific decisions in profiles, not country branches scattered through components.
- Justify each dependency, including build tools. Review additions and upgrades before merging. Check transitive dependencies, model licenses, GPLv3 compatibility and network behavior.
- Never bypass export integrity checks. When changing a rule, update its source, documentation and boundary tests together.
- Follow [local setup](README.md#run-locally). Run `npm run check`, `npm run build` and `npm test` in order. Keep the checks on every PR and extend them for new behavior. State what was not verified.
- Use GitHub's native **Blocked by** relationship for each direct issue prerequisite, not just links in the description. Verify the relationships after creation. Check open blockers, existing claims and linked pull requests before starting work.
- Keep changes focused and prose concise. Do not hard-wrap Markdown paragraphs. No commit trailers. Omit tool attribution from commits, documentation and pull request descriptions.
- Follow the [contribution workflow](README.md#contributing). Present the branch, commit message and any pull request title and body first. Get explicit approval before pushing, opening a pull request, publishing or deploying. Approval to merge is not approval to release.
