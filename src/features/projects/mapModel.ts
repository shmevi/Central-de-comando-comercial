/**
 * Mapa do projeto (quadro de caixinhas ligadas, estilo mapa mental / N8N). Funções PURAS.
 * Cada caixinha tem um texto e um "OK" (feito ou entendido). Ligações vão de uma caixinha para outra.
 */
export interface MapNode { id: string; x: number; y: number; text: string; done: boolean }
export interface MapEdge { id: string; source: string; target: string }
export interface MapData { nodes: MapNode[]; edges: MapEdge[] }

export const MAX_TEXT = 500;
export const MAX_NODES = 300;
const uid = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

/** Progresso: quantas caixinhas com OK, do total (caixinhas vazias não contam). */
export function mapProgress(m: Pick<MapData, 'nodes'> | null | undefined): { done: number; total: number; pct: number | null } {
  const list = (m?.nodes ?? []).filter((n) => n.text.trim());
  const done = list.filter((n) => n.done).length;
  return { done, total: list.length, pct: list.length ? Math.round((done / list.length) * 100) : null };
}

export function addNode(m: MapData, at: { x: number; y: number }, text = ''): { map: MapData; id: string } {
  if (m.nodes.length >= MAX_NODES) return { map: m, id: '' };
  const id = uid();
  return { map: { ...m, nodes: [...m.nodes, { id, x: Math.round(at.x), y: Math.round(at.y), text: text.slice(0, MAX_TEXT), done: false }] }, id };
}

/** Nova caixinha ligada à caixinha `from`, posicionada à direita dela (abaixo das irmãs já existentes). */
export function addChild(m: MapData, from: string): { map: MapData; id: string } {
  const p = m.nodes.find((n) => n.id === from);
  if (!p) return { map: m, id: '' };
  const siblings = m.edges.filter((e) => e.source === from).length;
  const r = addNode(m, { x: p.x + 280, y: p.y + siblings * 110 });
  return r.id ? { map: connect(r.map, from, r.id), id: r.id } : r;
}

/** Liga duas caixinhas (sem duplicar e sem ligar uma caixinha nela mesma). */
export function connect(m: MapData, source: string, target: string): MapData {
  if (source === target || !m.nodes.some((n) => n.id === source) || !m.nodes.some((n) => n.id === target)) return m;
  if (m.edges.some((e) => (e.source === source && e.target === target) || (e.source === target && e.target === source))) return m;
  return { ...m, edges: [...m.edges, { id: uid(), source, target }] };
}

/** Remove caixinhas e as ligações que tocam nelas. */
export function removeNodes(m: MapData, ids: string[]): MapData {
  const s = new Set(ids);
  return { nodes: m.nodes.filter((n) => !s.has(n.id)), edges: m.edges.filter((e) => !s.has(e.source) && !s.has(e.target)) };
}

export const removeEdges = (m: MapData, ids: string[]): MapData => ({ ...m, edges: m.edges.filter((e) => !ids.includes(e.id)) });
export const updateNode = (m: MapData, id: string, patch: Partial<Omit<MapNode, 'id'>>): MapData =>
  ({ ...m, nodes: m.nodes.map((n) => (n.id === id ? { ...n, ...patch, text: (patch.text ?? n.text).slice(0, MAX_TEXT) } : n)) });

/** Mapa inicial de um projeto: uma caixinha central com o nome dele. */
export function starterMap(projectName: string): MapData {
  return { nodes: [{ id: uid(), x: 0, y: 0, text: projectName.slice(0, MAX_TEXT), done: false }], edges: [] };
}

/** Limpa dados vindos do banco (ligações soltas, campos faltando). */
export function sanitize(m: Partial<MapData> | null | undefined): MapData {
  const nodes = (Array.isArray(m?.nodes) ? m!.nodes : []).filter((n): n is MapNode => !!n && typeof n.id === 'string')
    .map((n) => ({ id: n.id, x: Number(n.x) || 0, y: Number(n.y) || 0, text: String(n.text ?? '').slice(0, MAX_TEXT), done: !!n.done }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (Array.isArray(m?.edges) ? m!.edges : []).filter((e): e is MapEdge => !!e && ids.has(e.source) && ids.has(e.target) && e.source !== e.target);
  return { nodes, edges };
}
