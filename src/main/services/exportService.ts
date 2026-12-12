import { BrowserWindow, dialog, shell } from 'electron'
import type { OpenDialogOptions } from 'electron'
import dayjs from 'dayjs'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import type {
  ExportDirInfo,
  ExportFormat,
  ExportRequest,
  ExportResult,
  Task
} from '@shared/types'
import { getMainWindow } from '../window'
import { getFocusBetween } from './focusService'
import { getReportDraft } from './reportService'
import { getReviewByDate } from './reviewService'
import { getSetting, setSetting } from './settingsService'
import { listCompletedBetween, listTasks } from './taskService'
import { ensureDir, getVaultDir } from './vaultService'

/** 长图宽度固定 1080：微信群与朋友圈的通用阅读宽度。 */
const PNG_WIDTH = 1080

/** Electron 对单张位图的高度有上限，超过后只截到 16000 以免整张图渲染失败。 */
const PNG_MAX_HEIGHT = 16000

/** 自定义导出目录存这个 key；删除即回到默认目录。 */
const EXPORT_DIR_KEY = 'export.dir'

interface DailySheet {
  date: string
  /** 导出的是不是今天：非今天时「今日待办」这一节没有意义，直接省掉。 */
  isToday: boolean
  completed: Task[]
  todayTasks: Task[]
  focus: { minutes: number; sessions: number; interruptions: number }
  review: ReturnType<typeof getReviewByDate>
}

/** 自定义过就用自定义目录，否则落回 vault/exports。 */
export function getExportDir(): string {
  return getSetting(EXPORT_DIR_KEY) ?? join(getVaultDir(), 'exports')
}

export function getExportDirInfo(): ExportDirInfo {
  const custom = getSetting(EXPORT_DIR_KEY)
  return { dir: custom ?? join(getVaultDir(), 'exports'), custom: Boolean(custom) }
}

/** 系统目录选择框；用户取消时返回当前目录，界面无需区分两种情况。 */
export async function chooseExportDir(): Promise<ExportDirInfo> {
  const options: OpenDialogOptions = {
    title: '选择导出目录',
    defaultPath: getExportDir(),
    properties: ['openDirectory', 'createDirectory']
  }
  const win = getMainWindow()
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)

  if (result.canceled || result.filePaths.length === 0) return getExportDirInfo()

  setSetting(EXPORT_DIR_KEY, result.filePaths[0])
  return getExportDirInfo()
}

export function resetExportDir(): ExportDirInfo {
  setSetting(EXPORT_DIR_KEY, null)
  return getExportDirInfo()
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 只支持周报模板里真正用到的语法，刻意不引入完整 Markdown 解析库。 */
function inlineHtml(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    // 下划线斜体只认两侧有空白的写法，避免把 snake_case 这类标识符拆坏
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, '$1<em>$2</em>')
    .replace(/\[\[([^\]]+)\]\]/g, '<span class="wiki">$1</span>')
}

function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const html: string[] = []
  let listTag: 'ul' | 'ol' | null = null

  const closeList = (): void => {
    if (listTag) {
      html.push(`</${listTag}>`)
      listTag = null
    }
  }

  const openList = (tag: 'ul' | 'ol'): void => {
    if (listTag === tag) return
    closeList()
    html.push(`<${tag}>`)
    listTag = tag
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    const text = line.trim()

    if (!text) {
      closeList()
      continue
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(text)
    if (heading) {
      closeList()
      const level = heading[1].length
      html.push(`<h${level}>${inlineHtml(heading[2])}</h${level}>`)
      continue
    }

    if (/^(-{3,}|\*{3,})$/.test(text)) {
      closeList()
      html.push('<hr />')
      continue
    }

    const bullet = /^[-*]\s+(.*)$/.exec(text)
    if (bullet) {
      openList('ul')
      const content = bullet[1]
      const checkbox = /^\[([ xX])\]\s*(.*)$/.exec(content)
      if (checkbox) {
        const checked = checkbox[1].toLowerCase() === 'x'
        html.push(
          `<li class="task"><span class="checkbox">${checked ? '✓' : '○'}</span>${inlineHtml(
            checkbox[2]
          )}</li>`
        )
      } else {
        html.push(`<li>${inlineHtml(content)}</li>`)
      }
      continue
    }

    const ordered = /^\d+\.\s+(.*)$/.exec(text)
    if (ordered) {
      openList('ol')
      html.push(`<li>${inlineHtml(ordered[1])}</li>`)
      continue
    }

    const quote = /^>\s?(.*)$/.exec(text)
    if (quote) {
      closeList()
      html.push(`<blockquote>${inlineHtml(quote[1])}</blockquote>`)
      continue
    }

    closeList()
    html.push(`<p>${inlineHtml(text)}</p>`)
  }

  closeList()
  return html.join('\n')
}

function collectDaily(date?: string): DailySheet {
  const day = dayjs(date ?? undefined)
  const dateKey = day.format('YYYY-MM-DD')
  const startIso = day.startOf('day').toISOString()
  const endIso = day.add(1, 'day').startOf('day').toISOString()
  const isToday = dateKey === dayjs().format('YYYY-MM-DD')

  return {
    date: dateKey,
    isToday,
    completed: listCompletedBetween(startIso, endIso, 200),
    todayTasks: isToday ? listTasks({ statuses: ['today'] }) : [],
    focus: getFocusBetween(startIso, endIso),
    review: getReviewByDate(dateKey)
  }
}

function tagChips(tags: string[]): string {
  return tags.map((tag) => `<span class="chip">${escapeHtml(tag)}</span>`).join('')
}

function dailyMarkdown(sheet: DailySheet): string {
  const lines = [
    `# ${sheet.date} ${sheet.isToday ? '今日清单' : '清单'}`,
    '',
    `完成 ${sheet.completed.length} 件 · 专注 ${sheet.focus.minutes} 分钟`,
    '',
    '## 已完成',
    '',
    sheet.completed.length > 0
      ? sheet.completed.map((task) => `- [x] ${task.title}`).join('\n')
      : sheet.isToday
        ? '_今天还没有完成的任务_'
        : '_这一天没有完成的任务_',
    ''
  ]

  // 历史日期的「今日待办」是当前状态，放进当天日报会误导，因此只在今天出现
  if (sheet.isToday) {
    lines.push(
      '## 今日待办',
      '',
      sheet.todayTasks.length > 0
        ? sheet.todayTasks.map((task) => `- [ ] ${task.title}`).join('\n')
        : '_今天没有待办任务_',
      ''
    )
  }

  if (sheet.review) {
    lines.push(
      '## 复盘',
      '',
      '### 今天完成了什么',
      '',
      sheet.review.done || '_未填写_',
      '',
      '### 哪里卡住了',
      '',
      sheet.review.blockers || '_未填写_',
      '',
      '### 明天先做什么',
      '',
      sheet.review.tomorrow || '_未填写_',
      '',
      '### 值得记一句',
      '',
      sheet.review.summary || '_未填写_',
      ''
    )
  }

  return lines.join('\n')
}

function dailyBodyHtml(sheet: DailySheet): string {
  const completed = sheet.completed
    .map(
      (task) =>
        `<li class="task done"><span class="checkbox">✓</span><span class="title">${escapeHtml(
          task.title
        )}</span>${tagChips(task.tags)}</li>`
    )
    .join('\n')

  const pending = sheet.todayTasks
    .map(
      (task) =>
        `<li class="task"><span class="checkbox">○</span><span class="title">${escapeHtml(
          task.title
        )}</span>${tagChips(task.tags)}</li>`
    )
    .join('\n')

  const reviewCard = (title: string, body: string | undefined): string => {
    const content = (body ?? '').trim()
    return `<div class="card">
      <h3>${title}</h3>
      <p>${content ? escapeHtml(content).replace(/\n/g, '<br />') : '—'}</p>
    </div>`
  }

  return `
    <header class="masthead">
      <p class="kicker">DAILY SHEET · ${sheet.date} 周${'日一二三四五六'[dayjs(sheet.date).day()]}</p>
      <h1>${sheet.isToday ? '今日清单' : `${dayjs(sheet.date).format('M 月 D 日')} 清单`}</h1>
      <p class="lede">完成 ${sheet.completed.length} 件 · 专注 ${sheet.focus.minutes} 分钟 · 中断 ${
        sheet.focus.interruptions
      } 次</p>
    </header>

    <section class="stats">
      <div class="stat"><span class="num">${sheet.completed.length}</span><span class="label">完成任务</span></div>
      <div class="stat"><span class="num">${sheet.focus.minutes}</span><span class="label">专注分钟</span></div>
      <div class="stat"><span class="num">${sheet.focus.sessions}</span><span class="label">番茄轮次</span></div>
    </section>

    <section>
      <h2>已完成</h2>
      ${
        completed
          ? `<ul class="checklist">${completed}</ul>`
          : `<p class="empty">${sheet.isToday ? '今天' : '这一天'}还没有完成的任务。</p>`
      }
    </section>

    ${
      sheet.isToday
        ? `<section>
            <h2>今日待办</h2>
            ${
              pending
                ? `<ul class="checklist">${pending}</ul>`
                : '<p class="empty">今天没有待办任务。</p>'
            }
          </section>`
        : ''
    }

    ${
      sheet.review
        ? `<section class="avoid-break">
            <h2>复盘</h2>
            <div class="cards">
              ${reviewCard('今天完成了什么', sheet.review.done)}
              ${reviewCard('哪里卡住了', sheet.review.blockers)}
              ${reviewCard('明天先做什么', sheet.review.tomorrow)}
              ${reviewCard('值得记一句', sheet.review.summary)}
            </div>
          </section>`
        : ''
    }

    <footer class="sheet-footer">个人复利工作台 · 导出于 ${dayjs().format('YYYY-MM-DD HH:mm')}</footer>
  `
}

/**
 * 导出模板与应用 UI 解耦：独立 HTML + CSS，排版稳定，
 * 也方便将来单独调字号配色而不影响应用本身。
 */
function documentHtml(options: {
  mode: 'png' | 'pdf'
  title: string
  bodyHtml: string
  fontUrl: string | null
}): string {
  const { mode, title, bodyHtml, fontUrl } = options
  const fontFace = fontUrl
    ? `@font-face { font-family: 'WorkbenchExport'; src: url('${fontUrl}') format('woff2'); font-display: block; }`
    : ''
  const family = fontUrl
    ? `'WorkbenchExport', 'Microsoft YaHei', 'PingFang SC', sans-serif`
    : `'Microsoft YaHei', 'PingFang SC', 'Source Han Sans SC', sans-serif`

  const layout =
    mode === 'png'
      ? `body { width: ${PNG_WIDTH}px; } .page { width: ${PNG_WIDTH}px; padding: 72px 84px 88px; }`
      : `@page { size: A4; margin: 0; } .page { width: 210mm; min-height: 297mm; padding: 18mm 16mm; }`

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
${fontFace}
* { box-sizing: border-box; }
${layout}
html, body { overflow: hidden; }
::-webkit-scrollbar { width: 0; height: 0; }
body {
  margin: 0;
  background: #f3f0e9;
  color: #17181a;
  font-family: ${family};
  -webkit-font-smoothing: antialiased;
}
.page {
  background: #faf9f6;
  margin: 0 auto;
  position: relative;
}
.masthead { border-bottom: 2px solid #17181a; padding-bottom: 22px; }
.kicker {
  margin: 0 0 10px;
  font-family: 'Cascadia Code', Consolas, monospace;
  font-size: 11px;
  letter-spacing: 0.16em;
  color: #0b6b57;
  text-transform: uppercase;
}
h1 { margin: 0; font-size: 46px; line-height: 1.1; letter-spacing: -0.02em; }
.lede { margin: 12px 0 0; font-size: 15px; color: #6c6b66; }
.stats { display: flex; gap: 16px; margin: 28px 0 8px; }
.stat {
  flex: 1; border: 1px solid #e1ddd4; padding: 18px 20px; background: #f2efe8;
}
.stat .num {
  display: block; font-family: 'Cascadia Code', Consolas, monospace;
  font-size: 34px; line-height: 1; color: #0b6b57;
}
.stat .label { display: block; margin-top: 8px; font-size: 11px; letter-spacing: 0.12em; color: #6c6b66; }
h2 {
  margin: 34px 0 14px; font-size: 15px; letter-spacing: 0.08em;
  border-bottom: 1px solid #e1ddd4; padding-bottom: 8px;
}
h3 { margin: 0 0 8px; font-size: 13px; color: #0b6b57; letter-spacing: 0.04em; }
ul { margin: 0; padding: 0; list-style: none; }
.checklist li { display: flex; align-items: baseline; gap: 10px; padding: 9px 0; border-bottom: 1px dashed #e1ddd4; font-size: 14px; }
.checklist .checkbox { font-family: Consolas, monospace; color: #0b6b57; }
.task.done .title { color: #6c6b66; text-decoration: line-through; }
.chip {
  font-size: 10px; color: #6c6b66; border: 1px solid #e1ddd4;
  padding: 1px 6px; border-radius: 2px; white-space: nowrap;
}
.empty { color: #6c6b66; font-size: 13px; }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.cards .card:first-child { grid-column: 1 / -1; }
.card { border: 1px solid #e1ddd4; padding: 16px 18px; background: #fff; }
.card p { margin: 0; font-size: 13px; line-height: 1.7; color: #3a3b36; }
.avoid-break { break-inside: avoid; }
.sheet-footer {
  margin-top: 44px; padding-top: 14px; border-top: 1px solid #e1ddd4;
  font-family: Consolas, monospace; font-size: 10px; letter-spacing: 0.1em; color: #6c6b66;
}
.prose h1 { font-size: 34px; margin-bottom: 8px; }
.prose h2 {
  font-size: 18px; letter-spacing: 0; margin: 30px 0 12px;
  break-after: avoid; page-break-after: avoid;
}
.prose h3 { font-size: 14px; color: #17181a; margin: 18px 0 8px; }
.prose p { margin: 10px 0; font-size: 14px; line-height: 1.8; color: #3a3b36; }
.prose ul, .prose ol { margin: 10px 0; padding-left: 22px; list-style: disc; }
.prose ol { list-style: decimal; }
.prose li { font-size: 14px; line-height: 1.8; margin: 4px 0; break-inside: avoid; }
.prose li.task { list-style: none; display: flex; gap: 8px; align-items: baseline; }
.prose .checkbox { color: #0b6b57; }
.prose strong { color: #17181a; }
.prose hr { border: none; border-top: 1px solid #e1ddd4; margin: 24px 0; }
.prose blockquote { margin: 14px 0; padding-left: 14px; border-left: 2px solid #0b6b57; color: #6c6b66; }
.prose code {
  font-family: 'Cascadia Code', Consolas, monospace; font-size: 12px;
  background: #f2efe8; padding: 1px 4px;
}
.wiki { color: #0b6b57; border-bottom: 1px solid #0b6b57; }
</style>
</head>
<body>
<main class="page">
${bodyHtml}
</main>
</body>
</html>`
}

/**
 * 内置中文字体由用户放入 resources/fonts/export-sans.woff2 后自动启用。
 * 不内置字体时退回系统字体栈：同机导出不会乱码，跨机器才有差异。
 */
function resolveFontUrl(): string | null {
  const base = process.env['ELECTRON_RENDERER_URL'] ? process.cwd() : process.resourcesPath
  const file = process.env['ELECTRON_RENDERER_URL']
    ? join(base, 'resources', 'fonts', 'export-sans.woff2')
    : join(base, 'fonts', 'export-sans.woff2')
  if (!existsSync(file)) return null
  return `file:///${file.replace(/\\/g, '/')}`
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * @font-face 是异步加载的：只等 document.fonts.ready 偶尔仍会在字体就绪前截图，
 * 显式 load 两个字重再 check，才能保证长图里不会退回系统字体。
 */
async function settleFonts(win: BrowserWindow, bundledFont: boolean): Promise<void> {
  const ready = (await win.webContents.executeJavaScript(
    `Promise.all([
       document.fonts.load('16px WorkbenchExport'),
       document.fonts.load('700 16px WorkbenchExport')
     ]).then(() => document.fonts.check('16px WorkbenchExport'))`
  )) as boolean

  if (bundledFont && !ready) {
    console.warn('[export] 内置字体加载失败，已退回系统字体')
  }
}

/**
 * 临时 HTML 不落在导出目录：用户可能把目录设成桌面或网盘同步目录，
 * 中间文件不该出现在那里。统一放系统临时目录，渲染完整个目录删掉。
 */
function writeTempHtml(html: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-export-'))
  const file = join(dir, 'sheet.html')
  writeFileSync(file, html, 'utf8')
  return file
}

function cleanupRenderDir(htmlFile: string): void {
  rmSync(dirname(htmlFile), { recursive: true, force: true })
}

async function renderPng(html: string, target: string, bundledFont: boolean): Promise<void> {
  const htmlFile = writeTempHtml(html)
  const win = new BrowserWindow({
    width: PNG_WIDTH,
    // 初始高度故意设小：先量出内容真实高度，再按内容裁剪，避免长图底部留一大块空白
    height: 400,
    show: false,
    webPreferences: { offscreen: true, sandbox: false, contextIsolation: true }
  })

  try {
    win.webContents.setBackgroundThrottling(false)
    await win.loadFile(htmlFile)
    await settleFonts(win, bundledFont)

    const height = (await win.webContents.executeJavaScript(
      'Math.ceil(document.documentElement.scrollHeight)'
    )) as number

    win.setContentSize(PNG_WIDTH, Math.min(Math.max(height, 400), PNG_MAX_HEIGHT))
    await delay(180)

    const image = await win.webContents.capturePage()
    if (image.isEmpty()) throw new Error('导出图片失败')
    writeFileSync(target, image.toPNG())
  } finally {
    win.destroy()
    cleanupRenderDir(htmlFile)
  }
}

async function renderPdf(html: string, target: string, bundledFont: boolean): Promise<void> {
  const htmlFile = writeTempHtml(html)
  const win = new BrowserWindow({
    width: 1000,
    height: 1400,
    show: false,
    webPreferences: { sandbox: false, contextIsolation: true }
  })

  try {
    await win.loadFile(htmlFile)
    await settleFonts(win, bundledFont)
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 }
    })
    writeFileSync(target, pdf)
  } finally {
    win.destroy()
    cleanupRenderDir(htmlFile)
  }
}

interface ExportBundle {
  baseName: string
  markdown: string
  bodyHtml: string
}

function buildBundle(request: ExportRequest): ExportBundle {
  if (request.range === 'week') {
    const draft = getReportDraft(request.period)
    return {
      baseName: `${draft.period}-周报`,
      markdown: draft.bodyMd,
      bodyHtml: `<article class="prose"><p class="kicker">WEEKLY REPORT · ${
        draft.startDate
      } — ${draft.endDate}</p>${markdownToHtml(draft.bodyMd)}</article>`
    }
  }

  const sheet = collectDaily(request.date)
  return {
    baseName: `${sheet.date}-日报`,
    markdown: dailyMarkdown(sheet),
    bodyHtml: dailyBodyHtml(sheet)
  }
}

/** 渲染三种格式并落盘；至少成功一个才返回，全部失败则抛错。 */
export async function runExport(request: ExportRequest): Promise<ExportResult> {
  const formats: ExportFormat[] =
    request.formats.length > 0 ? [...new Set(request.formats)] : ['png']

  const bundle = buildBundle(request)
  const folder = ensureDir(getExportDir())
  const files: string[] = []
  const fontUrl = resolveFontUrl()
  const bundledFont = Boolean(fontUrl)
  console.log(`[export] 字体：${bundledFont ? `内置子集 ${fontUrl}` : '系统字体栈'}`)

  const markdown = `${bundle.markdown.trim()}\n`

  if (formats.includes('md')) {
    const file = join(folder, `${bundle.baseName}.md`)
    writeFileSync(file, markdown, 'utf8')
    files.push(file)
  }

  if (formats.includes('png')) {
    const file = join(folder, `${bundle.baseName}.png`)
    await renderPng(
      documentHtml({ mode: 'png', title: bundle.baseName, bodyHtml: bundle.bodyHtml, fontUrl }),
      file,
      bundledFont
    )
    files.push(file)
  }

  if (formats.includes('pdf')) {
    const file = join(folder, `${bundle.baseName}.pdf`)
    await renderPdf(
      documentHtml({ mode: 'pdf', title: bundle.baseName, bodyHtml: bundle.bodyHtml, fontUrl }),
      file,
      bundledFont
    )
    files.push(file)
  }

  if (files.length === 0) throw new Error('没有可导出的格式')
  console.log(`[export] ${bundle.baseName} -> ${folder}`)
  shell.showItemInFolder(files[0])
  return { files, folder }
}

/** 只允许打开 vault 或当前导出目录内的路径，避免渲染进程传任意路径给系统。 */
export function openExportFolder(folder: string): void {
  const target = resolve(folder)
  const allowed = [getVaultDir(), getExportDir()].map((dir) => resolve(dir))
  const inside = allowed.some((base) => target === base || target.startsWith(base + sep))
  if (!inside) return
  void shell.openPath(target)
}

export function openVault(): void {
  mkdirSync(getVaultDir(), { recursive: true })
  void shell.openPath(getVaultDir())
}
