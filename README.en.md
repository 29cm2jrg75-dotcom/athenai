# AthenOS · HaLab

**An editable, synthetic-data lab for designing and reviewing AI-agent task handoffs.**

[Русское руководство](README.md) · [Open the lab](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/) · [Self-hosting](docs/SELF_HOSTING.md)

HaLab makes a handoff explicit: who originated a task, who is expected to execute it, which actions are allowed, what is blocked, and what evidence is required for acceptance. Teams can explore incomplete instructions, changed revisions, duplicate attempts and premature completion without connecting real agents or operational systems.

This is an independent AthenOS demonstration built with AI assistance. It is not an OpenAI product and does not claim OpenAI endorsement.

## AI agent task handoff template

Copy the Markdown template and record the goal, the exact version of the inputs, the action boundaries, the expected output and the acceptance criteria. For each criterion, name the evidence another reviewer can use to check it. [Markdown template](docs/TASK_HANDOFF_TEMPLATE.md)

The hosted lab includes five learning templates. The revision exercise lets you practice resetting acceptance when the reviewed output changes. [Five examples](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/templates/) · [Code review brief in Markdown](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/templates-data/code-review.en.md) · [Revision exercise](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/scenarios/changed-version/) · [Team workshop](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/workshop/) · [Workshop in Markdown](docs/HANDOFF_WORKSHOP.md) · [Safe report handoff](docs/SAFE_REPORT_HANDOFF.md)

## Discovery and reproducible results v3.2

[Five RU/EN scenarios](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/scenarios/) · [12-second video](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/demos/) · [Sharing materials](https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/spread/)

Five original learning scenarios cover a lost requirement, missing evidence, permission scope, a changed version and a blocked handoff. Each supplies input, three selectable conditions, an explanation, a corrected response and explicit limits. Markdown/JSON context works with models that can read supplied material.

Each versioned result URL identifies one of eight combinations. Result pages are read-only; Remix opens a separate editable exercise. Checkmarks model the conditions of a synthetic example and do not verify actions by real agents. Future changes to scenario content or rules require preserving existing snapshots or a new revision path.

RSS, ten embeddable exercises and RU/EN silent videos with captions/transcripts are included. The sitemap lists 61 candidate URLs, including two sharing-kit pages; intermediate combinations and embeds are `noindex`. Discovery is rebuilt locally with `npm run discovery`. `npm run indexnow:plan` makes no network requests. Publishing, an accepted notification, indexing and AI citations must be checked separately. See the [operator guide](docs/AI_DISCOVERY.md).

The sharing kit supplies ready-to-use RU/EN text for each scenario, a short team exercise, MP4/VTT downloads and embed code with responsive width. Download the text in Markdown or use `dist/knowledge/share-kit.json`. The kit does not post messages or collect site-wide visitor counts. In v3.2.1, the animated core uses role names in the selected interface language while keeping task identifiers unchanged.

## Verified baseline and source snapshot

**Source snapshot: 2026-12-06. Version 6 is the verified published baseline for this update.** Sites confirmed a successful deployment of that exact version and public access. It includes the application and 24 documentation pages in twelve languages. The v6 retry fix selects the highest accepted revision regardless of the order of imported history. This identifies the historical baseline, not the latest live version for all future readers.

The exact v6 package has recorded results of 390/390 local tests, 281/281 anonymous SEO checks across 25 URLs and matching sizes and SHA-256 hashes for 34/34 non-HTML files. These are historical release checks. A completed, limited Guardian review applies to that exact v6 package; the [publication guide](docs/SEO_PUBLICATION.md) identifies it and explains the limits. This document records the new source snapshot before its release decision. Verify deployment separately against the exact package; the old PASS does not extend to modified files. Search indexing and traffic remain unverified.

### Recovery copies and imports

The Specification page shows the state of the single browser-local backup. A valid backup can be downloaded as JSON without reformatting; stored text, including malformed or empty content, can be downloaded separately as a UTF-8 TXT file without JSON parsing. Before replacing the workspace, the app validates the complete import result, including its new history event, and checks the UTF-8 size of both the stored representation and the full JSON export. An IndexedDB transaction atomically compares the expected revision and writes the new registry, backup and virtual clock. A separate readback must confirm success; an uncertain result blocks automatic retry. Storage remains local, without server synchronization or a guarantee against physical disk loss. See the [recovery and import guide](docs/RECOVERY_AND_IMPORT.md) for the workflow and limits. Recovery messages and dynamic card labels use the existing 12-language interface; identifiers and user-supplied content remain unchanged.

The [recovery and localization verification record](docs/qa-public/recovery-and-localization-tests.json) preserves the previous package's results: **410/410 local tests passing**, with no failures or skipped tests. Managed-browser checks covered imports, downloaded backups, role cards and the new recovery panel in twelve languages. Its file hashes identify that stage, before the later visual refresh.

### Visual system

The interface combines a graphite foundation, distinct panel levels and a saturated emerald accent for the main action. Body text and regular controls use a consistent size scale; long button labels wrap and stay centered. Role passports distinguish allowed and blocked actions through headings and green/amber treatments. The central digital animation retains its three effects and global pause control, with a visible keyboard focus state separate from hover.

Customize colors and sizes in the existing theme block of `dist/style.css`. This change adds no external fonts, libraries, APIs or network connections. The [visual refresh verification record](docs/qa-public/design-refresh-tests.json) identifies the final CSS hash, a new full **410/410 passing** test run and bounded browser observations: the desktop window, role cards, Markdown download, recovery labels in twelve languages and the Arabic right-to-left overview. A complete mobile-device, browser-zoom or accessibility audit is not claimed. Publication and an actual Guardian decision require separate evidence for the exact package.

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

## Reliability and outcomes

The next iteration adds a transaction-backed browser workspace, evidence-bound synthetic status transitions, recoverable handoff operations, progress deltas and an owner overview. Existing localStorage text is migrated without overwriting its original strings; IndexedDB becomes the authority. Failed or unverified writes are not silently retried. Costs remain fictional and distinguish measured-in-scenario, estimated and unknown amounts. These changes do not activate external agents, integrations or provider billing. See [the reliability guide](docs/RELIABILITY.md). Historical test results apply only to their identified earlier packages; the changed source requires its own verification.


The v3.1 candidate passed **525/525 automated tests**, with no failures or skips and 175 test inputs unchanged during execution. Browser checks covered lost response/reload/reconciliation with one accepted handoff, stale-tab blocking, HOLD after two unchanged passes, import, identical backup JSON/TXT bytes, and the new UI in 12 languages at a 1348px content width. The [bounded verification record](docs/qa-public/reliability-v3-1-tests.json) identifies executable hashes and limitations; it does not certify publication, physical disk durability, mobile layouts or real agent execution.
