import { presetCovers } from '../../features/topics/presetCovers'
import type { Category, GraphNode, PrivateGraph, PublicGraph, Recommendations, Source, TopicCard, TopicDetail } from '../../types/api'

export const demoSnapshotId = 'demo-v1'
export const demoPublishedAt = '2026-11-30T03:20:00Z'
export const presetCategories: Readonly<Record<string, string>> = {
  computing: 'technology', materials: 'science', physics: 'science',
}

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
  supported?: number[]
  source?: [publisher: string, title: string, url: string, excerpt: string]
  concepts: Concept[]
}

const seeds: Seed[] = [
  {
    slug: 'fusion', category: 'energy', title: '可控核聚变',
    summary: '从磁约束到托卡马克，沿着等离子体、超导磁体和工程系统，理解实验装置如何创造聚变条件。',
    tags: ['聚变', '能源', '工程', '材料'],
    source: ['ITER', 'ITER 托卡马克及主要部件', 'https://www.iter.org/components?id=0', '说明磁体、真空室、偏滤器和低温系统在 ITER 装置中的作用。'],
    supported: [1, 2, 3, 5, 6, 7],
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
    source: ['NASA', '韦布空间望远镜概览', 'https://science.nasa.gov/mission/webb/science-overview/science-explainers/telescope-overview/', '介绍韦布的分段主镜、红外观测和遮阳板设计。'],
    supported: [1, 2, 4, 6],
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
    source: ['国际能源署', '全球电动汽车展望 2026 · 电动汽车电池', 'https://www.iea.org/reports/global-ev-outlook-2026/electric-vehicle-batteries', '报告比较钠离子电池的能量密度、硬碳供应链以及固定式储能应用。'],
    supported: [2, 4, 5, 6],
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
  {
    slug: 'databases', category: 'computing', title: '数据库与数据工程',
    summary: '从数据库事务切入，了解一组写操作如何一起提交或撤销。',
    tags: ['计算', '数据库', '数据工程'],
    source: ['PostgreSQL', 'PostgreSQL 文档 · 事务', 'https://www.postgresql.org/docs/current/tutorial-transactions.html', '官方教程通过账户转账例子说明事务、提交、回滚与保存点。'],
    supported: [0, 1, 2, 3],
    concepts: [
      ['数据库事务', '核心主题', '事务把多个数据库操作作为一个整体执行。', -1, ''],
      ['提交', '数据库操作', '使用 COMMIT 确认事务中的更新。', 0, '确认方式'],
      ['回滚', '数据库操作', '使用 ROLLBACK 放弃当前事务的更新。', 0, '撤销方式'],
      ['保存点', '数据库操作', '设定保存点后，可以回滚保存点之后的操作。', 2, '部分回滚'],
    ],
  },
  {
    slug: 'renewable-energy', category: 'energy', title: '新能源与储能',
    summary: '沿着风电、光伏和储能调度，探索可再生电力如何接入电网。',
    tags: ['能源', '风电', '光伏', '储能'],
    concepts: [
      ['可再生电力', '核心主题', '从可自然补充的能源获得电力。', -1, ''],
      ['风力发电', '技术路线', '利用风带动风轮转动，再由发电机输出电力。', 0, '发电方式'],
      ['光伏发电', '技术路线', '由光伏组件将光能直接转换为电能。', 0, '发电方式'],
      ['储能调度', '工程问题', '根据电网负荷、可再生能源出力和设备约束安排储能充放电。', 0, '并网议题'],
    ],
  },
  {
    slug: 'business', category: 'computing', title: '商业与管理 · 商业分析',
    summary: '用市场细分、绩效评价和实验迭代组织经营分析问题。',
    tags: ['商业', '数据分析', '计算'],
    concepts: [
      ['商业分析', '核心主题', '整理经营数据并提出可检验的问题，为业务决策提供参考。', -1, ''],
      ['市场细分', '分析方法', '按行为、需求或交易特征划分目标客户群体。', 0, '分析方法'],
      ['绩效评价', '经营分析', '选取与经营目标相关的指标，观察实际结果和预期目标之间的差距。', 0, '分析方法'],
      ['实验迭代', '验证方法', '通过比较实验组和对照组的结果估计业务措施的影响，再根据结果调整方案。', 0, '验证方法'],
    ],
  },
]

export interface CatalogEntry {
  topic: TopicCard
  graph: PublicGraph
}

export function createCatalog(snapshotId: string): CatalogEntry[] {
  return seeds.map((seed, index) => {
    const sources: Source[] = seed.source ? [{
      id: 's1', publisher: seed.source[0], title: seed.source[1], url: seed.source[2],
      excerpt: seed.source[3], published_at: null, fetched_at: null,
    }] : []
    const evidence = (index: number) => sources.length && seed.supported?.includes(index)
      ? { source_ids: ['s1'], evidence_status: 'supported' as const }
      : { source_ids: [], evidence_status: 'insufficient' as const }
    const updated_at = new Date(Date.parse(demoPublishedAt) - index * 10 * 60_000).toISOString()
    const topic: TopicCard = {
      id: `topic_${seed.slug}`, slug: seed.slug, category: seed.category, title: seed.title,
      summary: seed.summary, tags: seed.tags, cover_url: presetCovers.get(seed.slug) ?? null, updated_at,
    }
    const nodes: GraphNode[] = seed.concepts.map(([label, category, description], i) => ({
      id: `n${i + 1}`, label, category, description, ...evidence(i),
    }))
    return {
      topic,
      graph: {
        mode: 'snapshot', topic_id: topic.id, snapshot_id: snapshotId, graph_id: null, repository_id: null, version: null,
        title: seed.title, summary: seed.summary, tags: seed.tags, generated_at: updated_at, updated_at,
        nodes, sources,
        edges: seed.concepts.flatMap(([, , description, parent, relation], i) => parent < 0 ? [] : [{
          id: `e${i}`, source_node_id: nodes[parent].id, target_node_id: nodes[i].id, relation,
          description: `${nodes[parent].label}与${nodes[i].label}（${relation}）。${description}`,
          ...evidence(i),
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
