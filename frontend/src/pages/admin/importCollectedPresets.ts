import { adminApi } from '../../services/api/admin'
import { offlineCatalog, presetCategories } from '../../services/demo/catalog'
import type { TopicCard } from '../../types/api'

const demoNode = '离线演示节点，仅用于验证图谱交互流程，未调用搜索或模型。'

export async function importCollectedPresets(snapshotId: string) {
  const { snapshot, topics } = await adminApi.snapshot(snapshotId)
  if (snapshot.status !== 'draft' || snapshot.mode !== 'collect') return

  const placeholders: TopicCard[] = []
  for (const topic of topics.filter(item => /^topic-\d+$/.test(item.slug))) {
    const { graph } = await adminApi.snapshot(snapshotId, topic.id)
    if (graph?.nodes.some(node => node.description === demoNode)) placeholders.push(topic)
  }
  // The model and live providers also use topic-N slugs. Only replace demo content.
  if (!placeholders.length) return

  let digest = snapshot.content_digest
  const existing = new Set(topics.map(topic => topic.slug))
  for (const { topic, graph } of offlineCatalog) {
    if (existing.has(topic.slug)) continue
    const { slug, title, summary, category, tags, cover_url } = topic
    const { nodes, edges, sources } = graph
    const response = await adminApi.addTopic(snapshotId, digest, {
      slug, title, summary, category: presetCategories[category] ?? category, tags, cover_url,
      graph: { nodes, edges, sources },
    })
    digest = response.snapshot.content_digest
  }

  for (const topic of placeholders) {
    const response = await adminApi.removeTopic(snapshotId, topic.id, digest)
    digest = response.snapshot.content_digest
  }
}
