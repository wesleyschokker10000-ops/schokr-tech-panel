<?php
// Run inside the panel container with /tmp/minecraft-java-bootstrap.sh present.
// Saves the exact original egg installer fields before making changes.
require '/app/vendor/autoload.php';
$app = require '/app/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$bootstrap = file_get_contents('/tmp/minecraft-java-bootstrap.sh');
$eggs = Pterodactyl\Models\Egg::query()->where(function ($query) {
    $query->where('name', 'like', '%Forge%')->orWhere('name', 'like', '%Fabric%');
})->get();
$fields = ['script_install', 'script_container', 'script_entry'];
$backup = [];
foreach ($eggs as $egg) $backup[$egg->id] = $egg->only($fields);
file_put_contents('/tmp/altare-minecraft-installers-before.json', json_encode($backup, JSON_PRETTY_PRINT));
foreach ($eggs as $egg) {
    $script = str_replace("\r\n", "\n", $egg->script_install);
    $script = preg_replace('/# Nexus-Schokr adaptive Java installer\n.*?# Nexus-Schokr adaptive Java installer end\n/s', '', $script);
    $script = preg_replace('/^#![^\n]*\n/', '', $script);
    $script = str_replace(['openjdk-17-jdk', ' curl xq '], ['', ' curl '], $script);
    if (stripos($egg->name, 'NeoForge') !== false) {
        $oldRelease = <<<'OLD'
    MC_VERSION="1.$(echo -e ${XML_DATA} | xq -x '/metadata/versioning/release' | cut -d'.' -f1-2)"
OLD;
        $newRelease = <<<'NEW'
    ALTARE_NEO_RELEASE=$(printf '%s' "$XML_DATA" | grep -oE '<release>[^<]+</release>' | sed -e 's#</\?release>##g')
    MC_VERSION=$(printf '%s' "$ALTARE_NEO_RELEASE" | cut -d'.' -f1-2)
    [[ "${ALTARE_NEO_RELEASE%%.*}" -lt 26 ]] && MC_VERSION="1.$MC_VERSION"
NEW;
        $script = str_replace($oldRelease, $newRelease, $script);
        $oldKey = <<<'OLD'
VERSION_KEY=$(echo -n ${MC_VERSION} | cut -d'.' -f2-)
OLD;
        $script = str_replace($oldKey, 'VERSION_KEY="${MC_VERSION#1.}."', $script);
        $oldLookup = <<<'OLD'
  NEOFORGE_VERSION=$(echo -e ${XML_DATA} | xq -x "(/metadata/versioning/versions/*[starts-with(text(), '${VERSION_KEY}')])" | tail -n1)
OLD;
        $newLookup = <<<'NEW'
  NEOFORGE_VERSION=$(printf '%s' "$XML_DATA" | grep -oE '<version>[^<]+</version>' | sed -e 's#</\?version>##g' | awk -v prefix="$VERSION_KEY" 'index($0,prefix)==1' | tail -n1)
NEW;
        $script = str_replace($oldLookup, $newLookup, $script);
    }
    $legacy = 'if [[ $MC_VERSION =~ ^1\.(17|18|19|20|21|22|23) || $FORGE_VERSION =~ ^1\.(17|18|19|20|21|22|23) ]]; then';
    $script = str_replace($legacy, 'if find libraries/net/minecraftforge/forge -name unix_args.txt -print -quit | grep -q .; then', $script);
    $prepared = "#!/bin/bash\n" . $bootstrap . "\n" . $script;
    file_put_contents('/tmp/altare-minecraft-installer-' . $egg->id . '.sh', $prepared);
    if (in_array('--dry-run', $argv, true)) { echo $egg->id . ": prepared\n"; continue; }
    $egg->forceFill([
        'script_install' => $prepared,
        'script_container' => 'eclipse-temurin:25-jdk-noble',
        'script_entry' => 'bash',
    ])->save();
    echo $egg->id . ': ' . $egg->name . " installer updated\n";
}
