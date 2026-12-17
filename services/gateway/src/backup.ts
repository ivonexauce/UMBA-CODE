import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

export type BackupResult = {
  id: string
  path: string
  size: number
  createdAt: number
  integrity: "ok" | "failed"
}

export type BackupInfo = {
  id: string
  path: string
  size: number
  createdAt: number
}

const BACKUP_FILE_PREFIX = "umba-gateway-backup-"

export { BACKUP_FILE_PREFIX }

export async function startBackup(
  databasePath: string,
  backupDir: string,
  now = Date.now(),
): Promise<BackupResult> {
  await mkdir(backupDir, { recursive: true, mode: 0o700 })
  const id = `backup-${now}`
  const backupPath = join(backupDir, `${BACKUP_FILE_PREFIX}${id}.sqlite`)
  const { Database } = await import("bun:sqlite")
  const source = new Database(databasePath, { readonly: true })
  try {
    source.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`)
  } finally {
    source.close()
  }
  const info = await stat(backupPath)
  // Verify integrity by opening the backup read-only.
  const verify = new Database(backupPath, { readonly: true })
  let integrity: "ok" | "failed" = "failed"
  try {
    const result = verify.query("PRAGMA integrity_check").get() as { integrity_check: string }
    integrity = result.integrity_check === "ok" ? "ok" : "failed"
  } catch {
    integrity = "failed"
  } finally {
    verify.close()
  }
  return { id, path: backupPath, size: info.size, createdAt: now, integrity }
}

export async function listBackups(backupDir: string): Promise<BackupInfo[]> {
  try {
    await stat(backupDir)
  } catch {
    return []
  }
  const entries = await readdir(backupDir)
  const backups: BackupInfo[] = []
  for (const entry of entries) {
    if (!entry.startsWith(BACKUP_FILE_PREFIX) || !entry.endsWith(".sqlite")) continue
    const fullPath = join(backupDir, entry)
    try {
      const info = await stat(fullPath)
      backups.push({
        id: entry.slice(BACKUP_FILE_PREFIX.length, -".sqlite".length),
        path: fullPath,
        size: info.size,
        createdAt: info.mtimeMs,
      })
    } catch {
      // Skip entries that cannot be stat'd.
    }
  }
  backups.sort((a, b) => b.createdAt - a.createdAt)
  return backups
}

export async function restoreBackup(backupPath: string, databasePath: string): Promise<void> {
  const backup = await readFile(backupPath)
  await writeFile(databasePath, backup, { mode: 0o600 })
}

export async function backupIntegrity(backupPath: string): Promise<"ok" | "failed"> {
  try {
    const { Database } = await import("bun:sqlite")
    const db = new Database(backupPath, { readonly: true })
    try {
      const result = db.query("PRAGMA integrity_check").get() as { integrity_check: string }
      return result.integrity_check === "ok" ? "ok" : "failed"
    } finally {
      db.close()
    }
  } catch {
    return "failed"
  }
}
