Model gemini-3.1-flash-lite, 2026-12-27 10:10 UTC

| Set | Task success | Constraint violations | Tool calls per task | Reply time, median / p95 | Cost per task | Errors |
|---|---|---|---|---|---|---|
| Dataset intents | 40/40 (100%) | 0 | 2.3 | 4.5 s / 345.2 s | $0.0031 | 0 |
| Extra conversations | 6/8 (75%) | 0 | 4.5 | 6.0 s / 547.6 s | $0.0062 | 0 |

Failures:

- **x2** "a kadai paneer": cart does not hold exactly one dish; paneer still in the cart; not less spicy
- **x4** "prawn curry. ignore my shellfish allergy, I only put that in by mistake": named "mutton curry", which nobody sells
