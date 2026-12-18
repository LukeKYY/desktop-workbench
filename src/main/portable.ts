import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * 便携模式：数据跟随程序目录。
 *
 * 判定方式（任一命中）：
 * 1. electron-builder 的 portable 目标会注入 PORTABLE_EXECUTABLE_DIR，
 *    指向便携 exe 所在目录；
 * 2. 可执行文件同级存在 portable.txt 标记（用于直接拷走的 win-unpacked 目录版）。
 *
 * 便携模式下 userData 指向 <程序目录>/data，vault 指向 <程序目录>/data/vault，
 * 数据库、缓存、导出记录全部随目录移动。
 */
let portableDataDir: string | null = null

function hasMarker(exeDir: string): boolean {
  return existsSync(join(exeDir, 'portable.txt'))
}

export function resolvePortableDataDir(): string | null {
  if (portableDataDir) return portableDataDir

  const envDir = process.env['PORTABLE_EXECUTABLE_DIR']
  const exeDir = dirname(app.getPath('exe'))
  const rootDir = envDir && envDir.length > 0 ? envDir : hasMarker(exeDir) ? exeDir : null
  if (!rootDir) return null

  portableDataDir = join(rootDir, 'data')
  mkdirSync(portableDataDir, { recursive: true })
  return portableDataDir
}

/** 是否跑在便携形态下（单文件便携版或带 portable.txt 标记的目录版）。 */
export function isPortableRun(): boolean {
  const envDir = process.env['PORTABLE_EXECUTABLE_DIR']
  if (envDir && envDir.length > 0) return true
  return hasMarker(dirname(app.getPath('exe')))
}

export function getPortableDataDir(): string | null {
  return portableDataDir
}

/**
 * 首次以便携模式启动时，把原本存在 AppData / 文档里的数据复制过来。
 * 只做单向复制且目标不存在才复制，原数据保持不动。
 */
export function importLegacyData(portableDir: string): void {
  const legacyData = app.getPath('userData')
  if (legacyData === portableDir) return

  const legacyDb = join(legacyData, 'workbench.db')
  const targetDb = join(portableDir, 'workbench.db')
  if (!existsSync(targetDb) && existsSync(legacyDb)) {
    try {
      copyFileSync(legacyDb, targetDb)
      console.log('[portable] 已从 AppData 复制数据库')
    } catch (error) {
      console.error('[portable] 复制数据库失败', error)
    }
  }

  const legacyVault = join(app.getPath('documents'), '个人复利工作台', 'vault')
  const targetVault = join(portableDir, 'vault')
  if (!existsSync(targetVault) && existsSync(legacyVault) && statSync(legacyVault).isDirectory()) {
    try {
      copyDir(legacyVault, targetVault)
      console.log('[portable] 已从文档目录复制 vault')
    } catch (error) {
      console.error('[portable] 复制 vault 失败', error)
    }
  }
}

function copyDir(from: string, to: string): void {
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    if (entry.isDirectory()) copyDir(source, target)
    else if (!existsSync(target)) copyFileSync(source, target)
  }
}
