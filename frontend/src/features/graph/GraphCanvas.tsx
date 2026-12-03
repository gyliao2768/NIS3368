import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Focus, Minus, Plus, RotateCcw } from 'lucide-react'
import type { GraphContent } from '../../types/api'
import { Empty } from '../../components/common/Feedback'
import './orbitCanvas.css'

export type GraphSelection = { type: 'node' | 'edge'; id: string }
interface CanvasProps {
  graph: GraphContent
  selection: GraphSelection | null
  onSelect: (selection: GraphSelection) => void
  compact?: boolean
}
interface Particle { x: number; y: number; vx: number; vy: number; tx: number; ty: number; r: number; alpha: number; targetAlpha: number; layer: number }
interface Gesture { id: string; startX: number; startY: number; x: number; y: number; moved: boolean }
const colors = [['#302747', '#4b3b67'], ['#252e48', '#3c4a6a'], ['#3d2a43', '#60445e'], ['#223c40', '#36585b'], ['#3b3547', '#575066'], ['#2c2b49', '#48456c']]
const symbols = ['✳', '✧', '⌁', '◎', '☼', '✦']

export function GraphCanvas({ graph, selection, onSelect, compact = false }: CanvasProps) {
  const container = useRef<HTMLDivElement>(null)
  const elements = useRef(new Map<string, HTMLButtonElement>())
  const lines = useRef(new Map<string, SVGGElement>())
  const particles = useRef(new Map<string, Particle>())
  const gesture = useRef<Gesture | null>(null)
  const skipClick = useRef<string | null>(null)
  const [size, setSize] = useState({ width: 700, height: 500 })
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const root = graph.nodes.find(n => n.category === '核心主题')?.id ?? graph.nodes[0]?.id
  const focusedEdge = selection?.type === 'edge' ? graph.edges.find(e => e.id === selection.id) : undefined
  const focus = selection?.type === 'node' && graph.nodes.some(n => n.id === selection.id) ? selection.id : focusedEdge?.source_node_id ?? root
  const visited = useRef(new Set<string>())
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  // A different graph has a new node set; preserve exploration across edits to the same graph.
  useLayoutEffect(() => {
    const ids = new Set(graph.nodes.map(n => n.id))
    for (const id of visited.current) if (!ids.has(id)) visited.current.delete(id)
    for (const id of particles.current.keys()) if (!ids.has(id)) particles.current.delete(id)
    if (focus) visited.current.add(focus)
  }, [graph.nodes, focus])
  const neighborhood = useMemo(() => {
    const adjacency = new Map(graph.nodes.map(n => [n.id, new Set<string>()]))
    for (const e of graph.edges) {
      adjacency.get(e.source_node_id)?.add(e.target_node_id)
      adjacency.get(e.target_node_id)?.add(e.source_node_id)
    }
    const distances = new Map<string, number>()
    if (focus) {
      distances.set(focus, 0)
      const queue = [focus]
      for (let i = 0; i < queue.length; i++) {
        const id = queue[i], depth = distances.get(id)!
        if (depth >= 2) continue
        for (const next of adjacency.get(id) ?? []) if (!distances.has(next)) { distances.set(next, depth + 1); queue.push(next) }
      }
    }
    // Reveal neighbors only when visiting a node, keeping the initial canvas uncluttered.
    const revealed = new Set<string>([...visited.current, ...(focus ? [focus] : [])])
    for (const id of [...revealed]) for (const next of adjacency.get(id) ?? []) revealed.add(next)
    return { distances, revealed }
  }, [graph.nodes, graph.edges, focus])
  const visible = graph.nodes.filter(n => neighborhood.revealed.has(n.id) && (neighborhood.distances.get(n.id) ?? Infinity) <= 2)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    if (container.current) observer.observe(container.current)
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setReduced(media.matches)
    media.addEventListener('change', change)
    return () => { observer.disconnect(); media.removeEventListener('change', change) }
  }, [])

  useLayoutEffect(() => {
    const { width: w, height: h } = size
    const cx = w / 2, cy = h / 2
    const near = graph.nodes.filter(n => neighborhood.distances.get(n.id) === 1)
    const context = graph.nodes.filter(n => neighborhood.distances.get(n.id) === 2 && neighborhood.revealed.has(n.id))
    const origin = focus ? particles.current.get(focus) : undefined
    for (const node of graph.nodes) {
      let p = particles.current.get(node.id)
      if (!p) {
        p = { x: origin?.x ?? cx, y: origin?.y ?? cy, vx: 0, vy: 0, tx: cx, ty: cy, r: 45, alpha: 0, targetAlpha: 0, layer: 0 }
        particles.current.set(node.id, p)
      }
      const depth = neighborhood.distances.get(node.id) ?? Infinity
      p.targetAlpha = !neighborhood.revealed.has(node.id) ? 0 : depth <= 1 ? 1 : depth === 2 ? .22 : 0
      p.layer = depth === 0 ? 100 : depth === 1 ? 50 : depth === 2 ? 10 : 0
      if (depth === 0) { p.tx = cx; p.ty = cy; p.r = Math.min(62, w * .14) }
      else if (depth === 1 || depth === 2) {
        const ring = depth === 1 ? near : context
        const i = ring.findIndex(n => n.id === node.id)
        const angle = -Math.PI / 2 + (i + (depth === 2 ? .5 : 0)) * Math.PI * 2 / Math.max(1, ring.length)
        const radius = depth === 1 ? Math.min(w * .32, h * .32, 205) : Math.min(w * .43, h * .43)
        p.r = depth === 2 ? 29 : Math.min(48, w * .105, near.length > 8 ? 37 : 48)
        p.tx = Math.max(p.r + 12, Math.min(w - p.r - 12, cx + Math.cos(angle) * radius))
        p.ty = Math.max(p.r + 45, Math.min(h - p.r - 49, cy + Math.sin(angle) * radius))
      }
    }
  }, [graph.nodes, focus, neighborhood, size])

  useEffect(() => {
    let frame = 0, previous = 0
    const animate = (now: number) => {
      const dt = Math.min(2, previous ? (now - previous) / (1000 / 60) : 1)
      previous = now
      const { width: w, height: h } = size
      const state = particles.current
      const items = [...state.entries()]
      for (const [id, p] of items) {
        if (gesture.current?.id === id) continue
        if (reduced) { p.x = p.tx; p.y = p.ty; p.vx = p.vy = 0 }
        else { p.vx += (p.tx - p.x) * .028 * dt; p.vy += (p.ty - p.y) * .028 * dt }
      }
      if (!reduced) for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const [aid, a] = items[i], [bid, b] = items[j]
        if (a.targetAlpha < .5 || b.targetAlpha < .5) continue
        const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy) || 1
        if (distance >= a.r + b.r + 12) continue
        const force = (a.r + b.r + 12 - distance) * .022 * dt
        if (gesture.current?.id !== aid) { a.vx -= dx / distance * force; a.vy -= dy / distance * force }
        if (gesture.current?.id !== bid) { b.vx += dx / distance * force; b.vy += dy / distance * force }
      }
      for (const [id, p] of items) {
        if (gesture.current?.id !== id && !reduced) {
          const damping = Math.pow(.62, dt)
          p.vx *= damping; p.vy *= damping; p.x += p.vx * dt; p.y += p.vy * dt
        }
        p.x = Math.max(p.r + 8, Math.min(w - p.r - 8, p.x))
        p.y = Math.max(p.r + 40, Math.min(h - p.r - 45, p.y))
        p.alpha += (p.targetAlpha - p.alpha) * (1 - Math.pow(reduced ? .7 : .91, dt))
        const el = elements.current.get(id)
        if (!el) continue
        const z = zoomRef.current
        el.style.width = el.style.height = `${p.r * 2}px`
        el.style.transform = `translate(${w / 2 + (p.x - w / 2) * z - p.r}px,${h / 2 + (p.y - h / 2) * z - p.r}px) scale(${z})`
        el.style.opacity = String(p.alpha)
        el.style.zIndex = String(gesture.current?.id === id ? 200 : p.layer)
        el.classList.toggle('orbit-small', p.r < 50)
      }
      for (const edge of graph.edges) {
        const a = state.get(edge.source_node_id), b = state.get(edge.target_node_id), el = lines.current.get(edge.id)
        if (!a || !b || !el) continue
        const opacity = Math.min(a.alpha, b.alpha)
        el.style.opacity = String(opacity)
        const z = zoomRef.current
        const coordinates = { x1: w / 2 + (a.x - w / 2) * z, y1: h / 2 + (a.y - h / 2) * z, x2: w / 2 + (b.x - w / 2) * z, y2: h / 2 + (b.y - h / 2) * z }
        for (const line of el.querySelectorAll('line')) for (const [key, value] of Object.entries(coordinates)) line.setAttribute(key, String(value))
      }
      frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [graph.edges, size, reduced])

  function down(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return
    const p = particles.current.get(id)
    if (!p) return
    gesture.current = { id, startX: event.clientX, startY: event.clientY, x: p.x, y: p.y, moved: false }
    p.vx = p.vy = 0
    skipClick.current = null
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: ReactPointerEvent<HTMLButtonElement>) {
    const g = gesture.current
    if (!g) return
    if (Math.hypot(event.clientX - g.startX, event.clientY - g.startY) > 5) g.moved = true
    if (!g.moved) return
    const p = particles.current.get(g.id)!
    p.x = g.x + (event.clientX - g.startX) / zoomRef.current
    p.y = g.y + (event.clientY - g.startY) / zoomRef.current
    p.tx = p.x; p.ty = p.y
  }
  function up() {
    const g = gesture.current
    if (g?.moved) skipClick.current = g.id
    gesture.current = null
  }
  function reset() {
    visited.current.clear()
    setZoom(1)
    if (root) onSelect({ type: 'node', id: root })
  }
  const canShowEdge = (source: string, target: string) => visible.some(n => n.id === source) && visible.some(n => n.id === target)
  return <div ref={container} className={`graph-stage orbit-canvas${compact ? ' compact-stage' : ''}`} aria-label="交互式兴趣图谱">
    {graph.nodes.length ? <>
      <div className="orbit-canvas-top"><span><i />自由探索</span><button type="button" onClick={reset}><RotateCcw size={12} />回到起点</button></div>
      <svg className="orbit-edges" aria-label="图谱关系">
        {graph.edges.map(edge => <g key={edge.id} ref={el => { if (el) lines.current.set(edge.id, el); else lines.current.delete(edge.id) }}
          className={`orbit-edge${selection?.type === 'edge' && selection.id === edge.id ? ' is-selected' : ''}`}>
          <line className="orbit-edge-line" />
          <line className="orbit-edge-hit" role="button" tabIndex={canShowEdge(edge.source_node_id, edge.target_node_id) ? 0 : -1}
            aria-hidden={!canShowEdge(edge.source_node_id, edge.target_node_id)} aria-label={`查看关系 ${edge.relation} ${edge.id}`}
            style={{ pointerEvents: canShowEdge(edge.source_node_id, edge.target_node_id) ? 'stroke' : 'none' }}
            onClick={() => onSelect({ type: 'edge', id: edge.id })}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect({ type: 'edge', id: edge.id }) } }} />
        </g>)}
      </svg>
      <div className="orbit-nodes">{graph.nodes.map((node, index) => {
        const shown = visible.some(n => n.id === node.id)
        const current = focus === node.id
        const tone = colors[index % colors.length]
        return <button key={node.id} ref={el => { if (el) elements.current.set(node.id, el); else elements.current.delete(node.id) }}
          type="button" className={`orbit-node${current ? ' is-selected' : ''}`} aria-label={`查看节点 ${node.label}`}
          aria-pressed={current} aria-hidden={!shown} tabIndex={shown ? 0 : -1}
          style={{ '--orbit-color': tone[0], '--orbit-light': tone[1], pointerEvents: shown ? 'auto' : 'none' } as CSSProperties}
          onPointerDown={event => down(event, node.id)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onClick={() => { if (skipClick.current === node.id) { skipClick.current = null; return }; onSelect({ type: 'node', id: node.id }) }}>
          <span className="orbit-symbol" aria-hidden="true">{symbols[index % symbols.length]}</span>
          <strong>{node.label}</strong><small>DISCOVER</small>
        </button>
      })}</div>
      <div className="orbit-canvas-bottom"><span aria-live="polite">{visible.length} 个节点 · 远处关联自动淡出</span>
        <div className="orbit-controls" role="group" aria-label="图谱视图">
          <button type="button" aria-label="缩小" onClick={() => setZoom(z => Math.max(.5, z - .1))}><Minus size={14} /></button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="放大" onClick={() => setZoom(z => Math.min(1.7, z + .1))}><Plus size={14} /></button>
          <button type="button" aria-label="适合窗口" onClick={() => setZoom(1)}><Focus size={14} /></button>
        </div>
      </div>
    </> : <Empty title="图谱还没有节点">可以添加节点以开始整理知识。</Empty>}
  </div>
}
