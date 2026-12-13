import type { AddonInventory, AddonPlan, AddonSoftware, AddonVersion } from '@heliactyl/types/addons';
import { AddonError, catalog, catalogId, compatible, getVersion, selectedFile, versions } from './catalog';
import { AddonNode, boundedBytes, clearFingerprints, operationDirectory, sha512 } from './server';

export async function buildPlan(
  id: string,
  sw: AddonSoftware,
  game: string,
  installed: AddonInventory,
): Promise<AddonPlan> {
  if (!installed.complete)
    throw new AddonError('Some files could not be inspected. Refresh the installed list before changing add-ons.', 409);
  const selected = new Map<string, AddonVersion>();
  const visiting = new Set<string>();
  async function visit(v: AddonVersion) {
    if (!compatible(v, sw, game)) throw new AddonError(`${v.name} does not support ${sw.label} ${game}.`, 422);
    selectedFile(v);
    const metadata = await catalog<{ server_side?: string }>(`/project/${catalogId(v.projectId)}`);
    if (metadata.server_side === 'unsupported')
      throw new AddonError(`${v.name} is client-only and cannot be installed on a server.`, 422);
    const previous = selected.get(v.projectId);
    if (previous && previous.id !== v.id) throw new AddonError('These dependencies require conflicting versions.', 422);
    if (visiting.has(v.id) || previous) return;
    if (selected.size >= 20)
      throw new AddonError('This project has too many dependencies for an automatic installation.', 422);
    selected.set(v.projectId, v);
    visiting.add(v.id);
    for (const dep of v.dependencies.filter((d) => d.type === 'required')) {
      const existing = installed.items.find((i) =>
        dep.versionId
          ? i.version?.id === dep.versionId
          : dep.projectId && i.version?.projectId === dep.projectId && compatible(i.version, sw, game),
      );
      if (existing) continue;
      const next = dep.versionId
        ? await getVersion(dep.versionId)
        : dep.projectId
          ? (await versions(dep.projectId, sw, game)).find((candidate) => candidate.channel === 'release')
          : null;
      if (!next)
        throw new AddonError(
          'A required dependency has no compatible release. Install its supported version manually first.',
          422,
        );
      if (dep.projectId && next.projectId !== dep.projectId) throw new AddonError('Invalid dependency metadata.', 422);
      await visit(next);
    }
    visiting.delete(v.id);
  }
  await visit(await getVersion(id));
  const all = [...selected.values()];
  const effective = [
    ...installed.items.flatMap((i) => (i.version && !selected.has(i.version.projectId) ? [i.version] : [])),
    ...all,
  ];
  for (const v of effective)
    for (const dep of v.dependencies) {
      const candidates = effective.filter((e) =>
        dep.versionId ? e.id === dep.versionId : dep.projectId && e.projectId === dep.projectId,
      );
      if (dep.type === 'incompatible' && candidates.length)
        throw new AddonError(`${v.name} conflicts with an installed add-on. Remove the conflicting add-on first.`, 422);
      if (dep.type === 'required' && dep.versionId && !candidates.length)
        throw new AddonError(`This change would break a pinned dependency of ${v.name}.`, 422);
    }
  // Dependencies first; all files are staged before any installed JAR is moved.
  all.reverse();
  return {
    versions: all.filter((v) => !installed.items.some((i) => i.version?.id === v.id)),
    warnings: all.some((v) => v.channel !== 'release') ? ['This selection includes a pre-release build.'] : [],
  };
}
export async function install(node: AddonNode, sw: AddonSoftware, plan: AddonPlan, installed: AddonInventory) {
  if (!plan.versions.length) return { ok: true, backupDirectory: null };
  await node.readyForChanges();
  const directory = operationDirectory();
  await node.mkdir('/', directory);
  if (!(await node.list('/')).some((f) => f.name === sw.kind && !f.file && !f.symlink)) await node.mkdir('/', sw.kind);
  const moved: { from: string; to: string }[] = [];
  const published: { from: string; to: string }[] = [];
  const destinations = new Set<string>();
  try {
    let total = 0;
    for (const v of plan.versions) {
      const f = selectedFile(v);
      total += f.size;
      if (total > 256 * 1024 * 1024) throw new AddonError('This installation exceeds the supported total size.', 422);
      if (destinations.has(f.name.toLowerCase())) throw new AddonError('Two projects use the same filename.', 409);
      destinations.add(f.name.toLowerCase());
      const collision = installed.items.find(
        (i) => i.filename.toLowerCase() === f.name.toLowerCase() && i.version?.projectId !== v.projectId,
      );
      if (collision)
        throw new AddonError(`A different file named ${f.name} already exists. Rename it in Files first.`, 409);
      const bytes = await boundedBytes(
        await fetch(f.url, { redirect: 'error', signal: AbortSignal.timeout(20_000) }),
        f.size,
      );
      if (bytes.length !== f.size || sha512(bytes) !== f.sha512 || bytes[0] !== 0x50 || bytes[1] !== 0x4b)
        throw new AddonError('Download verification failed; installed files have not been changed.', 502);
      await node.command(`/files/write?file=${encodeURIComponent(`${directory}/${f.name}`)}`, bytes);
      // Verify what the node actually stored before changing existing files.
      if ((await node.hash(`/${directory}/${f.name}`, f.size)).hash !== f.sha512)
        throw new AddonError('The node did not store the complete download.', 502);
    }
    await node.readyForChanges();
    // Refresh names/stat data to catch simultaneous uploads through Files/SFTP.
    const current = await node.list(`/${sw.kind}`);
    for (const v of plan.versions) {
      const f = selectedFile(v);
      for (const old of installed.items.filter((i) => i.version?.projectId === v.projectId)) {
        const now = current.find((e) => e.name === old.filename);
        if (
          !now ||
          now.symlink ||
          now.size !== old.size ||
          (await node.hash(`/${sw.kind}/${old.filename}`, old.size)).hash !== old.sha512
        )
          throw new AddonError('An installed file changed. Refresh and try again.', 409);
      }
      if (
        current.some(
          (e) =>
            e.name.toLowerCase() === f.name.toLowerCase() &&
            !installed.items.some((i) => i.filename === e.name && i.version?.projectId === v.projectId),
        )
      )
        throw new AddonError('A file appeared with the same name. Refresh and try again.', 409);
    }
    let oldIndex = 0;
    for (const v of plan.versions) {
      for (const old of installed.items.filter((i) => i.version?.projectId === v.projectId)) {
        const move = { from: `${sw.kind}/${old.filename}`, to: `${directory}/previous-${oldIndex++}-${old.filename}` };
        await node.rename(move.from, move.to);
        moved.push(move);
      }
    }
    for (const v of plan.versions) {
      const name = selectedFile(v).name;
      const move = { from: `${directory}/${name}`, to: `${sw.kind}/${name}` };
      await node.rename(move.from, move.to);
      published.push(move);
    }
    clearFingerprints(node);
    if (!moved.length) await node.remove(directory).catch(() => {});
    return { ok: true, backupDirectory: moved.length ? directory : null };
  } catch (error) {
    let rollbackFailed = false;
    for (const m of published.toReversed())
      await node.rename(m.to, m.from).catch(() => {
        rollbackFailed = true;
      });
    for (const m of moved.toReversed())
      await node.rename(m.to, m.from).catch(() => {
        rollbackFailed = true;
      });
    clearFingerprints(node);
    if (rollbackFailed)
      throw new AddonError(
        `The node disconnected during recovery. Previous JARs are preserved in /${directory}; check Files before starting the server.`,
        502,
      );
    // Only remove staging after all original JARs have been recovered.
    await node.remove(directory).catch(() => {});
    throw error;
  }
}
export async function uninstall(node: AddonNode, sw: AddonSoftware, installed: AddonInventory, filename: string) {
  const target = installed.items.find((i) => i.filename === filename && i.project && i.version);
  if (!target?.version || !target.sha512)
    throw new AddonError('Only recognized installed JARs can be removed here. Use Files for other files.', 422);
  if (!installed.complete) throw new AddonError('Complete the installed file scan before uninstalling.', 409);
  const dependents = installed.items.filter(
    (i) =>
      i.filename !== filename &&
      i.version?.dependencies.some(
        (d) =>
          d.type === 'required' && (d.versionId === target.version!.id || d.projectId === target.version!.projectId),
      ),
  );
  if (dependents.length)
    throw new AddonError(
      `Remove dependent add-ons first: ${dependents.map((i) => i.project?.title ?? i.filename).join(', ')}.`,
      409,
    );
  await node.readyForChanges();
  if ((await node.hash(`/${sw.kind}/${filename}`, target.size)).hash !== target.sha512)
    throw new AddonError('This file changed. Refresh and try again.', 409);
  const dir = operationDirectory();
  await node.mkdir('/', dir);
  await node.rename(`${sw.kind}/${filename}`, `${dir}/${filename}`);
  clearFingerprints(node);
  return { ok: true, backupDirectory: dir };
}
