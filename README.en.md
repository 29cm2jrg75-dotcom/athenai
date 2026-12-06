# AthenOS · HaLab

**An editable, synthetic-data lab for designing and reviewing AI-agent task handoffs.**

[Русское руководство](README.md) · [Open the lab](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/) · [Self-hosting](docs/SELF_HOSTING.md)

HaLab makes a handoff explicit: who originated a task, who is expected to execute it, which actions are allowed, what is blocked, and what evidence is required for acceptance. Teams can explore incomplete instructions, changed revisions, duplicate attempts and premature completion without connecting real agents or operational systems.

This is an independent AthenOS demonstration built with AI assistance. It is not an OpenAI product and does not claim OpenAI endorsement.

## Verified baseline and source snapshot

**Source snapshot: 2026-12-06. Version 6 is the verified published baseline for this update.** Sites confirmed a successful deployment of that exact version and public access. It includes the application and 24 documentation pages in twelve languages. The v6 retry fix selects the highest accepted revision regardless of the order of imported history. This identifies the historical baseline, not the latest live version for all future readers.

The exact v6 package has recorded results of 390/390 local tests, 281/281 anonymous SEO checks across 25 URLs and matching sizes and SHA-256 hashes for 34/34 non-HTML files. These are historical release checks. A completed, limited Guardian review applies to that exact v6 package; the [publication guide](docs/SEO_PUBLICATION.md) identifies it and explains the limits. This document records the new source snapshot before its release decision. Verify deployment separately against the exact package; the old PASS does not extend to modified files. Search indexing and traffic remain unverified.

### Import preservation update

`confirmImport` now checks whether another tab changed the stored workspace before writing the backup. A detected stale import leaves both the stored workspace and its existing backup unchanged. A valid import backs up the exact stored source text, including whitespace; recovery mode preserves malformed `recoveryRaw` instead of reserializing the fallback demo state.

The [update report](docs/qa-public/publication-import-preservation-tests.json) records a new full local run of **393/393 PASS, with zero failures and zero skipped tests**. A separate patch review reran **3/3** regression cases; it is not the existing Guardian's review. These tests execute the actual handlers with controlled storage. They do not prove atomic operations across independent browser tabs or deployment of the fix.

## Try a concrete exercise

1. Select a synthetic task and inspect its source, executor and Guardian roles.
2. Read the scope, permitted actions, blocked actions and acceptance criteria.
3. Use the **What if** tool to compare the original contract with a deliberately changed copy.
4. Compare task revisions and inspect why old evidence may no longer apply.
5. Export a verification capsule and recompute its result after import.

An intact SHA-256 capsule proves integrity of that capsule under the implemented checks. It does not prove that a real task was completed. A model PASS is also separate from an independent review by an actual reviewer.

## Included capabilities

| Area | Capability |
| --- | --- |
| Task registry | Six workflow states, editable handoff contracts, acceptance criteria and evidence. |
| Review | Read-only contract checks, revision consistency, duplicate/retry controls and synthetic positive and negative tests. |
| Reasoning records | Decision, block and change logs; separate confirmed, unknown and tentative knowledge states. |
| Scenario tools | What-if comparisons, saved baselines and portable verification capsules. |
| Local files | Bounded text-file inspection, JSON import/export and downloadable specifications. |
| Interface | Twelve UI languages, Arabic right-to-left support, optional digital-rain and role-flow effects. |
| Public documentation | About and guide pages in twelve languages, static HTML, reciprocal language links and a sitemap. |
| Portability | MIT-licensed source, an autonomous HTML package and self-hosting instructions. |

## Data and execution boundaries

All bundled tasks, identities, models, tokens, costs, durations and activity records are fictional. The scenario uses a virtual clock. These values are not real API usage, provider bills, visitor statistics or evidence of live agent execution.

Edits are stored in the visitor's browser. The demo registration form is a local teaching example; it does not create an account, send email or authenticate a real identity. Do not enter real personal data, credentials or operational secrets.

The deployed application is static. It does not connect to Telegram, a CRM, a relay, paid model APIs or external accounts. The source includes a separate Node/SQLite server prototype for a controlled local experiment; that prototype is not automatically deployed with the static site. Apple Silicon, macOS 15+, HTTPS relay, device registration and SQLite requirements from background materials need their own compatibility and security review.

## Run and modify

The checked development environment is Node.js 24. Tests and packaging use built-in Node facilities; installing npm dependencies is not required.

```sh
node scripts/build-locales.mjs
node scripts/build-public-pages.mjs --public-url 'https://YOUR-DOMAIN/'
node scripts/configure-public-site.mjs --public-url 'https://YOUR-DOMAIN/'
node scripts/export-public-data.mjs
node --test tests/*.test.mjs
node scripts/package-source.mjs
node scripts/package-portable.mjs
```

Replace the example domain with the intended public URL. Use `--dry-run` on the page builder or public-site configuration script to inspect their plan before writing. These commands do not deploy, register a domain or connect an integration.

For a local modular preview with Python 3 installed:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8000` and stop the server with Ctrl+C. The source archive is `releases/AthenOS_Handoff_Lab_Source.zip`; the autonomous package is `releases/AthenOS_Handoff_Lab.html`.

## Publish code and a synthetic Airtable template

The [distribution guide](docs/PUBLIC_DISTRIBUTION.md) describes the separate public source set and the `public-data/` dataset. Publish a clean source snapshot with a new Git history. Do not push the private Sites repository or its history into a public repository.

The dataset is generated only from bundled examples. It contains tasks, handoffs, attachment metadata, evidence, acceptance criteria, knowledge, decisions, blocks and test cases. The JSON is lossless; CSV output neutralizes common formula prefixes for import and inspection. Creating or sharing a separate Airtable template does not connect the website to Airtable's API.

The public target repository [AthenAI / HaLab](https://github.com/29cm2jrg75-dotcom/athenai) is confirmed. Source publication is verified separately against its commit and files; repository existence alone does not establish it. A public Airtable-template link has not been confirmed. A prepared directory is not a published GitHub repository, and a CSV is not an Airtable import. Verify each destination, its contents and actual visitor access separately. The completed Guardian review covered the exact v6 package; an updated package needs its own review before publication.

## SEO and verification

Russian documentation keeps `/about/` and `/guide/`. Other languages use `/{language}/about/` and `/{language}/guide/`. The build provides 24 substantial documents plus the app root in the sitemap, with self-referencing canonical URLs and reciprocal `hreflang` links. Switching the app's local UI language alone does not create another indexable page.

After an authorized deployment, run a bounded anonymous HTTP check against your own domain:

```sh
node scripts/audit-published-site.mjs --public-url 'https://YOUR-DOMAIN/' --output public-http-report.json
```

The report covers the observed HTTP responses and selected metadata. It does not submit URLs to a search engine, prove indexing or rankings, measure traffic, or certify security. The v6 release checks described above cover all 25 URLs. The earlier [live-site report](docs/qa-public/live-site-v4.json) remains a historical baseline for the three-page v4 release; it does not describe the current release or validate later changes.

The [v6 local-test report](docs/qa-public/publication-v6-tests.json) was created before publication and the completed Guardian review, so its pending-status fields preserve that earlier point in time. Neither that report nor a new documentation edit proves a new deployment.

Public documentation and synthetic operational data use different evidence rules. Keep facts **confirmed**, missing evidence **unknown**, and proposals **tentative**. Do not replace unavailable traffic or publication data with example numbers.

## Contribute and share

If the exercise helped, share the public lab link. Once a GitHub repository has been published and verified, use Star to save it, Fork to adapt it, or propose a change following [CONTRIBUTING.md](CONTRIBUTING.md). See [SECURITY.md](SECURITY.md) for reporting security issues without disclosing secrets in public discussions.

The original code and project-created materials are available under the [MIT license](LICENSE). Third-party source material and trademarks retain their own rights; see [third-party notices](docs/THIRD_PARTY_NOTICES.md).
