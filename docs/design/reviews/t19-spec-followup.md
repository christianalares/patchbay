Original P2: **resolved**. The generic response now distinguishes 403 capability/resource denial from 401 credential rejection. Both retain `CONNECTION_REAUTH_REQUIRED`, durable credential containment, explicit Owner repair, and zero automatic retries.

The updated public fixture asserts distinct messages and zero further dispatch before deliberate Owner reconfirmation. Inspected logs confirm the focused failure case and five existing generic authentication cases passed.

**New Spec findings: 0.** No missing, extra, or incorrect requirements found in the exact delta. H2 remains separate; the final full/cache gate remains pending as planned.

Reviewed clean HEAD `72219b42da43c7e66973cced9fcf5dcb084395ac`. No edits, tests, builds, runtime processes, or tracker actions performed.
