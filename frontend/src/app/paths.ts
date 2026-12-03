import { withQuery } from '../services/api/client'

export function topicPath(id: string, options: { graph?: boolean; snapshot?: string | null; offline?: boolean } = {}) {
  return withQuery(`/topics/${encodeURIComponent(id)}${options.graph ? '/explore' : ''}`, {
    snapshot: options.snapshot, offline: options.offline ? '1' : undefined,
  })
}

export const repositoryPath = (id?: string) => withQuery('/repositories', { repository: id })
export const privateGraphPath = (repo: string, graph: string) =>
  `/repositories/${encodeURIComponent(repo)}/graphs/${encodeURIComponent(graph)}`

export function internalReturn(value: unknown) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') &&
    !/[\\\u0000-\u001f]/.test(value) && !/^\/login(?:[/?#]|$)/.test(value) ? value : '/repositories'
}
