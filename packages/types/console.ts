/** Only Minecraft command verbs are normalized; arbitrary software and argument case stay intact. */
export function isMinecraftEgg(name: string): boolean {
  return /minecraft|paper|spigot|purpur|bukkit|fabric|forge/i.test(name);
}

export function normalizeConsoleCommand(value: string, minecraft: boolean): string {
  const command = value.trim();
  return minecraft ? command.replace(/^\S+/, (verb) => verb.toLowerCase()) : command;
}
