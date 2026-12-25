# Dependency maintenance and release evidence

Use alerts and manual review. This costs maintainer time but needs no paid service or new integration with write access.

**Owner only, before public distribution including an alpha:** Enable and test [private reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository). Verify the dependency graph, Dependabot alerts and notifications. These [GitHub features](https://docs.github.com/en/code-security/getting-started/github-security-features) are available on the free plan.

## Maintenance

- **Monthly and before release:** Check upstream advisories and releases for direct and transitive npm packages, build tools, workflow dependencies, bundled WebAssembly, model weights and fonts. [Dependabot alerts](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-alerts) miss untracked assets and older releases. Group routine updates in small PRs.
- **On an advisory or [private report](../SECURITY.md):** Match versions and hashes against CI and released builds immediately. Record exposure, impact and the decision, even if unaffected. Coordinate privately with the reporter and upstream until disclosure.
- **If affected:** Prioritize a focused fix. Without a patch, remove, disable or replace the component, warn users and assign a follow-up date and owner. Stop unsafe builds or publication. Restore a verified unaffected release if available.
- **Before merging:** Inspect upstream changes, lockfile, install scripts and asset hashes. Run [PR checks](testing.md#every-pull-request). Never auto-merge or auto-deploy.

Before adding automation, review cost, licensing and data access. Follow [GitHub's workflow guidance](https://docs.github.com/en/actions/reference/security/secure-use): pin actions to verified full commit SHAs, keep PR jobs read-only without secrets and never run untrusted code in privileged jobs.

## Evidence for each release

For hosted and offline copies, provide [GPL-3.0-only](../LICENSE) corresponding source and [third-party notices](architecture.md#publishing). Verify compatibility and redistribution rights, including conversions. Block publication on missing rights or evidence. The [alpha rehearsal](testing.md#alpha-rehearsal) permits a local untagged draft, not redistribution. Only the broader photographic and real-device evaluation can wait for stable promotion; the public alpha still requires review, explicit approvals and a separate [hosting decision](hosting.md#owner-only-live-gates).

Publish two records with the tested archive:

- **Contents:** Start a [CycloneDX](https://cyclonedx.org/specification/overview/) JSON software bill of materials (SBOM) with [`npm sbom --sbom-format=cyclonedx`](https://docs.npmjs.com/cli/v11/commands/npm-sbom/). The alpha tool uses offline lockfile copies with the candidate version for npm’s required root identifier. This includes build and platform alternatives, not just shipped code. Compare `shippedNpm` against the bundle (only the [loader](dependencies.md#shipped-in-dist) ships from Rolldown), add non-npm assets and workflows, and separate build-only from shipped components. Record sources, versions or hashes, licenses and dependency relationships.
- **Build:** Tie archive and file SHA-256 checksums to the tag, commit, builder, run, commands, pinned inputs and rule revisions. Unsigned [provenance](https://slsa.dev/spec/v1.2/build-provenance) helps trace mistakes but cannot authenticate the builder. Defer signing pending permission and verification review. Claim no [SLSA level](https://slsa.dev/spec/v1.2/build-track-basics).

## Notifying users

List affected versions, precautions and the fixed release in an advisory and release notes. We cannot recall offline copies. Ask users to close all PicProper tabs and windows, reopen online and check About before selecting a photo. Activate only a [complete update between sessions](architecture.md#privacy-boundary). If still affected, stop using that copy.

## EU scope

We adopt these security practices voluntarily, not as a [Cyber Resilience Act](https://eur-lex.europa.eu/eli/reg/2024/2847/oj/eng) compliance claim. Non-monetized open source generally falls outside commercial supply; price alone is not decisive (recital 18, Articles 2–3, 24). [Commission guidance](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:C_202606013) distinguishes browser-only access from locally supplied software (paragraphs 20–21, example 5). Before distribution or monetization, review offline installation, EU commercial activity and any manufacturer or steward role.

For covered manufacturers, Article 14 applies from 11 September 2026, including earlier products. Escalate active exploitation or severe security incidents immediately: early warnings are due within 24 hours of awareness. General application starts 11 December 2027, subject to transition rules (Articles 69, 71). Annex I, Part II(1) requires a machine-readable SBOM covering at least top-level dependencies. Publishing it is our choice.

## Hypothetical fix

An advisory matches the WebAssembly runtime in `v1.2.0`. Update the package and binary pins together. Test synthetic imports, manual fallback and privacy. After review and passing checks, squash merge. Follow the [release process](testing.md#release-process): build `v1.2.1` once, test, archive evidence and draft notes. Obtain owner approval before tagging, publishing and separately deploying. Deploy the published archive unchanged, verify checksums, privacy and the offline upgrade, then notify users.
