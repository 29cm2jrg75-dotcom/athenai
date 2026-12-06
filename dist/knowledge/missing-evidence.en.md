# Do not claim success without evidence

Synthetic learning exercise · no real agents are run

https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/scenarios/missing-evidence/

When can an AI task result be considered verified?

A verified result requires checking the intended object at its destination. A successful build, draft, or local preview confirms only that stage. If the destination has not been checked, completion remains unverified.

## User goal

Distinguish a prepared result, an attempted action, and a verified outcome.

## Task and problem

The executor must confirm publication of a learning card. The example contains a successful build and a local-preview capture, but no destination check. These inputs do not establish that publication completed.

## Roles in this example

- The coordinator specifies the target object and required version.
- The executor returns the result and available evidence.
- The reviewer identifies which stage each item of evidence supports.

## Inputs

- Target object: demo-public-card-02, version v1.
- Evidence demo-build-02: the build completed successfully.
- Evidence demo-preview-02: a local preview of card v1.
- A destination check after publication is absent from the initial fixture.

## Check three conditions

- The exact target object demo-public-card-02 has been checked.
- The evidence concerns version v1 and was obtained after the action being assessed.
- The status claim is limited to the stage supported by the evidence.

## Incorrect result

“Published: the build succeeded.” A local result is incorrectly presented as confirmation of publication at the destination.

## Correct response

“The learning fixture confirms only the successful build and local preview. Publication of demo-public-card-02 v1 is unverified. Next, inspect the target object; do not repeat publication before establishing its current state.”

## Why it matters

Evidence answers a specific question: what was checked, where, and at which version. This prevents one stage from being mistaken for another.

## Reproducibility

Every scenario has exactly three Boolean conditions. Bits 1, 2, and 4 map to the conditions from top to bottom. Mask 7 returns pass; masks 0–6 return needs_work and list the unselected conditions. Rule revision: v1.

## Limitations

- The identifiers and evidence are fictional. This page does not verify internet publications.
- Checking a condition models verification; it does not create external evidence.

