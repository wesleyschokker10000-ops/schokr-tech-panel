import { createHash } from 'node:crypto';
import type { HeliaDBClient } from '../../db';
import { WalletError } from '../wallet/service';

/** Reserve an external action before sending it; an uncertain outcome must never be retried automatically. */
export async function runControlAction(
  client: HeliaDBClient,
  id: string,
  input: unknown,
  execute: () => Promise<void>,
) {
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const fresh = await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    const [previous] = await tx`SELECT fingerprint, status FROM server_control_operations WHERE id = ${id}`;
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new WalletError('Idempotency-Key was already used for another action', 409);
      if (previous.status === 'complete') return false;
      throw new WalletError(
        'This action may already have been sent. Check the console before submitting it again.',
        409,
      );
    }
    await tx`INSERT INTO server_control_operations ${tx([{ id, fingerprint, status: 'pending', createdAt: new Date().toISOString() }])}`;
    return true;
  });
  if (!fresh) return;
  await execute();
  await client`UPDATE server_control_operations SET status = 'complete' WHERE id = ${id}`;
}
