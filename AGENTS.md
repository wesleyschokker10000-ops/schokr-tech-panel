# Release convention

The application is Heliactyl Next. The versioning baseline is **20.11.0**; the root `package.json` holds the current release version.

The current release codename is **Copper Point**, stored in the root manifest's `codename` field. Retain it across patch releases until the user requests a new codename.

For each subsequent application update, increment the patch version once using `bun run release:patch` (20.11.0 → 20.11.1 → 20.11.2). Keep the root and workspace package versions, example configuration, module manifests, and lockfile synchronized with that command. Use `--dry-run` to preview a bump. A larger version change requires the user's instruction.

Commit the release changes before the final production build: the footer embeds the exact Git commit at build time. Build archives without Git must supply `APP_COMMIT` as the full source commit SHA. Publish the build from that committed source, and report the deployed version and commit.
