/**
 * Remembered export destination folder (File System Access API). The directory handle is kept in
 * IndexedDB so it survives reloads; the browser asks again for write permission when needed.
 */

type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
}
type DirectoryPicker = (options?: { startIn?: 'videos'; mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>

const DB_NAME = 'falling-notes'
const STORE = 'settings'
const KEY = 'exportFolder'

const directoryPicker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker
export const canPickFolder = !!directoryPicker

let folder: FileSystemDirectoryHandle | null = null

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function store(value: FileSystemDirectoryHandle | null) {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    if (value) tx.objectStore(STORE).put(value, KEY)
    else tx.objectStore(STORE).delete(KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

/** Loads the remembered folder from a previous session (null if none or unsupported). */
export async function loadExportFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!canPickFolder) return null
  try {
    const db = await openDb()
    folder = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(KEY)
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null)
      req.onerror = () => reject(req.error)
    })
    db.close()
  } catch {
    folder = null
  }
  return folder
}

export function getExportFolder(): FileSystemDirectoryHandle | null {
  return folder
}

/** Opens the folder picker and remembers the choice. Returns null if the user cancels. */
export async function chooseExportFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!directoryPicker) return null
  try {
    folder = await directoryPicker({ startIn: 'videos', mode: 'readwrite' })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  }
  await store(folder)
  return folder
}

export async function clearExportFolder() {
  folder = null
  await store(null)
}

/**
 * Creates `<name>.mp4` in the folder, adding " (2)", " (3)"… instead of overwriting.
 * Call at the start of a click handler: the permission prompt needs the click's user activation.
 */
export async function createFileInFolder(dir: FileSystemDirectoryHandle, baseName: string, ext: string) {
  const handle = dir as PermissionHandle
  if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted' &&
      (await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    throw new Error(`Permission to save in "${dir.name}" was denied.`)
  }
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${baseName}${ext}` : `${baseName} (${n})${ext}`
    try {
      await dir.getFileHandle(name)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') return dir.getFileHandle(name, { create: true })
      throw e
    }
  }
}
