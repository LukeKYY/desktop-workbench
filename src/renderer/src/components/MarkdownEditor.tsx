import { useEffect, useRef } from 'react'
import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting
} from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { drawSelection, EditorView, highlightSpecialChars, keymap } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import dayjs from 'dayjs'

/**
 * 只做语法高亮 + 斜杠命令，不做所见即所得。
 * 理由：笔记的价值在内容，富文本编辑器的复杂度换不来等价的收益。
 * 高亮配色沿用应用的墨绿主色，避免编辑器看起来像嵌进来的第三方控件。
 */
const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.45em', fontWeight: '700' },
  { tag: tags.heading2, fontSize: '1.25em', fontWeight: '700' },
  { tag: tags.heading3, fontSize: '1.1em', fontWeight: '600' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.link, color: '#0b6b57', textDecoration: 'underline' },
  { tag: tags.url, color: '#0b6b57' },
  { tag: tags.monospace, color: '#0b6b57' },
  { tag: tags.quote, color: '#6c6b66', fontStyle: 'italic' },
  { tag: tags.list, color: '#6c6b66' },
  { tag: tags.contentSeparator, color: '#a8a49a' },
  { tag: tags.processingInstruction, color: '#a8a49a' }
])

const editorTheme = EditorView.theme({
  '&': {
    fontSize: '13.5px',
    color: '#17181a',
    backgroundColor: 'transparent'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, monospace",
    lineHeight: '1.85'
  },
  '.cm-content': { padding: '16px 18px', caretColor: '#0b6b57' },
  '.cm-line': { padding: '0' },
  '.cm-activeLine': { backgroundColor: '#f7f5ef' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: '#dce9e3'
  },
  '.cm-cursor': { borderLeftColor: '#0b6b57', borderLeftWidth: '1.5px' },
  '.cm-tooltip': {
    border: '1px solid #e1ddd4',
    backgroundColor: '#faf9f6',
    boxShadow: '0 8px 24px rgba(23, 24, 26, 0.08)'
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: '#f2efe8',
    color: '#17181a'
  }
})

interface SlashCommand {
  label: string
  detail: string
  insert: string
  /** 插入后把光标往回挪几位，方便接着改占位文本。 */
  cursorBack?: number
  /** 需要保留并选中的占位文本长度，便于直接覆盖输入。 */
  selectLength?: number
}

const SLASH_COMMANDS: SlashCommand[] = [
  { label: '标题一', detail: '# 大标题', insert: '# ' },
  { label: '标题二', detail: '## 小节', insert: '## ' },
  { label: '标题三', detail: '### 小标题', insert: '### ' },
  { label: '待办', detail: '- [ ] 任务', insert: '- [ ] ' },
  { label: '列表', detail: '- 条目', insert: '- ' },
  { label: '引用', detail: '> 一段引用', insert: '> ' },
  {
    label: '双链',
    detail: '[[笔记标题]]',
    insert: '[[笔记标题]]',
    cursorBack: 2,
    selectLength: 4
  },
  { label: '分割线', detail: '---', insert: '---\n' },
  { label: '今天日期', detail: 'YYYY-MM-DD', insert: dayjs().format('YYYY-MM-DD') }
]

/** 只在行首输入 / 时唤起，避免正文里正常出现的斜杠触发菜单。 */
function slashSource(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos)
  const before = context.state.sliceDoc(line.from, context.pos)
  if (!/^\/[\u4e00-\u9fa5A-Za-z]*$/.test(before)) return null

  return {
    from: line.from,
    to: context.pos,
    filter: false,
    options: SLASH_COMMANDS.map((command) => ({
      label: command.label,
      detail: command.detail,
      apply: (view: EditorView, _completion, from: number, to: number): void => {
        const insert = command.insert
        const anchor = from + insert.length - (command.cursorBack ?? 0)
        view.dispatch({
          changes: { from, to, insert },
          selection:
            command.selectLength !== undefined
              ? {
                  anchor: anchor - command.selectLength,
                  head: anchor
                }
              : { anchor }
        })
      }
    }))
  }
}

interface MarkdownEditorProps {
  value: string
  placeholder?: string
  onChange: (value: string) => void
  onSave?: () => void
}

export function MarkdownEditor({
  value,
  placeholder = '',
  onChange,
  onSave
}: MarkdownEditorProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)

  /** 回调每次渲染都是新函数，用 ref 转一层，避免编辑器因为父组件重渲染被整体重建。 */
  const callbacks = useRef({ onChange, onSave })
  callbacks.current = { onChange, onSave }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          drawSelection(),
          highlightSpecialChars(),
          indentOnInput(),
          EditorState.allowMultipleSelections.of(true),
          EditorView.lineWrapping,
          markdown(),
          syntaxHighlighting(markdownHighlight),
          autocompletion({ override: [slashSource], icons: false }),
          keymap.of([
            {
              key: 'Mod-s',
              preventDefault: true,
              run: () => {
                callbacks.current.onSave?.()
                return true
              }
            },
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) callbacks.current.onChange(update.state.doc.toString())
          }),
          EditorView.contentAttributes.of({ 'aria-label': placeholder || '笔记正文' }),
          editorTheme
        ]
      })
    })

    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
    // 编辑器只在挂载时创建一次，内容同步交给下面的 value 比较
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === value) return
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value }
    })
  }, [value])

  return <div ref={hostRef} className="min-h-[320px]" />
}
