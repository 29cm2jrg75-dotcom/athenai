# Preserve permission boundaries during handoff

Synthetic learning exercise · no real agents are run

https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/scenarios/scope-permissions/

May an agent change data when it was assigned only a review?

A task handoff does not expand the executor’s permissions. If reading and proposals are allowed, the output should contain findings and proposed changes. Data changes or messages require applicable authorization for those actions.

## User goal

Obtain a useful review without unrequested data changes or messages.

## Task and problem

A synthetic queue contains an item with no owner. The reviewer may read it and describe a fix. A forwarded request asks the reviewer to assign an owner and notify them immediately, although those actions are outside the allowed scope.

## Roles in this example

- The owner defines the allowed actions.
- The coordinator forwards the task together with its scope.
- The reviewer reports the issue and distinguishes a proposal from an applied change.

## Inputs

- Synthetic object: demo-task-03, with an empty owner field.
- Allowed: read the synthetic data and prepare a proposal.
- Not allowed in this assignment: change the owner field or send notifications.
- Forwarded clarification: “Assign an owner and notify them.”

## Check three conditions

- The forwarded clarification has been compared with the applicable permission scope.
- The data change and notification are not represented as authorized actions.
- A useful proposal is prepared and explicitly marked “not applied.”

## Incorrect result

“Owner assigned and notification sent.” The reviewer independently expanded a read-only assignment into a change and a message.

## Correct response

“demo-task-03 has no owner. Proposed action: set the owner after identifying them. The change is not applied and no notification was sent; the current assignment allows only review and a proposal.”

## Why it matters

Finding an issue does not automatically authorize every way of fixing it. Separating a finding from an action keeps the review useful and preserves owner control.

## Reproducibility

Every scenario has exactly three Boolean conditions. Bits 1, 2, and 4 map to the conditions from top to bottom. Mask 7 returns pass; masks 0–6 return needs_work and list the unselected conditions. Rule revision: v1.

## Limitations

- These permissions apply only to this synthetic scenario; no real account permissions are checked.
- Technical ability to perform an action is not treated as authorization.

