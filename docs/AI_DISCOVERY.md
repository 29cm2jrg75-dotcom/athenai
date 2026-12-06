# AI discovery: operator guide

This document describes the deployment and verification workflow. A source change, a published page, an accepted notification, a search index entry, and an AI citation are different results. Account settings, indexing, citations, and Google Favorites eligibility remain **unverified** until evidence is obtained from the relevant service.

## Public discovery assets

The public HTML pages and `discovery-sitemap.xml` supply a readable inventory of the new discovery content. `indexnow-settings.json` binds the IndexNow workflow to the configured HTTPS origin. Its 32-character verification key is intentionally published in a matching root text file; it is not an account password or a private API credential. Do not add account tokens to these files.

Keep the configured origin, root-page canonical, page canonicals, sitemap URLs, and key location consistent when moving the site. The CLI refuses an off-origin URL or a URL absent from the discovery sitemap. Each selected URL must also have a local HTML file with that exact canonical.

## IndexNow: explicit notification after deployment

Run the local plan first:

```sh
node scripts/indexnow.mjs
```

This default reads local files only. It makes no network requests and submits nothing. To review a subset, repeat `--url` for exact URLs already present in the discovery sitemap. `--directory` selects another explicitly prepared static distribution with its own verified configuration.

Before sending, deploy the reviewed HTML, discovery sitemap, settings, and root verification file to the configured origin. Confirm that the public pages are served correctly. Set `RECEIPT_PATH` to a **new JSON file in an existing private directory** outside the public distribution. A non-public operator evidence directory is also supported. Existing receipt files are never overwritten.

```sh
node scripts/indexnow.mjs --submit --receipt "$RECEIPT_PATH"
```

Submission is an operator action; it is not run by the browser, page loading, builds, tests, or a scheduler. The site's `connect-src 'none'` policy need not change. The CLI first checks that the deployed key file and deployed discovery sitemap return HTTP 200 without redirects and exactly match their local contents. Only then does it POST the bounded URL inventory to the fixed IndexNow endpoint. The receipt is written with private permissions and read back.

| Outcome | Meaning |
| --- | --- |
| `dry_run` | Local plan prepared; nothing sent. |
| `verification_failed` | A deployment check failed; no IndexNow POST was attempted. |
| `accepted` | HTTP 200 confirms receipt of the notification, not indexing. |
| `pending_key_validation` | HTTP 202: the service received the URLs and still validates the key. |
| `rejected` | A response such as HTTP 403/422/429 did not confirm acceptance. |
| `submission_unknown` | A POST was attempted but its final outcome was not confirmed. |

There is no automatic retry. After an uncertain attempt, inspect the receipt and available provider history before deciding whether a further submission is needed. A second execution requires a fresh receipt path. Notify meaningful content changes only; do not repeatedly submit unchanged URLs. Inspect Google/Bing index state separately, and confirm citations from actual AI answers or the provider's corresponding reports.

The key file and sitemap checks do not prove that every remote HTML page is current. The deployment review must separately verify those pages. IndexNow does not guarantee inclusion in Google, Bing, or any AI answer.

Primary sources:

- [IndexNow protocol](https://www.indexnow.org/documentation)
- [IndexNow FAQ](https://www.indexnow.org/faq)

## Search crawlers and training crawlers

The current wildcard `Allow: /` permits crawling at the robots.txt layer. It does not prove that a hosting firewall permits the request, that a crawler has visited, or that a page is indexed. This workflow does not change the site's training-policy decision.

| Agent/control | Purpose | Operator check |
| --- | --- | --- |
| `Googlebot` | Google Search crawling | HTTP access, canonical/indexability, Search Console inspection. |
| Search Console → Search generative AI | Google AI Overviews / AI Mode / applicable Discover inclusion | Read the actual Include/Exclude/inherited setting; current state is unverified. |
| `Google-Extended` | Separate control for applicable model-training and other AI uses | Consult current Google documentation; do not confuse it with Search crawler access. |
| `bingbot` | Bing Search crawling | Access, Bing Webmaster verification, crawl/index reports. |
| `OAI-SearchBot` | ChatGPT search discovery | robots.txt and hosting access; use official published IP information when verifying requests. |
| `GPTBot` | Potential use in foundation-model training | Separate policy from search discovery. |
| `ChatGPT-User` | User-directed visits | Not the bot controlling inclusion in ChatGPT Search; robots rules may not apply. |
| `Claude-SearchBot` | Claude search discovery | Search access separately from the training bot. |
| `ClaudeBot` | Potential training collection | Separate training policy. |
| `Claude-User` | User-directed access | Check Anthropic's current crawler rules. |
| `PerplexityBot` | Perplexity search discovery | Allow permitted search access and verify published origins; not foundation-model training. |
| `Perplexity-User` | User-directed fetching | Usually does not apply robots.txt rules; not a search-index confirmation. |

Never allow arbitrary requests merely because they claim a familiar User-Agent. Apply any required firewall exception only to the intended public routes and documented verified crawler identity. robots.txt is not protection for confidential information.

Primary sources:

- [Google technical requirements](https://developers.google.com/search/docs/essentials/technical)
- [Google Search generative AI control](https://support.google.com/webmasters/answer/16908024?hl=en)
- [Google AI optimization guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide)
- [OpenAI crawlers](https://developers.openai.com/api/docs/bots)
- [Anthropic crawlers](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)
- [Perplexity crawlers](https://docs.perplexity.ai/docs/resources/perplexity-crawlers)

## Google Favorites without external JavaScript

Use the documented link format `https://www.google.com/preferences/favorites?q=PUBLIC_HOST`, substituting the actual canonical hostname. It is an ordinary link; it needs no fetch request or external script. Eligibility applies to a domain or subdomain, not a single subdirectory.

Check that the site can actually be found in Google's Favorites tool before treating the invitation as available. For AI Overviews and AI Mode, also verify Search generative AI inclusion. The visitor makes their own selection in Google. A link click must be recorded as opening the invitation, never as a confirmed favorite or a ranking improvement.

Source: [Google Favorites implementation](https://developers.google.com/search/docs/appearance/favorites).

## Reporting and honest status labels

Search Console property access, inclusion settings, Google/Bing indexing, and Favorites eligibility cannot be established from static HTML alone. Verify them in their respective services. If an account connector requires a paid plan or additional access, report that constraint; do not interpret a connector error as zero traffic or zero indexed pages.

Measure discovery, clicks, useful product outcomes, sharing, and activated referrals separately. A bot request is not a visitor, a citation is not a click, and a copied link is not a confirmed message or referral. Local browser events are not site-wide audience analytics. `llms.txt` or machine-readable documentation may assist compatible readers, but do not guarantee ranking or discovery through every AI model.

Sources: [Google generative AI reporting](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights), [Bing AI Performance](https://blogs.bing.com/webmaster/2026/2/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview/), [Google Analytics channel definitions](https://support.google.com/analytics/answer/9756891?hl=en).

## Local verification record — 2026-12-06

The following observations describe a bounded local source review. They do not establish publication, access to a search account, crawler visits, indexing, citations, referrals, or audience size.

| Area | Observed result | Boundary |
| --- | --- | --- |
| IndexNow workflow | All 12 dedicated unit tests passed using mocked network responses. The default local plan contained 32 discovery URLs and validated the local key, sitemap, origin, and selected-page canonicals. | No real notification was sent during this verification. Mock responses are not provider receipts. |
| Discovery HTML | Reviewed 102 generated HTML pages: 32 indexable pages and 70 pages marked `noindex`. The discovery sitemap contains the 32 indexable URLs. Canonicals, one primary heading per page, and the static `connect-src 'none'` policy were checked. | Indexability in local HTML does not establish a deployed response, inclusion setting, index entry, or citation. |
| Synthetic examples | Reviewed the five scenarios in Russian and English. Checkbox selections describe a synthetic variant; they do not prove external execution, receipt, consent, or review. | This is an instructional model, not verification of a real agent or action. |
| Published result variants | The reviewed generator disables result-page choices and omits the check and restore controls. The reviewed runtime takes the result mask from the page, pins exports and sharing to that mask, and directs editing to a separate scenario URL. | This is source and generated-HTML inspection. Browser behaviour and deployment require their own evidence. Future changes to scenario content or rules must preserve old versions or introduce a new revision path. |
| Source inventory | The inspected source ZIP and the collector inventory contained 399 files. The inspected ZIP passed its CRC check, had no duplicate paths or symbolic links, and included the discovery assets, RU/EN demo media, and IndexNow files. | Integration changes after packaging require a new archive and an exact comparison with the final collector inventory. Archive checksums are recorded separately so the archive does not describe its own checksum. |
| Export boundaries | The reviewed collector and ZIP excluded operator evidence, the private incident log, hosting account configuration, Git history, and runtime databases. Only a generic hosting example was included. | This result applies to the selected export inventory, not to the entire working repository or arbitrary future additions. |
| Limited privacy checks | No matches were found for the checked account identifiers, private conversation links, workstation paths, token patterns, or private-key headers in the reviewed text files. Both demo PNG files had no metadata fields. The two MP4 files carried video/encoding metadata and no observed user, location, or workstation-path metadata. | A finite pattern search and metadata review are not universal secret detection or inspection of every possible personal detail in future input. |

Before publishing a changed build, regenerate the source archive, verify its bytes against the final public collector inventory, and run the bounded privacy review on that exact artifact. Preserve private operator receipts separately. Public deployment, search notifications, indexing, and citations must each be reported from their own observed result; none is implied by this record.
