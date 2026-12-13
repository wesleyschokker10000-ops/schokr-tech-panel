# Code quality survey — 20 October 2026

Comparison: `94be57c` before the team's update, `1c66424` after it, plus the relay fixes in `6b230fc`. The largest improvement is in financial correctness and enforceable verification. File counts and added lines alone do not demonstrate correctness.

| Area                      | Before                                                     | Now                                                                                                            |
| ------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Financial writes          | Balance and ledger writes spread across routes             | Shared transaction services commit balances, history, and replay results together                              |
| Request retries           | Repeated requests could repeat external or financial work  | Durable operation keys and fingerprints protect the migrated flows; uncertain external actions remain reserved |
| Rewards                   | Mixed Redis presence and account/team state                | SQL presence and durable identity claims, with race and account-churn regressions                              |
| Abuse response            | Heuristics could reset balances or ban users automatically | Signals create review records; staff review and unlock actions are explicit and audited                        |
| Client API                | A large transport and feature module                       | Shared transport with separate typed feature modules                                                           |
| API validation and access | Uneven validation and spending permissions                 | More Zod boundaries, explicit spending permissions, and fresh authorization on streamed events                 |
| Test files                | 39                                                         | 51, an increase of 12 (31%)                                                                                    |
| Quality gates             | Individual package checks                                  | Workspace formatting, lint, strict types, tests, build, coverage, and mutation gates in CI                     |
| Operations                | Deployment assumptions spread across code                  | Runtime, migration, proxy, payment, and rollback requirements documented                                       |

## Evidence

The reviewed release passed 468 backend tests, 134 client tests, and 80 pure economy tests (682 passes; two backend tests skipped). These counts describe the tested release, rather than an estimated coverage percentage for the whole application.

The upstream CI run [39339493664](https://github.com/altaregg/hosting/actions/runs/39339493664) reported:

- 100% statement, branch, function, and line coverage for the pure economy policy package.
- 98.63% mutation score for pure policy (144 mutations killed, two surviving).
- 97.09% mutation score for the selected backend transaction, reward, pocket, referral, and payment services (633 mutations killed, 19 surviving).

Mutation testing deliberately changes executable code and checks whether tests detect those changes. These results provide stronger evidence than a passing happy-path suite, but apply only to the configured files. The threshold is 95%; survivors and excluded code still merit review.

A production-database rehearsal preserved user, team, server, and balance totals. The application passed live authenticated profile, wallet, file-list, and console-stream checks after deployment. Review also caught and fixed missing Wings token renewal and an authentication race in a reconnect test; green CI did not eliminate the need for review.

## Remaining weaknesses

- General application coverage has not been established. The 100% figure covers the pure economy policy package only, and there is no complete browser journey suite across the deployed application.
- SQLite is the tested database path. PostgreSQL and MySQL need isolated transaction and migration conformance tests before claiming equivalent behavior.
- External Pterodactyl actions and local SQL still cross a failure boundary. Server creation/deletion and ambiguous provider outcomes deserve further reconciliation and failure-injection tests. In particular, deletion currently catches a panel error and proceeds to delete the local server record.
- Console events now pass through an authenticated API relay. Rechecking authorization for each event improves revocation behavior, but introduces SQL/Redis work per delivered event. Production-sized log bursts and many simultaneous viewers need a load test.
- Several UI modules remain large: Files is 944 lines, Settings 716, Backups 671, and the console hook 524. More focused components and hooks would make changes easier to review.
- Translation still mutates rendered DOM text. The new race tests help, but a React-owned translation layer would reduce interaction with React updates.
- Production contains historical orphaned rows and six tenant credential records without the encrypted format. The migration preserved them. Cleanup requires reviewed ownership and recovery decisions, rather than automatic deletion.

The code has made a substantial, measurable improvement in transaction safety, security boundaries, and verification. The next work should concentrate on the remaining external-action failure cases, browser integration tests, and measured relay performance.
