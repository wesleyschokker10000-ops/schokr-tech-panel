<?php

namespace Pterodactyl\Http\Controllers\Api\Application\Servers;

use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;
use Pterodactyl\Models\Allocation;
use Pterodactyl\Http\Requests\Api\Application\Servers\ServerWriteRequest;
use Pterodactyl\Repositories\Wings\DaemonTransferRepository;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Pterodactyl\Models\Server;
use Pterodactyl\Http\Controllers\Admin\Servers\ServerTransferController;
use Pterodactyl\Http\Controllers\Api\Application\ApplicationApiController;
use Pterodactyl\Http\Requests\Api\Application\Servers\TransferServerRequest;

class Nexus-SchokrServerTransferController extends ApplicationApiController
{
    // Let Wings stop the stream and report failure through its normal callback,
    // which releases destination allocations and preserves the source files.
    public function cancel(ServerWriteRequest $request, Server $server, DaemonTransferRepository $daemon): JsonResponse
    {
        if (is_null($server->transfer)) {
            throw new ConflictHttpException('This server is no longer transferring.');
        }
        $daemon->setServer($server)->getHttpClient()->delete(sprintf('/api/servers/%s/transfer', $server->uuid));
        return new JsonResponse(['status' => 'cancelling'], JsonResponse::HTTP_ACCEPTED);
    }

    public function transfer(
        TransferServerRequest $request,
        Server $server,
        ServerTransferController $transfers,
    ): JsonResponse {
        $data = $request->validated();
        $nodeId = (int) $data['node_id'];
        if ($nodeId === (int) $server->node_id) {
            throw ValidationException::withMessages(['node_id' => 'Choose another node.']);
        }

        $ids = array_merge([(int) $data['allocation_id']], array_map('intval', $data['allocation_additional'] ?? []));
        if (count($ids) !== count(array_unique($ids))) {
            throw ValidationException::withMessages(['allocation_id' => 'Allocations must be distinct.']);
        }
        $free = Allocation::query()
            ->where('node_id', $nodeId)
            ->whereNull('server_id')
            ->whereIn('id', $ids)
            ->count();
        if ($free !== count($ids)) {
            throw ValidationException::withMessages(['allocation_id' => 'All target allocations must be free on the selected node.']);
        }

        $transfers->transfer($request, $server);
        return new JsonResponse(['status' => 'started'], JsonResponse::HTTP_ACCEPTED);
    }
}
