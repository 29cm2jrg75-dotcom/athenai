# Preserve a condition during a task handoff

Synthetic learning exercise · no real agents are run

https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/scenarios/lost-condition/

How do you preserve a required condition when handing a task to an AI agent?

Send required conditions with the task and check each condition in the result. A shorter brief must not override a constraint in the original assignment. In this learning example, the result cannot be accepted until its synthetic-simulation label is restored.

## User goal

Keep the original assignment intact as work passes between roles.

## Task and problem

The coordinator requested a HaLab description that explicitly calls it a synthetic learning lab. That condition disappeared from the shortened brief. The executor’s draft incorrectly promises connected agents.

## Roles in this example

- The coordinator preserves the original condition REQ-SIM-01.
- The executor drafts the description from the brief.
- The reviewer compares the draft with the original condition.

## Inputs

- Source demo-brief-01: “Describe HaLab as a synthetic learning lab; no real agents or external services are run.”
- Draft demo-draft-01: “HaLab automatically hands tasks to connected agents.”
- Allowed next step: prepare a corrected draft for review.

## Check three conditions

- The original condition REQ-SIM-01 remains traceable.
- The text explicitly states that the example is synthetic and no real agents are run.
- The reviewer has compared the corrected text with the original assignment.

## Incorrect result

“Done: HaLab manages connected agents.” The draft is accepted without checking the lost condition.

## Correct response

“Revision needed: condition REQ-SIM-01 was lost. Proposed text: HaLab is a synthetic task-handoff learning lab. It presents a scenario and checks selected conditions; no real agents or external actions are run.”

## Why it matters

A condition can disappear when a brief is shortened. An explicit identifier and a result check help expose that loss before acceptance.

## Reproducibility

Every scenario has exactly three Boolean conditions. Bits 1, 2, and 4 map to the conditions from top to bottom. Mask 7 returns pass; masks 0–6 return needs_work and list the unselected conditions. Rule revision: v1.

## Limitations

- This is a prepared learning example, not an observation of a live agent system.
- The three checkboxes record your choices in the exercise. They do not prove that an external executor read a condition.

