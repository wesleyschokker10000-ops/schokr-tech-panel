<?php
// Run inside the panel with /tmp/egg-go.json staged. Existing Go eggs are retained.
require '/app/vendor/autoload.php';
$app = require '/app/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$existing = Pterodactyl\Models\Egg::where('name', 'Go')->first();
if ($existing) { echo 'Go already exists: ' . $existing->id . "\n"; exit; }
$python = Pterodactyl\Models\Egg::where('name', 'like', '%Python%')->firstOrFail();
$file = new Illuminate\Http\UploadedFile('/tmp/egg-go.json', 'egg-go.json', 'application/json', null, true);
$egg = $app->make(Pterodactyl\Services\Eggs\Sharing\EggImporterService::class)->handle($file, $python->nest_id);
echo 'Go imported: ' . $egg->id . "\n";
