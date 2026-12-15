import * as firebase from 'firebase/database';

export type {
  Database,
  DatabaseReference,
  DataSnapshot,
  TransactionResult,
  Unsubscribe,
} from 'firebase/database';

/** Local previews never initialize a Firebase Realtime Database instance. */
const USE_DATABASE_EMULATOR = import.meta.env?.VITE_CAP125_DATABASE_EMULATOR === 'true';
export const IS_LOCAL_PREVIEW = !USE_DATABASE_EMULATOR && (Boolean(import.meta.env?.DEV) || (
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname)
));
const emulatorDatabases = new WeakSet<firebase.Database>();

export const LOCAL_DATABASE_STORAGE_KEY = 'cap125-local-db-v1';
const LOCK_NAME = `${LOCAL_DATABASE_STORAGE_KEY}:write`;
const localDatabase = {} as firebase.Database;
const localPaths = new WeakMap<object, string>();
let mutationQueue: Promise<unknown> = Promise.resolve();
let pushSequence = 0;

interface LocalListener {
  path: string;
  callback: (snapshot: firebase.DataSnapshot) => unknown;
  cancel?: (error: Error) => unknown;
  onlyOnce: boolean;
  active: boolean;
}

const listeners = new Set<LocalListener>();

function normalizePath(path = ''): string {
  return path.split('/').filter(Boolean).join('/');
}

function copy(value: unknown): unknown {
  if (value === undefined) throw new Error('Local database cannot store undefined.');
  return JSON.parse(JSON.stringify(value)) as unknown;
}

function readRoot(): unknown {
  const stored = localStorage.getItem(LOCAL_DATABASE_STORAGE_KEY);
  return stored === null ? null : JSON.parse(stored) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function readPath(root: unknown, path: string): unknown {
  if (path === '.info/serverTimeOffset') return 0;
  if (path === '.info/connected') return true;
  let current = root;
  for (const segment of path.split('/').filter(Boolean)) {
    if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, segment)) return null;
    current = current[segment];
  }
  return current ?? null;
}

function writePath(root: unknown, segments: string[], value: unknown): unknown {
  if (segments.length === 0) return value;
  const [head, ...tail] = segments;
  const branch: Record<string, unknown> = isRecord(root) ? { ...root } : {};
  const child = writePath(readPath(root, head), tail, value);
  if (child === null) delete branch[head];
  else Object.defineProperty(branch, head, { value: child, writable: true, enumerable: true, configurable: true });
  return Object.keys(branch).length ? branch : null;
}

function localReference(path: string): firebase.DatabaseReference {
  const reference = {
    key: path ? path.split('/').at(-1)! : null,
    get parent() {
      return path ? localReference(path.split('/').slice(0, -1).join('/')) : null;
    },
    get root() { return localReference(''); },
    get ref() { return reference; },
    toString: () => `local://${LOCAL_DATABASE_STORAGE_KEY}/${path}`,
    toJSON: () => `local://${LOCAL_DATABASE_STORAGE_KEY}/${path}`,
    isEqual: (other: firebase.Query) => localPaths.get(other) === path,
  };
  localPaths.set(reference, path);
  return reference as unknown as firebase.DatabaseReference;
}

function requiredPath(reference: firebase.Query): string {
  const path = localPaths.get(reference);
  if (path === undefined) {
    throw new Error('Local preview rejected an external database reference.');
  }
  return path;
}

function snapshot(path: string, source: unknown): firebase.DataSnapshot {
  const value = copy(source ?? null);
  const keys = isRecord(value) ? Object.keys(value).filter((key) => value[key] != null).sort() : [];
  return {
    ref: localReference(path),
    key: path ? path.split('/').at(-1)! : null,
    priority: null,
    size: keys.length,
    exists: () => value !== null,
    val: () => copy(value),
    exportVal: () => copy(value),
    toJSON: () => copy(value),
    child: (childPath: string) => snapshot(normalizePath(`${path}/${childPath}`), readPath(value, normalizePath(childPath))),
    hasChild: (childPath: string) => readPath(value, normalizePath(childPath)) !== null,
    hasChildren: () => keys.length > 0,
    forEach: (action: (child: firebase.IteratedDataSnapshot) => boolean | void) => {
      for (const key of keys) {
        const child = snapshot(normalizePath(`${path}/${key}`), readPath(value, key));
        if (action(child as firebase.IteratedDataSnapshot) === true) return true;
      }
      return false;
    },
  } as unknown as firebase.DataSnapshot;
}

function enqueueListener(listener: LocalListener, root: unknown): void {
  const next = snapshot(listener.path, readPath(root, listener.path));
  queueMicrotask(() => {
    if (!listener.active) return;
    if (listener.onlyOnce) {
      listener.active = false;
      listeners.delete(listener);
    }
    listener.callback(next);
  });
}

function pathsOverlap(first: string, second: string): boolean {
  return !first || !second || first === second || first.startsWith(`${second}/`) || second.startsWith(`${first}/`);
}

function saveRoot(root: unknown, changedPath: string): void {
  const serialized = JSON.stringify(root);
  if (localStorage.getItem(LOCAL_DATABASE_STORAGE_KEY) === serialized) return;
  localStorage.setItem(LOCAL_DATABASE_STORAGE_KEY, serialized);
  for (const listener of listeners) {
    if (pathsOverlap(listener.path, changedPath)) enqueueListener(listener, root);
  }
}

/** Serialize every write, including ancestor writes, across this tab and other tabs. */
function mutate<T>(operation: () => T): Promise<T> {
  const task = mutationQueue.then(() => {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return navigator.locks.request(LOCK_NAME, operation);
    }
    return operation();
  });
  mutationQueue = task.then(() => undefined, () => undefined);
  return task;
}

if (IS_LOCAL_PREVIEW && typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== LOCAL_DATABASE_STORAGE_KEY) return;
    try {
      const root = event.key === null || event.newValue === null ? null : JSON.parse(event.newValue) as unknown;
      const previous = event.oldValue === null ? null : JSON.parse(event.oldValue) as unknown;
      for (const listener of listeners) {
        if (event.key === null || JSON.stringify(readPath(previous, listener.path)) !== JSON.stringify(readPath(root, listener.path))) {
          enqueueListener(listener, root);
        }
      }
    } catch (error) {
      for (const listener of listeners) listener.cancel?.(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export const getDatabase: typeof firebase.getDatabase = (app, url) => {
  if (IS_LOCAL_PREVIEW) return localDatabase;
  const database = firebase.getDatabase(app, url);
  if (USE_DATABASE_EMULATOR && !emulatorDatabases.has(database)) {
    firebase.connectDatabaseEmulator(database, '127.0.0.1', 9000);
    emulatorDatabases.add(database);
  }
  return database;
};

export const ref: typeof firebase.ref = (database, path) => {
  return IS_LOCAL_PREVIEW ? localReference(normalizePath(path)) : firebase.ref(database, path);
};

export const get: typeof firebase.get = (query) => {
  if (!IS_LOCAL_PREVIEW) return firebase.get(query);
  return Promise.resolve().then(() => {
    const path = requiredPath(query);
    return snapshot(path, readPath(readRoot(), path));
  });
};

export const set: typeof firebase.set = (reference, value) => {
  if (!IS_LOCAL_PREVIEW) return firebase.set(reference, value);
  const path = requiredPath(reference);
  const isolatedValue = copy(value);
  return mutate(() => saveRoot(writePath(readRoot(), path.split('/').filter(Boolean), isolatedValue), path));
};

/** Apply all relative paths as one write, just like an RTDB multi-path update. */
export const update: typeof firebase.update = (reference, values) => {
  if (!IS_LOCAL_PREVIEW) return firebase.update(reference, values);
  const path = requiredPath(reference);
  const isolated = copy(values) as Record<string, unknown>;
  return mutate(() => {
    let root = readRoot();
    for (const [child, value] of Object.entries(isolated)) {
      root = writePath(root, normalizePath(`${path}/${child}`).split('/').filter(Boolean), value);
    }
    saveRoot(root, path);
  });
};

export function onValue(query: firebase.Query, callback: (snapshot: firebase.DataSnapshot) => unknown, cancelCallback?: (error: Error) => unknown): firebase.Unsubscribe;
export function onValue(query: firebase.Query, callback: (snapshot: firebase.DataSnapshot) => unknown, options: firebase.ListenOptions): firebase.Unsubscribe;
export function onValue(query: firebase.Query, callback: (snapshot: firebase.DataSnapshot) => unknown, cancelCallback: (error: Error) => unknown, options: firebase.ListenOptions): firebase.Unsubscribe;
export function onValue(
  query: firebase.Query,
  callback: (snapshot: firebase.DataSnapshot) => unknown,
  cancelOrOptions?: ((error: Error) => unknown) | firebase.ListenOptions,
  options?: firebase.ListenOptions,
): firebase.Unsubscribe {
  if (!IS_LOCAL_PREVIEW) {
    if (typeof cancelOrOptions === 'function') {
      return options ? firebase.onValue(query, callback, cancelOrOptions, options) : firebase.onValue(query, callback, cancelOrOptions);
    }
    return cancelOrOptions ? firebase.onValue(query, callback, cancelOrOptions) : firebase.onValue(query, callback);
  }
  const cancel = typeof cancelOrOptions === 'function' ? cancelOrOptions : undefined;
  const listener: LocalListener = {
    path: requiredPath(query), callback, cancel,
    onlyOnce: (typeof cancelOrOptions === 'object' ? cancelOrOptions : options)?.onlyOnce === true,
    active: true,
  };
  listeners.add(listener);
  try {
    enqueueListener(listener, readRoot());
  } catch (error) {
    listeners.delete(listener);
    listener.active = false;
    if (cancel) queueMicrotask(() => cancel(error instanceof Error ? error : new Error(String(error))));
    else throw error;
  }
  return () => { listener.active = false; listeners.delete(listener); };
}

export const runTransaction: typeof firebase.runTransaction = (reference, update, options) => {
  if (!IS_LOCAL_PREVIEW) return firebase.runTransaction(reference, update, options);
  const path = requiredPath(reference);
  return mutate(() => {
    const root = readRoot();
    const current = readPath(root, path);
    const proposed: unknown = update(copy(current));
    const committed = proposed !== undefined;
    const next = committed ? copy(proposed) : current;
    if (committed) saveRoot(writePath(root, path.split('/').filter(Boolean), next), path);
    return {
      committed,
      snapshot: snapshot(path, next),
      toJSON: () => ({ committed, snapshot: copy(next) }),
    } as firebase.TransactionResult;
  });
};

/** The reference is available immediately; awaiting it waits for the local write. */
export const push: typeof firebase.push = (parent, value) => {
  if (!IS_LOCAL_PREVIEW) return firebase.push(parent, value);
  const parentPath = requiredPath(parent);
  const random = crypto.randomUUID().replaceAll('-', '');
  const key = `local_${Date.now().toString(36)}_${(++pushSequence).toString(36)}_${random}`;
  const result = localReference(normalizePath(`${parentPath}/${key}`));
  const completion = value === undefined ? Promise.resolve(result) : set(result, value).then(() => result);
  const thenable = {
    ...result,
    then: completion.then.bind(completion),
    catch: completion.catch.bind(completion),
  } as firebase.ThenableReference;
  localPaths.set(thenable, requiredPath(result));
  return thenable;
};

/** Clears only the isolated preview database, never production or other app storage. */
export function resetLocalDatabase(): Promise<void> {
  if (!IS_LOCAL_PREVIEW) return Promise.reject(new Error('Database reset is only available in local preview.'));
  return mutate(() => {
    localStorage.removeItem(LOCAL_DATABASE_STORAGE_KEY);
    for (const listener of listeners) enqueueListener(listener, null);
  });
}
