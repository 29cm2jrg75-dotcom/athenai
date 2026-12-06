const clone = value => value === undefined ? undefined : structuredClone(value);
/**
 * Bounded IndexedDB test double: requests are asynchronous, transactions are
 * serialized across connections, writes become visible only on complete, and
 * abort discards the whole transaction. It tests failure protocols, not browser
 * disk durability. The real browser path is checked separately before release.
 */
export function createIndexedDatabaseDouble() {
  const databases = new Map();
  const faults = {failPut:false, abortAfterPut:false, failReadonlyGet:false, failReadwriteGet:false, failOpen:false};
  const statistics = {puts:0, commits:0, aborts:0, transactions:0};
  const failure = name => Object.assign(new Error(name), {name});
  function pump(db) {
    if (db.active || !db.queue.length) return;
    const tx = db.queue.shift(); db.active = tx; tx.active = true; tx.value = clone(db.record); tx.step();
  }
  function connection(db) {
    let closed = false;
    const client = {
      objectStoreNames:{contains:name => db.stores.has(name)},
      createObjectStore(name) { db.stores.add(name); return {}; },
      close() { closed = true; },
      transaction(name, mode) {
        if (closed) throw failure('InvalidStateError');
        if (!db.stores.has(name)) throw failure('NotFoundError');
        const tx = {
          active:false, done:false, error:null, requests:[], mode, value:undefined,
          objectStore() {
            return {
              get(key) { const request = {}; tx.requests.push({type:'get', key, request}); return request; },
              put(value) {
                if (mode !== 'readwrite') throw failure('ReadOnlyError');
                const request = {}; tx.requests.push({type:'put', value:clone(value), request}); return request;
              },
            };
          },
          abort() { tx.finish(false, tx.error || failure('AbortError')); },
          finish(success, error) {
            if (tx.done) return;
            tx.done = true; tx.error = error || null;
            queueMicrotask(() => {
              if (success) {
                if (mode === 'readwrite') { db.record = clone(tx.value); statistics.commits += 1; }
                tx.oncomplete?.({target:tx});
              } else { statistics.aborts += 1; tx.onabort?.({target:tx}); }
              if (db.active === tx) db.active = null;
              else db.queue = db.queue.filter(item => item !== tx);
              pump(db);
            });
          },
          step() {
            queueMicrotask(() => {
              if (tx.done) return;
              const next = tx.requests.shift();
              if (!next) { tx.finish(true); return; }
              const request = next.request;
              try {
                if (next.type === 'get') {
                  if (mode === 'readonly' && faults.failReadonlyGet) { faults.failReadonlyGet = false; throw failure('UnknownError'); }
                  if (mode === 'readwrite' && faults.failReadwriteGet) { faults.failReadwriteGet = false; throw failure('UnknownError'); }
                  request.result = next.key === 'current' ? clone(tx.value) : undefined;
                } else {
                  statistics.puts += 1;
                  if (faults.failPut) { faults.failPut = false; throw failure('QuotaExceededError'); }
                  tx.value = clone(next.value); request.result = next.value.id;
                }
                request.onsuccess?.({target:request});
                if (next.type === 'put' && faults.abortAfterPut) {
                  faults.abortAfterPut = false;
                  tx.finish(false, failure('AbortError'));
                  return;
                }
                tx.step();
              } catch (error) {
                request.error = error; tx.error = error;
                request.onerror?.({target:request}); tx.onerror?.({target:tx}); tx.finish(false, error);
              }
            });
          },
        };
        statistics.transactions += 1; db.queue.push(tx); queueMicrotask(() => pump(db)); return tx;
      },
    };
    db.connections.push(client);
    return client;
  }
  const indexedDB = {
    open(name) {
      const request = {};
      queueMicrotask(() => {
        if (faults.failOpen) { faults.failOpen = false; request.error = failure('SecurityError'); request.onerror?.(); return; }
        const isNew = !databases.has(name);
        if (isNew) databases.set(name, {record:undefined, stores:new Set(), queue:[], active:null, connections:[]});
        request.result = connection(databases.get(name));
        if (isNew) request.onupgradeneeded?.({target:request});
        request.onsuccess?.({target:request});
      });
      return request;
    },
  };
  return {indexedDB, faults, statistics, databases};
}

