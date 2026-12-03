import type { Category, GraphNode, PrivateGraph, PublicGraph, Recommendations, Source, TopicCard, TopicDetail } from '../../types/api'

export const demoSnapshotId = 'demo-v1'
export const demoPublishedAt = '2026-11-30T03:20:00Z'

export const categories: Category[] = [
  { id: 'energy', label: '能源' },
  { id: 'computing', label: '计算' },
  { id: 'space', label: '航天' },
  { id: 'materials', label: '材料' },
  { id: 'physics', label: '物理' },
]

type Concept = [label: string, category: string, description: string, parent: number, relation: string]
type Seed = {
  slug: string
  category: string
  title: string
  summary: string
  tags: string[]
  source: [publisher: string, title: string, url: string, excerpt: string]
  concepts: Concept[]
}

const seeds: Seed[] = [
  {
    slug: 'fusion', category: 'energy', title: '可控核聚变',
    summary: '从磁约束到托卡马克，沿着等离子体、超导磁体和工程系统，理解实验装置如何创造聚变条件。',
    tags: ['聚变', '能源', '工程', '材料'],
    source: ['ITER', 'ITER · 聚变实验项目', 'https://www.iter.org/', 'ITER 项目介绍及托卡马克实验装置的背景资料。'],
    concepts: [
      ['核聚变', '核心主题', '轻原子核结合成较重原子核的过程。聚变研究关注可控条件下释放并利用能量。', -1, ''],
      ['磁约束', '物理原理', '利用磁场对带电粒子的作用，将高温等离子体约束在有限区域。', 0, '研究路径'],
      ['托卡马克', '实验装置', '一种环形磁约束装置，由多组磁体构造约束等离子体的磁场。', 1, '实现装置'],
      ['超导磁体', '关键技术', '部分托卡马克用超导线圈产生和维持强磁场。', 2, '使用技术'],
      ['等离子体', '物理原理', '包含自由电子与离子的物质状态，是磁约束研究的主要对象。', 1, '约束对象'],
      ['真空室', '实验装置', '为实验等离子体提供受控环境，是托卡马克的重要组成部分。', 2, '组成部件'],
      ['偏滤器', '工程系统', '将等离子体边界附近的热量和粒子导入专门的部件。', 2, '组成部件'],
      ['低温系统', '工程系统', '为超导磁体维持运行所需的低温环境。', 3, '运行条件'],
    ],
  },
  {
    slug: 'chips', category: 'computing', title: 'AI 芯片与算力',
    summary: '拆解模型推理所需的并行计算、内存带宽和芯片互连。',
    tags: ['计算', '工程', '材料'],
    source: ['NVIDIA', 'NVIDIA · 数据中心技术', 'https://www.nvidia.com/en-us/data-center/', '数据中心加速器与基础设施的产品技术概览。'],
    concepts: [
      ['AI 芯片', '核心主题', '针对训练或推理工作负载优化的计算设备。', -1, ''],
      ['并行计算', '体系结构', '把可同时执行的计算分配到多个单元。', 0, '计算方式'],
      ['矩阵乘法', '算法', '神经网络中的常见线性代数运算。', 1, '计算对象'],
      ['高带宽内存', '硬件部件', '堆叠内存技术可提供较高的数据传输速率。', 0, '存储技术'],
      ['芯片互连', '体系结构', '负责计算单元之间的数据交换。', 0, '连接方式'],
      ['模型推理', '应用', '使用训练后的模型处理输入并计算输出。', 0, '典型应用'],
      ['低精度计算', '算法', '使用较少位数表示数据，降低传输和计算开销。', 5, '优化手段'],
      ['带宽瓶颈', '工程问题', '数据传输速度不足可能限制系统吞吐。', 3, '相关问题'],
    ],
  },
  {
    slug: 'space', category: 'space', title: '太空望远镜',
    summary: '在大气层之外，光学系统如何捕获遥远的光。',
    tags: ['航天', '观测', '工程', '物理'],
    source: ['NASA', 'NASA · 太空望远镜任务', 'https://science.nasa.gov/', 'NASA 科学任务和天文观测项目的入口。'],
    concepts: [
      ['太空望远镜', '核心主题', '部署在太空中开展天文观测的仪器。', -1, ''],
      ['主镜', '硬件部件', '收集光线并将光束导向仪器。', 0, '组成部件'],
      ['红外探测', '观测技术', '接收并记录红外波段的辐射信号。', 0, '观测方式'],
      ['光谱仪', '硬件部件', '将光分解到不同波长，以分析辐射强度随波长的变化。', 0, '组成部件'],
      ['可展开结构', '工程系统', '将发射时收纳的结构在工作位置展开。', 1, '工程方案'],
      ['姿态控制', '工程系统', '控制望远镜的指向并保持观测稳定。', 0, '运行条件'],
      ['热屏蔽', '工程系统', '减弱外部辐射造成的温度变化。', 2, '运行条件'],
      ['系外行星', '观测对象', '太阳系之外环绕恒星运行的行星。', 3, '研究对象'],
    ],
  },
  {
    slug: 'materials', category: 'materials', title: '固态电池材料',
    summary: '沿着固体电解质和电极界面，理解电池材料的设计取舍。',
    tags: ['材料', '储能', '能源', '工程'],
    source: ['美国能源部', '能源部 · 科学与技术', 'https://www.energy.gov/', '能源技术研究与储能项目的背景资料入口。'],
    concepts: [
      ['固态电池', '核心主题', '以固态材料承担部分或全部电解质功能的电池。', -1, ''],
      ['固体电解质', '材料', '在固体中传输工作离子的材料。', 0, '组成材料'],
      ['电极界面', '物理原理', '相邻材料的接触区域，对离子通过和长期稳定性有影响。', 0, '关键区域'],
      ['离子电导率', '性能指标', '衡量材料传输离子能力的量。', 1, '评价指标'],
      ['氧化物电解质', '材料', '由氧化物构成的一类固体电解质。', 1, '材料类别'],
      ['硫化物电解质', '材料', '由含硫体系构成的一类固体电解质。', 1, '材料类别'],
      ['界面阻抗', '性能指标', '描述界面阻碍电荷传输的程度。', 2, '评价指标'],
      ['循环稳定性', '性能指标', '描述反复充放电后电池性能的保持能力。', 2, '影响性能'],
    ],
  },
  {
    slug: 'sodium', category: 'energy', title: '钠离子储能',
    summary: '从材料供应到系统场景，认识钠离子电池的技术路线。',
    tags: ['储能', '能源', '材料'],
    source: ['IEA', 'IEA · 能源技术与储能', 'https://www.iea.org/', '能源转型、电池产业和储能应用的研究入口。'],
    concepts: [
      ['钠离子电池', '核心主题', '以钠离子在电极间迁移来实现电能储存和释放的电池。', -1, ''],
      ['正极材料', '材料', '在电池工作时储存和释放工作离子的电极材料之一。', 0, '组成材料'],
      ['硬碳负极', '材料', '一种用于储存钠离子的碳材料。', 0, '负极路线'],
      ['电解液', '材料', '在电极间传导钠离子的介质。', 0, '组成材料'],
      ['材料供应', '产业因素', '原料供给和工艺影响规模化应用。', 1, '产业条件'],
      ['能量密度', '性能指标', '单位质量或体积所储存的能量。', 0, '评价指标'],
      ['固定式储能', '应用', '位于固定场所的储能系统，常用于电网或工业场景。', 0, '应用场景'],
      ['电池管理', '工程系统', '监测电池状态并执行保护、均衡等管理功能。', 6, '配套系统'],
    ],
  },
  {
    slug: 'quantum', category: 'physics', title: '量子计算实验',
    summary: '认识量子比特、量子门和实验室里的误差控制。',
    tags: ['计算', '物理', '观测'],
    source: ['IBM Quantum', 'IBM Quantum · 量子计算学习资源', 'https://quantum.ibm.com/', '量子计算平台和基础概念学习入口。'],
    concepts: [
      ['量子计算', '核心主题', '利用量子系统执行信息处理的计算方式。', -1, ''],
      ['量子比特', '物理原理', '量子信息处理中最基本的两能级单元。', 0, '基本单元'],
      ['量子门', '算法', '对一个或多个量子比特执行的受控操作。', 1, '操作方式'],
      ['量子测量', '物理原理', '从量子态获取可用于后续分析的经典结果。', 1, '读出方式'],
      ['退相干', '工程问题', '量子系统与环境相互作用使相干性随时间降低。', 1, '影响稳定性'],
      ['误差校正', '算法', '使用冗余编码和检测手段保护量子信息。', 0, '纠错手段'],
      ['超导量子电路', '实验装置', '用超导电路实现可控制量子比特的一种硬件路线。', 1, '硬件实现'],
      ['光学俘获', '实验装置', '利用光场俘获原子，可用于构造原子量子体系。', 1, '硬件实现'],
    ],
  },
]

export interface CatalogEntry {
  topic: TopicCard
  graph: PublicGraph
}

export function createCatalog(snapshotId: string): CatalogEntry[] {
  return seeds.map((seed, index) => {
    const [publisher, title, url, excerpt] = seed.source
    const source: Source = { id: 's1', title, url, publisher, published_at: null, fetched_at: demoPublishedAt, excerpt }
    const updated_at = new Date(Date.parse(demoPublishedAt) - index * 10 * 60_000).toISOString()
    const topic: TopicCard = {
      id: `topic_${seed.slug}`, slug: seed.slug, category: seed.category, title: seed.title,
      summary: seed.summary, tags: seed.tags, cover_url: null, updated_at,
    }
    const nodes: GraphNode[] = seed.concepts.map(([label, category, description], i) => ({
      id: `n${i + 1}`, label, category, description, source_ids: ['s1'], evidence_status: 'supported',
    }))
    return {
      topic,
      graph: {
        mode: 'snapshot', topic_id: topic.id, snapshot_id: snapshotId, graph_id: null, repository_id: null, version: null,
        title: seed.title, summary: seed.summary, tags: seed.tags, generated_at: updated_at, updated_at,
        nodes, sources: [source],
        edges: seed.concepts.flatMap(([, , description, parent, relation], i) => parent < 0 ? [] : [{
          id: `e${i}`, source_node_id: nodes[parent].id, target_node_id: nodes[i].id, relation, description,
          source_ids: ['s1'], evidence_status: 'supported' as const,
        }]),
      },
    }
  })
}

export const offlineCatalog = createCatalog(demoSnapshotId)

export function topicMatches(topic: Pick<TopicCard, 'title' | 'summary' | 'tags'>, query: string) {
  return [topic.title, topic.summary, ...topic.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase())
}

export function recommend(entries: CatalogEntry[], snapshotId: string | null, topicIds: string[], graph?: PrivateGraph, limit = 6): Recommendations {
  const excluded = new Set(topicIds)
  if (graph?.topic_id) excluded.add(graph.topic_id)
  const tags = new Set(entries.filter(({ topic }) => excluded.has(topic.id)).flatMap(({ topic }) => topic.tags).concat(graph?.tags ?? []))
  const items = entries.filter(({ topic }) => !excluded.has(topic.id))
    .map(({ topic }) => ({ topic, matched_tags: topic.tags.filter(tag => tags.has(tag)) }))
    .filter(entry => entry.matched_tags.length)
    .sort((a, b) => b.matched_tags.length - a.matched_tags.length || b.topic.updated_at.localeCompare(a.topic.updated_at) || a.topic.id.localeCompare(b.topic.id))
    .slice(0, limit)
  return { items, snapshot_id: snapshotId }
}

export function getTopicDetail(entry: CatalogEntry, entries: CatalogEntry[]): TopicDetail {
  const { topic, graph } = entry
  return {
    topic, snapshot_id: graph.snapshot_id,
    sources: [...graph.sources].sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? '')),
    related_topics: recommend(entries, graph.snapshot_id, [topic.id]).items.map(item => item.topic),
  }
}
