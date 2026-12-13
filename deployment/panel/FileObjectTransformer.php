<?php

namespace Pterodactyl\Transformers\Api\Client;

use Carbon\Carbon;
use Illuminate\Support\Arr;

class FileObjectTransformer extends BaseClientTransformer
{
    /**
     * Transform a file object response from the daemon into a standardized response.
     */
    public function transform(array $item): array
    {
        // MIME sniffing can report large or tool-generated archives as generic
        // binary data. Keep the panel's Unarchive action available by filename;
        // Wings still validates the actual archive before extracting anything.
        $mime = Arr::get($item, 'mime', 'application/octet-stream');
        $name = strtolower((string) Arr::get($item, 'name', ''));
        if (Arr::get($item, 'file', true)) {
            foreach (['.zip' => 'application/zip', '.rar' => 'application/vnd.rar', '.7z' => 'application/x-7z-compressed', '.tar' => 'application/x-tar', '.tgz' => 'application/gzip', '.gz' => 'application/gzip', '.bz2' => 'application/x-bzip2', '.xz' => 'application/x-xz'] as $suffix => $archiveMime) {
                if (str_ends_with($name, $suffix)) { $mime = $archiveMime; break; }
            }
        }

        return [
            'name' => Arr::get($item, 'name'),
            'mode' => Arr::get($item, 'mode'),
            'mode_bits' => Arr::get($item, 'mode_bits'),
            'size' => Arr::get($item, 'size'),
            'is_file' => Arr::get($item, 'file', true),
            'is_symlink' => Arr::get($item, 'symlink', false),
            'mimetype' => $mime,
            'created_at' => Carbon::parse(Arr::get($item, 'created', ''))->toAtomString(),
            'modified_at' => Carbon::parse(Arr::get($item, 'modified', ''))->toAtomString(),
        ];
    }

    public function getResourceName(): string
    {
        return 'file_object';
    }
}
