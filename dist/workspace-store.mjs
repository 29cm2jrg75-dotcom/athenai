/**
 * One browser-local authority for the synthetic workspace and its recovery copy.
 * All mutable fields live in one IndexedDB record and one readwrite transaction.
 * This module never writes to localStorage, contacts a server, or rewrites input.
 */
export const WORKSPACE_DATABASE = 'athenos.handoff.workspace.v3';
export const WORKSPACE_STORAGE_VERSION = 1;

const STORE = 'workspace';
const KEY = 'current';

export class WorkspaceStorageError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'WorkspaceStorageError';
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

function storageError(code, message, cause) {
  return cause instanceof WorkspaceStorageError ? cause : new WorkspaceStorageError(code, message, cause);
}

/**
 * validate receives the parsed JSON and returns {ok:boolean, errors:string[]}.
 * initialize / commit return a receipt, never silently retry a mutation.
 * A committed_unverified receipt means the transaction completed, but a separate
 * read did not prove the same revision. Call read() before deciding what to do.
 */
export function createWorkspaceStore({
  indexedDB = globalThis.indexedDB,
  dbName = WORKSPACE_DATABASE,
  validate,
  maxBytes = 3_000_000,
} = {}) {
  if (typeof dbName !== 'string' || !dbName.trim() || dbName.length > 200) throw new TypeError('Invalid workspace database name.');
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('Invalid workspace size limit.');
  if (validate !== undefined && typeof validate !== 'function') throw new TypeError('Invalid workspace validator.');
  let connection = null;
  let opening = null;
  let closed = false;
  let versionChanged = false;

  function inspect(raw) {
    try {
      const value = JSON.parse(raw);
      if (!value || typeof value !== 'object' || Array.isArray(value)) return {valid:false, errors:['Реестр должен быть JSON-объектом.']};
      const result = validate ? validate(value) : {ok:true, errors:[]};
      if (!result || result.ok !== true) return {valid:false, errors:Array.isArray(result?.errors) ? result.errors.map(String).slice(0, 50) : ['Проверка реестра не завершена.']};
      return {valid:true, errors:[]};
    } catch (error) {
      return {valid:false, errors:[String(error?.message || 'JSON не прошёл проверку.')]};
    }
  }

  function text(raw, name, nullable = false) {
    if (nullable && raw === null) return;
    if (typeof raw !== 'string') throw new WorkspaceStorageError('STORAGE_INPUT', `${name}: ожидается исходный текст.`);
    if (new TextEncoder().encode(raw).byteLength > maxBytes) throw new WorkspaceStorageError('STORAGE_SIZE', `${name}: превышен локальный лимит размера.`);
  }

  function clockValue(clock) {
    if (!Number.isSafeInteger(clock) || clock < 0) throw new WorkspaceStorageError('STORAGE_CLOCK', 'Некорректное значение учебных часов.');
  }

  function envelope(record) {
    if (!record || record.id !== KEY || record.schema_version !== WORKSPACE_STORAGE_VERSION
      || !Number.isSafeInteger(record.revision) || record.revision < 1
      || typeof record.raw !== 'string' || !(record.backup_raw === null || typeof record.backup_raw === 'string')
      || !Number.isSafeInteger(record.clock) || record.clock < 0
      || !['legacy', 'seed'].includes(record.origin)) {
      throw new WorkspaceStorageError('STORAGE_CORRUPT', 'Метаданные локального реестра повреждены; автоматическая замена остановлена.');
    }
    return record;
  }

  function snapshot(record) {
    const stored = envelope(record), result = inspect(stored.raw);
    return {
      raw:stored.raw, backupRaw:stored.backup_raw, revision:stored.revision,
      clock:stored.clock, origin:stored.origin,
      valid:result.valid, recoveryRaw:result.valid ? null : stored.raw,
      validationErrors:[...result.errors],
    };
  }

  async function open() {
    if (closed) throw new WorkspaceStorageError('STORAGE_CLOSED', 'Локальное хранилище закрыто.');
    if (versionChanged) throw new WorkspaceStorageError('STORAGE_VERSION_CHANGED', 'Версия хранилища изменилась в другой вкладке. Перезагрузите страницу.');
    if (connection) return connection;
    if (opening) return opening;
    if (!indexedDB || typeof indexedDB.open !== 'function') throw new WorkspaceStorageError('STORAGE_UNAVAILABLE', 'IndexedDB недоступна. Сохранение не подтверждено; доступен экспорт исходных данных.');
    opening = new Promise((resolve, reject) => {
      let request, settled = false;
      const fail = error => {
        if (settled) return;
        settled = true;
        reject(storageError('STORAGE_OPEN_FAILED', 'Не удалось открыть локальное хранилище.', error));
      };
      try { request = indexedDB.open(dbName, WORKSPACE_STORAGE_VERSION); } catch (error) { fail(error); return; }
      request.onupgradeneeded = () => {
        try {
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, {keyPath:'id'});
        } catch (error) {
          try { request.transaction?.abort(); } catch { /* The failed upgrade is not a successful migration. */ }
          fail(error);
        }
      };
      request.onblocked = () => fail(new WorkspaceStorageError('STORAGE_BLOCKED', 'Открытие хранилища заблокировано другой вкладкой. Закройте старую версию и перезагрузите страницу.'));
      request.onerror = () => fail(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (settled || closed || versionChanged) { db.close(); if (!settled) fail(new WorkspaceStorageError('STORAGE_CLOSED', 'Локальное хранилище закрыто.')); return; }
        db.onversionchange = () => { versionChanged = true; db.close(); if (connection === db) connection = null; };
        db.onclose = () => { if (connection === db) connection = null; };
        connection = db; settled = true; resolve(db);
      };
    });
    try { return await opening; } finally { opening = null; }
  }

  async function transaction(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, value, reason = null, settled = false;
      const fail = error => {
        if (settled) return;
        settled = true;
        reject(storageError('STORAGE_TRANSACTION_FAILED', 'Транзакция хранилища не завершена; новая запись не подтверждена.', error));
      };
      try { tx = db.transaction(STORE, mode); } catch (error) { fail(error); return; }
      const abort = error => {
        reason = storageError('STORAGE_TRANSACTION_FAILED', 'Изменение реестра отменено.', error);
        try { tx.abort(); } catch { fail(reason); }
      };
      tx.oncomplete = () => { if (!settled) { settled = true; resolve(value); } };
      tx.onabort = () => fail(reason || tx.error);
      tx.onerror = () => { if (!reason) reason = tx.error; };
      let get;
      try { get = tx.objectStore(STORE).get(KEY); } catch (error) { abort(error); return; }
      get.onerror = () => { if (!reason) reason = get.error; };
      get.onsuccess = () => {
        try {
          value = work(get.result, next => {
            const put = tx.objectStore(STORE).put(next);
            put.onerror = () => { if (!reason) reason = put.error; };
          });
        } catch (error) { abort(error); }
      };
    });
  }

  async function read() {
    const record = await transaction('readonly', value => value === undefined ? null : envelope(value));
    return record === null ? null : snapshot(record);
  }

  async function verifyCommit(record, extras = {}) {
    try {
      const observed = await read();
      if (!observed || observed.revision !== record.revision || observed.raw !== record.raw
        || observed.backupRaw !== record.backup_raw || observed.clock !== record.clock || observed.origin !== record.origin) {
        return {status:'committed_unverified', committedRevision:record.revision, snapshot:observed,
          error:{code:'STORAGE_READBACK_CHANGED', message:'Транзакция завершена, но повторное чтение обнаружило другое состояние. Перечитайте реестр перед следующим действием.'}, ...extras};
      }
      return {status:'confirmed', committedRevision:record.revision, snapshot:observed, ...extras};
    } catch (error) {
      return {status:'committed_unverified', committedRevision:record.revision, snapshot:null,
        error:{code:'STORAGE_READBACK_FAILED', message:'Транзакция завершена, но контрольное чтение не удалось. Не повторяйте действие до проверки состояния.', causeCode:error?.code || error?.name || 'UNKNOWN'}, ...extras};
    }
  }

  async function initialize({legacyRaw = null, legacyBackupRaw = null, seedRaw, clock = 0} = {}) {
    const outcome = await transaction('readwrite', (current, write) => {
      if (current !== undefined) return {record:envelope(current), created:false};
      text(legacyRaw, 'Исходный реестр', true); text(legacyBackupRaw, 'Исходная копия', true); clockValue(clock);
      const raw = legacyRaw === null ? seedRaw : legacyRaw;
      text(raw, 'Реестр');
      if (legacyRaw === null) {
        const result = inspect(raw);
        if (!result.valid) throw new WorkspaceStorageError('STORAGE_INVALID_SEED', result.errors.join(' '));
      }
      const record = {id:KEY, schema_version:WORKSPACE_STORAGE_VERSION, revision:1, raw,
        backup_raw:legacyBackupRaw, clock, origin:legacyRaw === null ? 'seed' : 'legacy'};
      write(record);
      return {record, created:true};
    });
    if (!outcome.created) return {status:'confirmed', snapshot:snapshot(outcome.record), created:false, committedRevision:outcome.record.revision};
    return verifyCommit(outcome.record, {created:true});
  }

  async function commit({raw, expectedRevision, backup = 'preserve', clock, recovery = false} = {}) {
    text(raw, 'Реестр');
    const validation = inspect(raw);
    if (!validation.valid) throw new WorkspaceStorageError('STORAGE_INVALID_WORKSPACE', validation.errors.join(' '));
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw new WorkspaceStorageError('STORAGE_REVISION', 'Для сохранения нужна подтверждённая ревизия хранилища.');
    if (!['preserve', 'current'].includes(backup) || typeof recovery !== 'boolean') throw new WorkspaceStorageError('STORAGE_INPUT', 'Некорректные параметры сохранения.');
    if (clock !== undefined) clockValue(clock);
    const record = await transaction('readwrite', (value, write) => {
      if (value === undefined) throw new WorkspaceStorageError('STORAGE_NOT_INITIALIZED', 'Хранилище ещё не инициализировано.');
      const current = envelope(value);
      if (current.revision !== expectedRevision) throw new WorkspaceStorageError('STORAGE_CONFLICT', 'Данные изменились в другой вкладке. Перезагрузите страницу перед сохранением.');
      if (current.revision === Number.MAX_SAFE_INTEGER) throw new WorkspaceStorageError('STORAGE_REVISION', 'Достигнут предел ревизий хранилища. Экспортируйте реестр.');
      const currentValid = inspect(current.raw).valid;
      if (!currentValid && !recovery) throw new WorkspaceStorageError('STORAGE_RECOVERY_REQUIRED', 'Исходные данные не прошли проверку. Сначала сохраните исходный текст и выполните явное восстановление.');
      if (!currentValid && backup !== 'current') throw new WorkspaceStorageError('STORAGE_RECOVERY_BACKUP_REQUIRED', 'Восстановление требует сохранить исходный текст в резервной копии.');
      if (clock !== undefined && clock < current.clock) throw new WorkspaceStorageError('STORAGE_CLOCK', 'Сохранение не может уменьшать учебное время.');
      const next = {...current, revision:current.revision + 1, raw,
        backup_raw:backup === 'current' ? current.raw : current.backup_raw, clock:clock ?? current.clock};
      write(next);
      return next;
    });
    return verifyCommit(record);
  }

  function close() {
    closed = true;
    if (connection) { connection.close(); connection = null; }
  }

  return Object.freeze({initialize, read, commit, close});
}
