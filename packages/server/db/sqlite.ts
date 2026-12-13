import { AsyncLocalStorage } from 'node:async_hooks';
import type { HeliaDBClient } from './index';

/**
 * SQLite has one connection. Queue root queries as well as transactions so an unrelated request
 * cannot accidentally join another request's transaction and be committed or rolled back with it.
 * Transaction callbacks retain the native handle; PostgreSQL/MySQL use their native connection pools.
 */
export function isolateSqliteClient(raw: HeliaDBClient): HeliaDBClient {
  const transaction = new AsyncLocalStorage<HeliaDBClient>();
  const originals = new WeakMap<object, object>();
  let tail: Promise<unknown> = Promise.resolve();
  const schedule = <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work);
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  const query = (value: unknown): unknown => {
    if (!value || typeof value !== 'object' || !('then' in value) || typeof value.then !== 'function') return value;
    const pending = value as Promise<unknown>;
    let execution: Promise<unknown> | undefined;
    const run = () =>
      (execution ??= transaction.getStore() ? Promise.resolve(pending) : schedule(() => Promise.resolve(pending)));
    const proxy = new Proxy(pending, {
      get(target, property) {
        if (property === 'then') return (...args: Parameters<Promise<unknown>['then']>) => run().then(...args);
        if (property === 'catch') return (...args: Parameters<Promise<unknown>['catch']>) => run().catch(...args);
        if (property === 'finally') return (...args: Parameters<Promise<unknown>['finally']>) => run().finally(...args);
        const member: unknown = Reflect.get(target, property, target);
        return typeof member === 'function' ? member.bind(target) : member;
      },
    });
    originals.set(proxy, pending);
    return proxy;
  };
  return new Proxy(raw, {
    apply(_target, _receiver, args: unknown[]) {
      const handle = transaction.getStore() ?? raw;
      const unwrapped = args.map((arg) => (arg && typeof arg === 'object' ? (originals.get(arg) ?? arg) : arg));
      return query(Reflect.apply(handle, handle, unwrapped));
    },
    get(target, property) {
      if (property === 'begin' || property === 'transaction') {
        return (callback: (tx: HeliaDBClient) => Promise<unknown>) => {
          if (transaction.getStore()) throw new Error('Nested transactions must use a savepoint');
          return schedule(() =>
            raw.begin((handle) => transaction.run(handle as HeliaDBClient, () => callback(handle as HeliaDBClient))),
          );
        };
      }
      if (property === 'unsafe')
        return (...args: unknown[]) => {
          const handle = transaction.getStore() ?? raw;
          return query(Reflect.apply(handle.unsafe, handle, args));
        };
      if (property === 'close') return (...args: unknown[]) => schedule(() => Reflect.apply(raw.close, raw, args));
      const member: unknown = Reflect.get(target, property, target);
      return typeof member === 'function' ? member.bind(target) : member;
    },
  });
}
