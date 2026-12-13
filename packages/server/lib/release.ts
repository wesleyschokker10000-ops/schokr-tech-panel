/** The package version remains authoritative when an existing deployment keeps its configuration file. */
const manifest = (await Bun.file(new URL('../../../package.json', import.meta.url)).json()) as { version: string };
export const APP_VERSION = manifest.version;
