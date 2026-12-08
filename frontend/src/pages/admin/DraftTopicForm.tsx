import { Save } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Dialog } from '../../components/common/Dialog'
import { ErrorNotice } from '../../components/common/Feedback'
import { offlineCatalog, presetCategories } from '../../services/demo/catalog'
import type { Category, DraftTopicInput, PublicGraph, TopicCard } from '../../types/api'
import { checkDraftGraph, parseTags, validateTags, webUrl } from '../../utils/content'

export function DraftTopicForm({ categories, topic, graph, error, pending, onClose, onSave }: {
  categories: Category[]; topic?: TopicCard; graph?: PublicGraph; error: unknown; pending: boolean
  onClose: () => void; onSave: (input: DraftTopicInput) => void
}) {
  const [localError, setLocalError] = useState<unknown>()
  const [presetId, setPresetId] = useState('')
  const preset = offlineCatalog.find(entry => entry.topic.id === presetId)
  const fields = preset?.topic ?? topic
  const content = preset?.graph ?? graph
  const sample = content ? { nodes: content.nodes, edges: content.edges, sources: content.sources } : {
    nodes: [{ id: 'n1', label: '核心概念', category: '核心主题', description: '', source_ids: [], evidence_status: 'insufficient' }],
    edges: [], sources: [],
  }
  const known = topic && !categories.some(item => item.id === topic.category)
    ? [...categories, { id: topic.category, label: topic.category }] : categories
  const category = fields && (known.some(item => item.id === fields.category)
    ? fields.category : presetCategories[fields.category])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const get = (key: string) => String(form.get(key) ?? '').trim()
    setLocalError(undefined)
    try {
      const slug = get('slug')
      const title = get('title')
      const category = get('category')
      const cover = get('cover_url')
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('主题标识需使用小写字母、数字和短横线。')
      if (!title || !category) throw new Error('请填写主题标题和分类。')
      if (cover && !webUrl(cover, true)) throw new Error('封面地址必须为有效的 HTTPS 链接。')
      let json: unknown
      try { json = JSON.parse(get('graph')) } catch { throw new Error('图谱内容必须是有效的 JSON。') }
      onSave({
        slug, title, category, summary: get('summary'), tags: validateTags(parseTags(get('tags'))),
        cover_url: cover || null, graph: checkDraftGraph(json),
      })
    } catch (failure) {
      setLocalError(failure)
    }
  }

  return <Dialog title={topic ? '编辑草稿主题' : '新建草稿主题'} wide pending={pending} onClose={onClose}>
    <label>载入主题预设
      <select value={presetId} disabled={pending} onChange={event => {
        setPresetId(event.target.value)
        setLocalError(undefined)
      }}>
        <option value="">使用当前主题字段</option>
        {offlineCatalog.map(({ topic }) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
      </select>
    </label>
    <form key={presetId} className="form-stack" onSubmit={submit}>
      <div className="form-row">
        <label>主题标题<input name="title" maxLength={100} defaultValue={fields?.title} required /></label>
        <label>主题标识<input name="slug" maxLength={80} defaultValue={topic?.slug ?? fields?.slug} placeholder="例如：new-energy" required /></label>
      </div>
      <div className="form-row">
        <label>分类<select name="category" defaultValue={category ?? ''} required>
          <option value="" disabled>选择分类</option>{known.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </select></label>
        <label>标签<input name="tags" defaultValue={fields?.tags.join('，')} placeholder="用逗号分隔" /></label>
      </div>
      <label>摘要<textarea name="summary" rows={3} maxLength={2000} defaultValue={fields?.summary} /></label>
      <label>封面 HTTPS 地址<input name="cover_url" type="url" maxLength={2048} defaultValue={fields?.cover_url ?? ''} /></label>
      <label>图谱 JSON<textarea className="code-input" name="graph" rows={8} spellCheck={false} defaultValue={JSON.stringify(sample, null, 2)} required /></label>
      <ErrorNotice error={localError ?? error} />
      <button className="button primary" type="submit" disabled={pending}><Save size={16} />{pending ? '保存中…' : '保存主题'}</button>
    </form>
  </Dialog>
}
