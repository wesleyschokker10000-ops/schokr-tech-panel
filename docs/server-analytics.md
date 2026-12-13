# Server analytics

The server Analytics page requires `servers:view` for that server. It reads the application's stored history and remains available while the server is installing or transferring.

## Collection and retention

One collector runs with the serving application when background jobs are enabled (`jobs.enabled` is not false). It reads panel placement metadata and requests `/api/servers` once per relevant Wings node each minute. Node credentials stay on the backend; server environment/configuration values are not persisted or returned by the analytics API. Collection does not depend on an open console or WebSocket.

Three resolutions are persisted together in the application database:

| Resolution | Retention |
| ---------- | --------- |
| 1 minute   | 48 hours  |
| 15 minutes | 30 days   |
| 1 hour     | 180 days  |

Pruning runs hourly. History begins with the first collected reading; historical measurements from before deployment cannot be reconstructed. Run one collector per database. The serving application's shutdown waits for the collector to stop.

At approximately 430 servers, these bounded tiers retain roughly five million metric buckets at steady state. Allow approximately 1–2 GB of database space plus backups and indexes; actual size depends on values and availability transitions. Include analytics growth when planning database and deployment-backup retention. Server deletion cascades through its metric buckets, state periods, and collection cursor.

## Interpretation

- Offline time comes from an explicit Wings `offline` state. Unreachable/missing nodes and collector gaps are **unknown**, not downtime.
- The availability timeline uses observed state transitions. Collection gaps over 90 seconds become unknown intervals, and stale open periods stop at the last reading plus one minute.
- Uptime is running time divided by observed time; coverage separately reports how much of the requested range was observed.
- Sampling can miss state changes or usage spikes shorter than one minute. Reported peaks are the largest sampled readings, not continuous maxima.
- Traffic uses counter deltas and elapsed time. Node changes, container restarts, counter resets, and gaps do not create artificial traffic spikes. Totals cover measured intervals, not unobserved traffic.
- Limits shown on charts are current allocations; changing resource limits does not rewrite history.
- CSV uses UTC timestamps and raw units. Page timestamps use the browser's local timezone.

`GET /api/tenants/:tenantId/servers/:id/analytics?from=<epoch_ms>&to=<epoch_ms>` bounds the window to 180 days, chooses the appropriate tier, and combines samples into at most 600 chart points while preserving peaks. Unusually fragmented ranges with over 2,000 state changes require a shorter range to keep queries and rendering bounded. Missing metric bins stay null.
