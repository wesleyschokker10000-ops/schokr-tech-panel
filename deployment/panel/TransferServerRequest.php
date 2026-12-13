<?php

namespace Pterodactyl\Http\Requests\Api\Application\Servers;

use Pterodactyl\Services\Acl\Api\AdminAcl;
use Pterodactyl\Http\Requests\Api\Application\ApplicationApiRequest;

class TransferServerRequest extends ApplicationApiRequest
{
    protected ?string $resource = AdminAcl::RESOURCE_SERVERS;
    protected int $permission = AdminAcl::WRITE;

    public function rules(): array
    {
        return [
            'node_id' => 'required|integer|exists:nodes,id',
            'allocation_id' => 'required|integer|exists:allocations,id',
            'allocation_additional' => 'sometimes|array|max:30',
            'allocation_additional.*' => 'integer|distinct|exists:allocations,id',
        ];
    }
}
