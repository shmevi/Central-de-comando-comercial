import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Background, BackgroundVariant, Controls, Handle, MiniMap, Position, ReactFlow, ReactFlowProvider,
  addEdge, useEdgesState, useNodesState, useReactFlow,
  type Connection, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowLeft, Check, HelpCircle, Plus, Trash2 } from 'lucide-react';
import { useCollection } from '@/data/store';
import { Button } from '@/components/ui/button';
import { Loading, EmptyState, Progress } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { MAX_NODES, MAX_TEXT, mapProgress, sanitize, starterMap, type MapData } from './mapModel';

type BoxData = { text: string; done: boolean; editing?: boolean };
type Box = Node<BoxData, 'caixa'>;

/** Ações que a caixinha chama (passadas por contexto para o nó não depender do pai). */
const Ctx = React.createContext<{ set: (id: string, patch: Partial<BoxData>) => void; child: (id: string) => void }>({ set: () => {}, child: () => {} });

function BoxNode({ id, data, selected }: NodeProps<Box>) {
  const { set, child } = React.useContext(Ctx);
  const [draft, setDraft] = React.useState(data.text);
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => { if (data.editing) { setDraft(data.text); setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 0); } }, [data.editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => set(id, { text: draft.trim().slice(0, MAX_TEXT), editing: false });
  return (
    <div className={cn('group relative w-[220px] rounded-xl border bg-surface px-3 py-2.5 text-sm shadow-elev-1 transition',
      data.done ? 'border-success/60 bg-success/5' : 'border-border', selected && 'ring-2 ring-gold-300/70')}>
      <Handle type="target" position={Position.Left} className="!h-3 !w-3 !border-2 !border-surface !bg-gold-300" />
      <div className="flex items-start gap-2">
        <button type="button" aria-label={data.done ? `Desmarcar OK de ${data.text || 'caixinha'}` : `Marcar OK em ${data.text || 'caixinha'}`} aria-pressed={data.done}
          onClick={() => set(id, { done: !data.done })}
          className={cn('nodrag mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition', data.done ? 'border-success bg-success text-black' : 'border-border hover:border-gold-300')}>
          {data.done && <Check size={13} strokeWidth={3} />}
        </button>
        {data.editing ? (
          <textarea ref={ref} rows={Math.min(6, Math.max(2, draft.split('\n').length))} value={draft} maxLength={MAX_TEXT} aria-label="Texto da caixinha"
            onChange={(e) => setDraft(e.target.value)} onBlur={save}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === 'Escape') set(id, { editing: false }); e.stopPropagation(); }}
            className="nodrag nowheel min-w-0 flex-1 resize-none rounded-md bg-surface-2 px-1.5 py-1 text-sm outline-none" />
        ) : (
          <p className={cn('min-w-0 flex-1 cursor-text whitespace-pre-wrap break-words leading-snug', data.done && 'text-muted line-through decoration-success/60', !data.text && 'italic text-muted')}
            onDoubleClick={() => set(id, { editing: true })}>{data.text || 'Toque duas vezes para escrever'}</p>
        )}
      </div>
      <button type="button" aria-label="Nova caixinha ligada a esta" title="Nova caixinha ligada a esta" onClick={() => child(id)}
        className="nodrag absolute -right-3 top-1/2 grid h-6 w-6 -translate-y-1/2 translate-x-full place-items-center rounded-full border border-border bg-surface-2 text-muted opacity-0 transition hover:text-gold group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100">
        <Plus size={13} />
      </button>
      <Handle type="source" position={Position.Right} className="!h-3 !w-3 !border-2 !border-surface !bg-gold-300" />
    </div>
  );
}
const NODE_TYPES = { caixa: BoxNode };

const toFlow = (m: MapData): { nodes: Box[]; edges: Edge[] } => ({
  nodes: m.nodes.map((n) => ({ id: n.id, type: 'caixa', position: { x: n.x, y: n.y }, data: { text: n.text, done: n.done } })),
  edges: m.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
});
const fromFlow = (nodes: Box[], edges: Edge[]): MapData => ({
  nodes: nodes.map((n) => ({ id: n.id, x: Math.round(n.position.x), y: Math.round(n.position.y), text: n.data.text, done: n.data.done })),
  edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
});
const newId = () => crypto.randomUUID();

function Board({ initial, onChange }: { initial: MapData; onChange: (m: MapData) => void }) {
  const start = React.useMemo(() => toFlow(initial), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [nodes, setNodes, onNodesChange] = useNodesState<Box>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(start.edges);
  const { screenToFlowPosition, fitView, setCenter, getZoom } = useReactFlow();
  const toast = useToast();
  const [help, setHelp] = React.useState(false);

  // Salva sempre que caixinhas ou ligações mudam (o pai espera um pouco antes de gravar).
  const first = React.useRef(true);
  React.useEffect(() => { if (first.current) { first.current = false; return; } onChange(fromFlow(nodes, edges)); }, [nodes, edges]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = React.useCallback((id: string, patch: Partial<BoxData>) => setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))), [setNodes]);
  const add = React.useCallback((pos: { x: number; y: number }, link?: string) => {
    if (nodes.length >= MAX_NODES) { toast(`No máximo ${MAX_NODES} caixinhas por projeto.`, 'erro'); return; }
    const id = newId();
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { id, type: 'caixa', position: pos, selected: true, data: { text: '', done: false, editing: true } }]);
    if (link) setEdges((es) => [...es, { id: newId(), source: link, target: id }]);
    // Leva a tela até a caixinha nova (no celular ela nasceria fora da vista).
    setTimeout(() => setCenter(pos.x + 110, pos.y + 30, { zoom: Math.max(getZoom(), 0.8), duration: 250 }), 0);
  }, [nodes.length, setNodes, setEdges, toast, setCenter, getZoom]);
  const child = React.useCallback((from: string) => {
    const p = nodes.find((n) => n.id === from); if (!p) return;
    const kids = edges.filter((e) => e.source === from).length;
    add({ x: p.position.x + 280, y: p.position.y + kids * 110 }, from);
  }, [nodes, edges, add]);
  const onConnect = React.useCallback((c: Connection) => {
    if (c.source === c.target) return;
    setEdges((es) => (es.some((e) => (e.source === c.source && e.target === c.target) || (e.source === c.target && e.target === c.source)) ? es : addEdge({ ...c, id: newId() }, es)));
  }, [setEdges]);
  const selected = nodes.filter((n) => n.selected).length + edges.filter((e) => e.selected).length;
  const removeSelected = () => { setNodes((ns) => ns.filter((n) => !n.selected)); setEdges((es) => { const gone = new Set(nodes.filter((n) => n.selected).map((n) => n.id)); return es.filter((e) => !e.selected && !gone.has(e.source) && !gone.has(e.target)); }); };
  const centerAdd = () => { const el = document.querySelector('.react-flow'); const r = el?.getBoundingClientRect(); add(screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 600) / 2 - 110, y: (r?.top ?? 0) + (r?.height ?? 400) / 2 - 30 })); };
  const prog = mapProgress(fromFlow(nodes, edges));

  return (
    <Ctx.Provider value={{ set, child }}>
      <div className="relative h-full w-full">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
          colorMode="dark" fitView fitViewOptions={{ padding: 0.3, maxZoom: 1.1 }} minZoom={0.2} maxZoom={2} deleteKeyCode={['Delete', 'Backspace']}
          defaultEdgeOptions={{ type: 'smoothstep', style: { stroke: 'rgb(var(--gold-300))', strokeWidth: 2 } }}
          connectionLineStyle={{ stroke: 'rgb(var(--gold-300))', strokeWidth: 2 }}
          onDoubleClick={(e) => { if ((e.target as HTMLElement).classList.contains('react-flow__pane')) add(screenToFlowPosition({ x: e.clientX - 110, y: e.clientY - 20 })); }}
          zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }} className="!bg-transparent">
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="rgb(var(--border))" />
          <Controls showInteractive={false} position="bottom-left" />
          <MiniMap pannable zoomable position="bottom-right" className="!hidden sm:!block" nodeColor={(n) => ((n.data as BoxData).done ? 'rgb(var(--success))' : 'rgb(var(--gold-300))')} maskColor="rgb(0 0 0 / .55)" />
        </ReactFlow>

        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-center gap-2 p-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-border bg-surface/95 p-1.5 shadow-elev-1 backdrop-blur">
            <Button size="sm" onClick={centerAdd}><Plus size={14} />Caixinha</Button>
            <Button size="sm" variant="ghost" disabled={!selected} onClick={removeSelected} aria-label="Apagar selecionados"><Trash2 size={14} /><span className="hidden sm:inline">Apagar</span></Button>
            <Button size="sm" variant="ghost" onClick={() => fitView({ padding: 0.3, duration: 300 })}>Centralizar</Button>
            <Button size="sm" variant="ghost" aria-label="Como usar" onClick={() => setHelp(!help)}><HelpCircle size={14} /></Button>
          </div>
          <div className="pointer-events-auto ml-auto min-w-[150px] rounded-xl border border-border bg-surface/95 px-3 py-1.5 text-xs shadow-elev-1 backdrop-blur" aria-live="polite">
            <div className="mb-1 flex justify-between gap-3"><span className="text-muted">OK</span><b className="tabular-nums">{prog.done} de {prog.total}</b></div>
            <Progress value={prog.pct ?? 0} label="Caixinhas com OK" className="h-1.5" />
          </div>
        </div>
        {help && (
          <div className="absolute left-3 top-16 z-10 max-w-xs rounded-xl border border-border bg-surface p-3 text-xs shadow-elev-2">
            <ul className="space-y-1.5">
              <li><b>Nova caixinha:</b> botão Caixinha, duplo clique no fundo ou o <b>+</b> ao lado de uma caixinha (já sai ligada).</li>
              <li><b>Ligar:</b> puxe a bolinha dourada da direita até outra caixinha.</li>
              <li><b>Escrever:</b> duplo clique no texto. Enter salva; Shift+Enter quebra linha.</li>
              <li><b>OK:</b> o quadradinho à esquerda marca o que foi feito ou entendido.</li>
              <li><b>Apagar:</b> selecione (caixinha ou ligação) e use Apagar ou a tecla Delete.</li>
            </ul>
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

/** Página /projetos/:id — o mapa do projeto em tela cheia. Grava sozinho. */
export default function ProjectMapPage() {
  const { id = '' } = useParams();
  const projects = useCollection('projects');
  const maps = useCollection('project_maps');
  const toast = useToast();
  const project = projects.items.find((p) => p.id === id);
  const row = maps.items.find((m) => m.project_id === id) ?? null;
  const [status, setStatus] = React.useState<'salvo' | 'salvando' | 'erro'>('salvo');
  // Gravação em fila: uma por vez (a primeira cria o registro; as seguintes só atualizam), sempre com a versão mais nova.
  const pending = React.useRef<MapData | null>(null);
  const busy = React.useRef(false);
  const timer = React.useRef<number>();
  const rowId = React.useRef<string | null>(null);
  const api = React.useRef({ maps, toast, id });
  api.current = { maps, toast, id };
  if (!rowId.current && row?.id) rowId.current = row.id;

  const flush = React.useRef(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (pending.current) {
        const m = pending.current; pending.current = null;
        const { maps: col, id: pid } = api.current;
        if (rowId.current) await col.update(rowId.current, { nodes: m.nodes, edges: m.edges });
        else rowId.current = (await col.create({ project_id: pid, nodes: m.nodes, edges: m.edges })).id;
      }
      setStatus('salvo');
    } catch (e) { setStatus('erro'); api.current.toast((e as Error).message, 'erro'); }
    finally { busy.current = false; }
  }).current;
  const onChange = React.useCallback((m: MapData) => { pending.current = m; setStatus('salvando'); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 600); }, [flush]);
  // Só ao sair da página: grava o que ainda não foi gravado.
  React.useEffect(() => () => { window.clearTimeout(timer.current); void flush(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!projects.loaded || !maps.loaded) return <Loading />;
  if (!project) return <EmptyState title="Projeto não encontrado" action={<Button asChild variant="secondary"><Link to="/projetos">Voltar aos projetos</Link></Button>} />;
  const initial = row ? sanitize(row) : starterMap(project.name);

  return (
    <div className="flex h-[calc(100dvh-15rem)] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border/70 bg-surface/40 lg:h-[calc(100dvh-9.5rem)]">
      <div className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5 sm:px-6">
        <Button asChild variant="ghost" size="icon" aria-label="Voltar aos projetos"><Link to="/projetos"><ArrowLeft size={18} /></Link></Button>
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Mapa do projeto</p>
          <h1 className="truncate font-display text-lg font-semibold">{project.name}</h1>
        </div>
        <span className={cn('text-xs', status === 'erro' ? 'text-danger' : 'text-muted')} aria-live="polite">{status === 'salvando' ? 'Salvando…' : status === 'erro' ? 'Não salvou' : 'Salvo'}</span>
      </div>
      <div className="min-h-0 flex-1">
        <ReactFlowProvider><Board key={id} initial={initial} onChange={onChange} /></ReactFlowProvider>
      </div>
    </div>
  );
}
