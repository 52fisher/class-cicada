/**
 * 轻量 IndexedDB 访问层（2026-12-06）
 *
 * 统一替代 idb-keyval 的 createStore：idb-keyval 在「库已存在但没有目标 store」
 * 时会直接抛 NotFoundError（浏览器里很难排查），本层检测到缺 store 时自动升版本补建。
 *
 * 用法：idbGet/​idbSet/​idbDel/​idbKeys(dbName, storeName, key?)
 * 同一 (库, store) 只维持一个连接，页面生命周期内复用。
 */

const dbCache = new Map<string, Promise<IDBDatabase>>()

function openRaw(name: string, store: string, version?: number): Promise<IDBDatabase> {
  return new Promise(function(resolve, reject) {
    const req = version ? indexedDB.open(name, version) : indexedDB.open(name)
    req.onupgradeneeded = function() {
      const db = req.result
      if (!db.objectStoreNames.contains(store)) db.createObjectStore(store)
    }
    req.onsuccess = function() { resolve(req.result) }
    req.onerror = function() { reject(req.error) }
    req.onblocked = function() { reject(new Error('idb blocked: ' + name)) }
  })
}

/** 取连接（缺 store 时自动补建） */
export function getDb(name: string, store: string): Promise<IDBDatabase> {
  const cacheKey = name + '::' + store
  let p = dbCache.get(cacheKey)
  if (!p) {
    p = (async function() {
      let db = await openRaw(name, store)
      if (!db.objectStoreNames.contains(store)) {
        const next = db.version + 1
        db.close()
        db = await openRaw(name, store, next)
      }
      return db
    })().catch(function(err) {
      dbCache.delete(cacheKey)
      throw err
    })
    dbCache.set(cacheKey, p)
  }
  return p
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise(function(resolve, reject) {
    req.onsuccess = function() { resolve(req.result) }
    req.onerror = function() { reject(req.error) }
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise(function(resolve, reject) {
    tx.oncomplete = function() { resolve() }
    tx.onerror = function() { reject(tx.error) }
    tx.onabort = function() { reject(tx.error) }
  })
}

export async function idbGet<T>(name: string, store: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await getDb(name, store)
  return await reqResult(db.transaction(store, 'readonly').objectStore(store).get(key)) as T | undefined
}

export async function idbSet(name: string, store: string, key: IDBValidKey, value: unknown): Promise<void> {
  const db = await getDb(name, store)
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).put(value, key)
  await txDone(tx)
}

export async function idbDel(name: string, store: string, key: IDBValidKey): Promise<void> {
  const db = await getDb(name, store)
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).delete(key)
  await txDone(tx)
}

export async function idbKeys(name: string, store: string): Promise<IDBValidKey[]> {
  const db = await getDb(name, store)
  return await reqResult(db.transaction(store, 'readonly').objectStore(store).getAllKeys())
}

export async function idbEntries<T>(name: string, store: string): Promise<Array<{ key: IDBValidKey; value: T }>> {
  const db = await getDb(name, store)
  const tx = db.transaction(store, 'readonly')
  const keysReq = tx.objectStore(store).getAllKeys()
  const valsReq = tx.objectStore(store).getAll()
  await txDone(tx)
  const keys = await reqResult(keysReq)
  const vals = await reqResult(valsReq)
  return keys.map(function(k, i) { return { key: k, value: vals[i] as T } })
}