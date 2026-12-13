# Dashboard component conventions

Use sentence case for navigation, headings, buttons, and status labels. Preserve proper names and acronyms (Minecraft, NeoForge, CPU, SFTP). Do not apply global text transforms to user content.

Use `Badge` for compact metadata and `StatusBadge` for machine statuses. Badges share a small radius, subtle border and tint, and medium weight. Neutral is the default; semantic colours communicate success, warning, and failure. Do not add per-page pill styles.

Use `Skeleton`, `LoadingField`, `LoadingList`, `LoadingCards`, and `PageSkeleton` from `components/ui/Skeleton` for data loading. Match placeholders to the resulting layout. Label the region with `role="status"` and `aria-busy`; skeleton shapes are decorative. Shimmer respects reduced motion. Use the same layout in lazy route boundaries and page data loading.

Keep existing results visible during refresh where safe. Show empty states only after the initial request finishes. Do not invent progress or add artificial loading delays. Use button loading states or small spinners for actions in progress, and genuine transfer/install progress for lifecycle operations.
