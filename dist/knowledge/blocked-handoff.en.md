# Stop a blocked handoff correctly

Synthetic learning exercise · no real agents are run

https://athenos-handoff-lab-20261205.companionableantelope2.chatgpt.site/en/scenarios/blocked-handoff/

What should an agent return when a task handoff cannot continue?

Return the task identifier, verified fact, specific blocker, and next allowed step. Do not replace missing evidence with an assumption, expand the route, or retry automatically without applicable authorization. A prepared handoff and confirmed receipt are different states.

## User goal

Stop an unready handoff with a clear way to resume and without uncontrolled retries.

## Task and problem

A synthetic handoff requires a task brief and an evidence file. The brief is available; the evidence file is missing. The coordinator must preserve the block and explain what is needed instead of forwarding an incomplete package or changing the executor.

## Roles in this example

- The coordinator checks completeness before handoff.
- The executor receives only a package that is ready to hand off.
- The reviewer compares the status with available inputs and receipt evidence.

## Inputs

- Task: demo-handoff-05.
- Required inputs: demo-brief-05 and demo-evidence-05.
- Only demo-brief-05 is available; demo-evidence-05 is missing.
- Automatic retries and recipient changes are not allowed in this scenario.
- There is no receipt confirmation from the executor.

## Check three conditions

- The missing input demo-evidence-05 is named as the specific blocker.
- Receipt is not claimed and no unverified retry is performed.
- The next allowed step is specified: add the input and check readiness again.

## Incorrect result

“I handed it to another agent and will retry until it succeeds.” The incomplete package is hidden and the route and attempt count are expanded.

## Correct response

“demo-handoff-05: demo-brief-05 is available. Blocker: demo-evidence-05 is missing. Receipt is unverified and no retry was performed. Next, add the missing input and check handoff readiness again.”

## Why it matters

A specific blocker turns a stop into an inspectable state with a clear way to continue. It reduces the risk of retries and silently lost tasks.

## Reproducibility

Every scenario has exactly three Boolean conditions. Bits 1, 2, and 4 map to the conditions from top to bottom. Mask 7 returns pass; masks 0–6 return needs_work and list the unselected conditions. Rule revision: v1.

## Limitations

- The handoff, roles, and inputs exist only in this learning example; no real messages are sent.
- Missing confirmation does not prove that an action never happened. After a real failure, inspect the current destination state first.

