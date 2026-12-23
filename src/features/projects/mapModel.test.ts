import { describe, expect, it } from 'vitest';
import { addChild, addNode, connect, mapProgress, removeNodes, sanitize, starterMap, updateNode } from './mapModel';

describe('mapa do projeto', () => {
  it('cria, liga, marca OK e calcula o progresso', () => {
    let m = starterMap('Campanha de Natal');
    const root = m.nodes[0].id;
    const a = addChild(m, root); m = a.map;
    const b = addChild(m, root); m = b.map;
    expect(m.edges).toHaveLength(2);
    expect(m.nodes.find((n) => n.id === b.id)!.y).toBe(110); // segunda filha vai para baixo
    m = updateNode(m, a.id, { text: 'Criar artes', done: true });
    m = updateNode(m, b.id, { text: 'Disparo' });
    expect(mapProgress(m)).toEqual({ done: 1, total: 3, pct: 33 });
  });
  it('não duplica ligação nem liga caixinha nela mesma', () => {
    let m = addNode(addNode({ nodes: [], edges: [] }, { x: 0, y: 0 }, 'A').map, { x: 1, y: 1 }, 'B').map;
    const [a, b] = m.nodes.map((n) => n.id);
    m = connect(m, a, b); m = connect(m, b, a); m = connect(m, a, a);
    expect(m.edges).toHaveLength(1);
  });
  it('remover caixinha remove as ligações dela', () => {
    let m = starterMap('P'); const r = m.nodes[0].id;
    m = addChild(m, r).map;
    expect(removeNodes(m, [r])).toEqual({ nodes: [m.nodes[1]], edges: [] });
  });
  it('caixinha vazia não conta no progresso; dados ruins do banco são limpos', () => {
    expect(mapProgress({ nodes: [{ id: '1', x: 0, y: 0, text: '  ', done: false }] })).toEqual({ done: 0, total: 0, pct: null });
    const s = sanitize({ nodes: [{ id: 'a', x: 1, y: 2, text: 'A', done: true }], edges: [{ id: 'e', source: 'a', target: 'zz' }] } as never);
    expect(s.edges).toEqual([]);
    expect(sanitize(null)).toEqual({ nodes: [], edges: [] });
  });
});
