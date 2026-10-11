# Role-aware interaction design

Design the interaction contract before generation when the user asks for it or intends to create a pet. Ask what the character should feel like when approached, what relationship and boundaries it has, and which reactions are welcome or forbidden. Gender, body shape, source IP and “cute” are clues only; they do not determine head pats, shyness, romance or submission.

Use role, temperament, relationship and source material to choose reactions. A self-possessed character may acknowledge, inspect, warn, tease, ignore or object; a brisk or masculine character does not become shy because of a lower-body click. Even a warm character's welcome to contact needs the user's approval. The plan should name upper-body click, lower-body click, idle/free activity and allowed/forbidden AI reactions, then wait for acceptance or edits.

Propose a compact review plan:

| Decision | Ask | Reject when |
| --- | --- | --- |
| Approach | How should the pet respond when approached? | It conflicts with temperament or relationship. |
| Upper-body click | What bounded route should it mean? | It is an unexamined affection shortcut. |
| Lower-body click | What bounded route should it mean? | It assumes blushing, submission or flirtation without approval. |
| Idle activity | Which available free-activity fits the role? | It implies an unsupported custom animation. |
| AI states | Which states are allowed or forbidden? | A state is chosen only because the character is female, cute or humanoid. |

The profile passed to `pet_hatch_start` is bounded to `relationship`, `upperBodyClick` / `lowerBodyClick` (`greet`, `observe`, `head-pat`, `shy`, `phone-call`, `angry`, `confused`, `smug`, `none`), `freeActivity` (`rest-phone`, `rest-tiptoe`, `rest-popsicle`, `rest-looking`) and `forbiddenStates` (`shy`, `star-eyes`, `singing`, `crying`, `angry`, `happy`, `sleepy`, `smug`, `confused`). Choose `head-pat` or `shy` only when explicitly approved. Unsupported actions remain review constraints.

A route that demands a state the same profile forbids is rejected. The profile is applied structurally: the task snapshot and package/install preview carry `interaction`, `interactionOrigin` and `interactionRoutes`. These fields prove what was applied; prompt prose alone does not. New poses, custom animations and states outside the vocabulary are unsupported and must be reported plainly.

Keep the plan visible for review. A role design task can end here; it does not start generation or installation.
