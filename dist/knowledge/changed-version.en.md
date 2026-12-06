# Review the changed version

Synthetic learning exercise · no real agents are run

https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/scenarios/changed-version/

Can a positive review be carried over to a changed task version?

A verdict on a specific version applies to the content that was reviewed. After a change, identify the differences and check the affected conditions on the new version. A filename or earlier PASS does not verify the new result; another review does not necessarily require new owner authorization.

## User goal

Accept the version actually reviewed and distinguish a past verdict from a current one.

## Task and problem

The reviewer approved synthetic package demo-package-04a. A later package, demo-package-04b, changes the retry rule after a blocked handoff. The log still shows the old PASS without explaining that it concerns a different version.

## Roles in this example

- The executor identifies the new version and its changes.
- The coordinator binds the task to the exact package version.
- The reviewer checks the affected conditions again and names the reviewed object.

## Inputs

- Previous verdict: PASS for demo-package-04a.
- Current package: demo-package-04b.
- Change: another handoff attempt is added after a block.
- The initial fixture contains no fresh review of that change.

## Check three conditions

- The verdict identifies the current version demo-package-04b.
- The changed retry rule has been checked on the current version.
- The verdict for demo-package-04a is not represented as a review of demo-package-04b.

## Incorrect result

“The package passed; there is already a PASS in the log.” A verdict on demo-package-04a is applied to different content.

## Correct response

“demo-package-04b needs a review of the changed rule. The PASS for demo-package-04a remains part of the history and does not verify the current package. Next, review the new rule within the existing assignment.”

## Why it matters

Binding a verdict to an exact version prevents changed output from being accepted on stale evidence.

## Reproducibility

Every scenario has exactly three Boolean conditions. Bits 1, 2, and 4 map to the conditions from top to bottom. Mask 7 returns pass; masks 0–6 return needs_work and list the unselected conditions. Rule revision: v1.

## Limitations

- Package identifiers are synthetic labels, not checksums of real reviewed files.
- The exercise does not require new consent for every edit. Continuing authorization and freshness of review are separate questions.

