'use client';

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSearchParams } from 'next/navigation';
import {
  addEdge,
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type OnConnectEnd,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Archive,
  CheckCircle2,
  Copy,
  Download,
  Eraser,
  FileImage,
  FileText,
  Film,
  FolderPlus,
  ImagePlus,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  Maximize2,
  Package,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCw,
  Save,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CanvasActionsProvider } from '@/components/canvas/canvas-context';
import {
  AssetInputNode,
  ImageGenNode,
  LlmFissionNode,
  ProductInputNode,
  ResultDisplayNode,
  StoryboardNode,
  TextNoteNode,
  VideoGenNode,
  type WorkflowNode,
} from '@/components/canvas/custom-nodes';
import {
  EmptyCanvasLaunchpad,
  type LaunchpadActionType,
} from '@/components/canvas/empty-canvas-launchpad';
import {
  FloatingNodeComposer,
  type CanvasReferenceItem,
} from '@/components/canvas/floating-node-composer';
import { NodeInspector } from '@/components/canvas/node-inspector';
import {
  CANVAS_NODE_PALETTE,
  QuickAddMenu,
  type QuickAddSelection,
} from '@/components/canvas/quick-add-menu';
import { CANVAS_TEMPLATES } from '@/lib/canvas-templates';
import { streamAiChat } from '@/lib/ai-stream';
import type {
  Asset,
  CanvasFlowEdge,
  CanvasFlowNode,
  CanvasNodeData,
  CanvasNodeKind,
  CanvasWorkflow,
  Product,
  StoryboardPromptCard,
} from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

// Module-level constant nodeTypes as required by React Flow
const nodeTypes = {
  textNote: TextNoteNode,
  productInput: ProductInputNode,
  assetInput: AssetInputNode,
  llmFission: LlmFissionNode,
  storyboard: StoryboardNode,
  imageGen: ImageGenNode,
  videoGen: VideoGenNode,
  resultDisplay: ResultDisplayNode,
};

const SOURCE_ONLY_KINDS = new Set<string>(['productInput', 'assetInput', 'textNote']);

const NODE_LABEL_PREFIX: Record<CanvasNodeKind, string> = {
  imageGen: '图片节点',
  videoGen: '视频节点',
  llmFission: '剧本节点',
  storyboard: '分镜节点',
  textNote: '提示词卡片',
  productInput: '产品节点',
  assetInput: '素材节点',
  resultDisplay: '成果节点',
};

const DEFAULT_EDGE_OPTIONS = {
  type: 'default',
  markerEnd: {
    type: MarkerType.ArrowClosed,
    width: 16,
    height: 16,
    color: '#94a3b8',
  },
  style: {
    strokeWidth: 2.2,
    stroke: '#71717a',
  },
};

function parseStoryboardJson(raw: string): StoryboardPromptCard[] {
  try {
    const cleaned = raw
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start !== -1 && end !== -1) {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(parsed)) return parsed as StoryboardPromptCard[];
    }
  } catch {
    // fallback below
  }
  return [];
}

function getDownstreamIds(startId: string, edges: Edge[]): string[] {
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const e of edges) {
    if (e.source === startId && !visited.has(e.target)) {
      visited.add(e.target);
      queue.push(e.target);
    }
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    order.push(curr);
    for (const e of edges) {
      if (e.source === curr && !visited.has(e.target)) {
        visited.add(e.target);
        queue.push(e.target);
      }
    }
  }
  return order;
}

function wouldCreateCycle(source: string, target: string, edges: Edge[]): boolean {
  if (source === target) return true;
  const downstreamOfTarget = getDownstreamIds(target, edges);
  return downstreamOfTarget.includes(source);
}

function topoSortSubset(subsetIds: Set<string>, edges: Edge[]): string[] {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  subsetIds.forEach((id) => {
    inDegree.set(id, 0);
    adj.set(id, []);
  });

  for (const e of edges) {
    if (subsetIds.has(e.source) && subsetIds.has(e.target)) {
      adj.get(e.source)!.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
    }
  }

  const queue: string[] = [];
  inDegree.forEach((deg, id) => {
    if (deg === 0) queue.push(id);
  });

  const sorted: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    sorted.push(u);
    for (const v of adj.get(u) || []) {
      const nextDeg = (inDegree.get(v) || 0) - 1;
      inDegree.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  subsetIds.forEach((id) => {
    if (!sorted.includes(id)) sorted.push(id);
  });

  return sorted;
}

function pickBestHandles(
  src: WorkflowNode,
  tgt: WorkflowNode
): { sourceHandle: string; targetHandle: string } {
  const sw = src.measured?.width || 340;
  const sh = src.measured?.height || 230;
  const tw = tgt.measured?.width || 340;
  const th = tgt.measured?.height || 230;

  const dx = tgt.position.x + tw / 2 - (src.position.x + sw / 2);
  const dy = tgt.position.y + th / 2 - (src.position.y + sh / 2);

  if (Math.abs(dy) > Math.abs(dx) * 1.15) {
    return dy < 0
      ? { sourceHandle: 'top', targetHandle: 'bottom' }
      : { sourceHandle: 'bottom', targetHandle: 'top' };
  }
  return dx >= 0
    ? { sourceHandle: 'right', targetHandle: 'left' }
    : { sourceHandle: 'left', targetHandle: 'right' };
}

function buildDefaultNodeData(
  kind: CanvasNodeKind,
  seqLabel: string,
  extra?: Partial<CanvasNodeData>
): CanvasNodeData {
  const base: CanvasNodeData = {
    label: seqLabel,
    status: SOURCE_ONLY_KINDS.has(kind) ? 'done' : 'idle',
  };
  if (kind === 'textNote') {
    base.noteText = '';
  } else if (kind === 'llmFission') {
    base.fissionMode = 'original_script';
    base.instruction = '';
    base.outputText = '';
  } else if (kind === 'storyboard') {
    base.shotCount = 3;
    base.aspectRatio = '16:9';
    base.selectedShotIndex = 0;
    base.shots = [];
  } else if (kind === 'imageGen') {
    base.aspectRatio = '16:9';
    base.mediaMode = 't2i';
    base.batchCount = 1;
    base.resolution = '1920x1080';
  } else if (kind === 'videoGen') {
    base.aspectRatio = '16:9';
    base.mediaMode = 'i2v';
    base.durationSec = 5;
    base.resolution = '720p';
    base.cameraMovement = 'push_in';
    base.fps = 24;
  } else if (kind === 'resultDisplay') {
    base.status = 'idle';
  }
  return { ...base, ...extra };
}

interface QuickAddState {
  open: boolean;
  screenX: number;
  screenY: number;
  flowPosition: { x: number; y: number };
  connectFromNodeId?: string | null;
  connectFromKind?: CanvasNodeKind | null;
  connectFromLabel?: string | null;
}

interface NodeContextMenuState {
  open: boolean;
  nodeId: string;
  screenX: number;
  screenY: number;
}

interface HistorySnapshot {
  nodes: WorkflowNode[];
  edges: Edge[];
}

function CanvasEditor() {
  const searchParams = useSearchParams();
  const { activeWorkspaceId, products, apiConfigs } = useWorkspace();
  const {
    screenToFlowPosition,
    flowToScreenPosition,
    fitView,
    getViewport,
    setViewport,
  } = useReactFlow();

  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const multiUploadInputRef = useRef<HTMLInputElement | null>(null);
  const lastPaneClickRef = useRef<{ time: number; x: number; y: number }>({
    time: 0,
    x: 0,
    y: 0,
  });

  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const nodesRef = useRef<WorkflowNode[]>(nodes);
  const edgesRef = useRef<Edge[]>(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const [workflows, setWorkflows] = useState<CanvasWorkflow[]>([]);
  const [activeWorkflowId, setActiveWorkflowId] = useState<string>('');
  const [workflowName, setWorkflowName] = useState('无标题创作画布');
  const [assets, setAssets] = useState<Asset[]>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [newWfOpen, setNewWfOpen] = useState(false);
  const [newWfName, setNewWfName] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [archivingAll, setArchivingAll] = useState(false);
  const [zoomPercent, setZoomPercent] = useState<number>(100);

  const [past, setPast] = useState<HistorySnapshot[]>([]);
  const [future, setFuture] = useState<HistorySnapshot[]>([]);
  const clipboardRef = useRef<WorkflowNode | null>(null);
  const hydratedRef = useRef(false);

  const [quickAdd, setQuickAdd] = useState<QuickAddState>({
    open: false,
    screenX: 240,
    screenY: 180,
    flowPosition: { x: 240, y: 180 },
  });

  const [nodeCtxMenu, setNodeCtxMenu] = useState<NodeContextMenuState>({
    open: false,
    nodeId: '',
    screenX: 0,
    screenY: 0,
  });

  const activeTextConfigs = useMemo(
    () =>
      apiConfigs.filter(
        (c) => c.is_active && c.api_type === 'text' && (c.models || []).length > 0
      ),
    [apiConfigs]
  );

  const getNextSeqLabel = useCallback((kind: CanvasNodeKind) => {
    const prefix = NODE_LABEL_PREFIX[kind] || '节点';
    const count = nodesRef.current.filter((n) => n.type === kind).length + 1;
    return `${prefix} ${count}`;
  }, []);

  const getDefaultConfigBinding = useCallback(
    (kind: CanvasNodeKind): { configId?: string; model?: string } => {
      if (kind === 'imageGen') {
        const defImg =
          apiConfigs.find(
            (c) =>
              c.is_active &&
              c.api_type === 'image' &&
              c.is_default &&
              c.image_models.length > 0
          ) ||
          apiConfigs.find(
            (c) => c.is_active && c.api_type === 'image' && c.image_models.length > 0
          );
        if (defImg) return { configId: defImg.id, model: defImg.image_models[0] };
      } else if (kind === 'videoGen') {
        const defVid =
          apiConfigs.find(
            (c) =>
              c.is_active &&
              c.api_type === 'video' &&
              c.is_default &&
              c.video_models.length > 0
          ) ||
          apiConfigs.find(
            (c) => c.is_active && c.api_type === 'video' && c.video_models.length > 0
          );
        if (defVid) return { configId: defVid.id, model: defVid.video_models[0] };
      } else if (kind === 'llmFission' || kind === 'storyboard') {
        const defTxt =
          activeTextConfigs.find((c) => c.is_default) || activeTextConfigs[0];
        if (defTxt) return { configId: defTxt.id, model: defTxt.models[0] };
      }
      return {};
    },
    [apiConfigs, activeTextConfigs]
  );

  const pushHistory = useCallback(() => {
    setPast((prev) => [
      ...prev.slice(-29),
      {
        nodes: structuredClone(nodesRef.current),
        edges: structuredClone(edgesRef.current),
      },
    ]);
    setFuture([]);
    setSaveState('dirty');
  }, []);

  const handleUndo = useCallback(() => {
    setPast((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFuture((f) => [
        {
          nodes: structuredClone(nodesRef.current),
          edges: structuredClone(edgesRef.current),
        },
        ...f.slice(0, 29),
      ]);
      setNodes(last.nodes);
      setEdges(last.edges);
      setSaveState('dirty');
      toast.info('已撤销上一步操作');
      return prev.slice(0, -1);
    });
  }, [setNodes, setEdges]);

  const handleRedo = useCallback(() => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const [next, ...rest] = prev;
      setPast((p) => [
        ...p.slice(-29),
        {
          nodes: structuredClone(nodesRef.current),
          edges: structuredClone(edgesRef.current),
        },
      ]);
      setNodes(next.nodes);
      setEdges(next.edges);
      setSaveState('dirty');
      toast.info('已重做操作');
      return rest;
    });
  }, [setNodes, setEdges]);

  const loadAssets = useCallback(async () => {
    if (!activeWorkspaceId) return;
    const res = await fetch(
      `/api/assets?workspaceId=${encodeURIComponent(activeWorkspaceId)}`
    );
    if (res.ok) {
      const data = await res.json();
      setAssets(Array.isArray(data.assets) ? data.assets : []);
    }
  }, [activeWorkspaceId]);

  const applyWorkflowToCanvas = useCallback(
    (wf: CanvasWorkflow) => {
      hydratedRef.current = false;
      setActiveWorkflowId(wf.id);
      setWorkflowName(wf.name);
      setNodes((wf.nodes || []) as WorkflowNode[]);
      setEdges((wf.edges || []) as Edge[]);
      setSelectedNodeId(null);
      setPast([]);
      setFuture([]);
      setSaveState('saved');
      setTimeout(() => {
        if ((wf.nodes || []).length > 0) {
          if (wf.viewport && typeof wf.viewport.zoom === 'number' && wf.viewport.zoom > 0.1) {
            setViewport(wf.viewport, { duration: 150 });
            setZoomPercent(Math.round(wf.viewport.zoom * 100));
          } else {
            fitView({ padding: 0.22 });
          }
        } else {
          setViewport({ x: 0, y: 0, zoom: 1 });
          setZoomPercent(100);
        }
        hydratedRef.current = true;
      }, 90);
    },
    [setNodes, setEdges, setViewport, fitView]
  );

  const loadWorkflows = useCallback(async () => {
    if (!activeWorkspaceId) return;
    const res = await fetch(
      `/api/canvas/workflows?workspaceId=${encodeURIComponent(activeWorkspaceId)}`
    );
    if (!res.ok) return;
    const data = await res.json();
    const list: CanvasWorkflow[] = Array.isArray(data.workflows)
      ? data.workflows
      : [];
    setWorkflows(list);

    const requestedWfId = searchParams.get('workflowId');
    if (list.length > 0) {
      const target =
        (requestedWfId && list.find((w) => w.id === requestedWfId)) || list[0];
      applyWorkflowToCanvas(target);
    } else {
      setActiveWorkflowId('');
      setWorkflowName('无标题创作画布');
      setNodes([]);
      setEdges([]);
      setSelectedNodeId(null);
      setTimeout(() => {
        setViewport({ x: 0, y: 0, zoom: 1 });
        hydratedRef.current = true;
      }, 60);
    }
  }, [activeWorkspaceId, searchParams, applyWorkflowToCanvas, setNodes, setEdges, setViewport]);

  useEffect(() => {
    loadAssets();
    loadWorkflows();
  }, [loadAssets, loadWorkflows]);

  const handleSaveWorkflow = useCallback(
    async (silent = false) => {
      if (!activeWorkspaceId) return;
      setSaving(true);
      setSaveState('saving');
      try {
        const cleanNodes = nodesRef.current.map((n) => ({
          id: n.id,
          type: (n.type || 'llmFission') as CanvasNodeKind,
          position: n.position,
          data: n.data,
        })) as CanvasFlowNode[];

        const cleanEdges = edgesRef.current.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle ?? null,
          targetHandle: e.targetHandle ?? null,
        })) as CanvasFlowEdge[];

        const vp = getViewport();

        if (activeWorkflowId) {
          const res = await fetch(`/api/canvas/workflows/${activeWorkflowId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: workflowName.trim() || '无标题创作画布',
              nodes: cleanNodes,
              edges: cleanEdges,
              viewport: vp,
            }),
          });
          if (!res.ok) {
            if (!silent) {
              const d = await res.json();
              toast.error(d.error || '保存画布失败');
            }
            setSaveState('dirty');
            return;
          }
          const data = await res.json();
          setWorkflows((prev) =>
            prev.map((w) => (w.id === data.workflow.id ? data.workflow : w))
          );
          setSaveState('saved');
          if (!silent) toast.success('画布已保存');
        } else {
          const res = await fetch('/api/canvas/workflows', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspace_id: activeWorkspaceId,
              name: workflowName.trim() || '无标题创作画布',
              nodes: cleanNodes,
              edges: cleanEdges,
              viewport: vp,
            }),
          });
          if (!res.ok) {
            if (!silent) {
              const d = await res.json();
              toast.error(d.error || '保存画布失败');
            }
            setSaveState('dirty');
            return;
          }
          const data = await res.json();
          setWorkflows((prev) => [data.workflow, ...prev]);
          setActiveWorkflowId(data.workflow.id);
          setSaveState('saved');
          if (!silent) toast.success('已创建并保存画布');
        }
      } finally {
        setSaving(false);
      }
    },
    [activeWorkspaceId, activeWorkflowId, workflowName, getViewport]
  );

  // Debounced Auto-Save
  useEffect(() => {
    if (!hydratedRef.current || !activeWorkflowId || saveState !== 'dirty') return;
    const timer = setTimeout(() => {
      handleSaveWorkflow(true);
    }, 2000);
    return () => clearTimeout(timer);
  }, [saveState, activeWorkflowId, nodes, edges, workflowName, handleSaveWorkflow]);

  const handleSelectWorkflow = (wfId: string) => {
    const found = workflows.find((w) => w.id === wfId);
    if (!found) return;
    applyWorkflowToCanvas(found);
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !newWfName.trim()) return;
    const res = await fetch('/api/canvas/workflows', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: activeWorkspaceId,
        name: newWfName.trim(),
        description: '自由创作无限画布',
        nodes: [],
        edges: [],
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setWorkflows((prev) => [data.workflow, ...prev]);
      applyWorkflowToCanvas(data.workflow);
      setNewWfName('');
      setNewWfOpen(false);
      toast.success('已新建空白创作画布');
    }
  };

  const handleClearCanvas = useCallback(() => {
    if (nodesRef.current.length === 0) return;
    pushHistory();
    setNodes([]);
    setEdges([]);
    setSelectedNodeId(null);
    setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 180 });
    setZoomPercent(100);
    toast.success('已清空画布（可按 Ctrl+Z 撤销）');
  }, [pushHistory, setNodes, setEdges, setViewport]);

  const handleDeleteCurrentWorkflow = async () => {
    if (!activeWorkflowId) return;
    const res = await fetch(`/api/canvas/workflows/${activeWorkflowId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const rest = workflows.filter((w) => w.id !== activeWorkflowId);
      setWorkflows(rest);
      if (rest.length > 0) {
        applyWorkflowToCanvas(rest[0]);
      } else {
        setActiveWorkflowId('');
        setWorkflowName('无标题创作画布');
        setNodes([]);
        setEdges([]);
        setSelectedNodeId(null);
      }
      toast.success('已删除当前画布');
    }
  };

  const applyTemplate = (templateId: string) => {
    const tpl = CANVAS_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    pushHistory();
    const built = tpl.build(products[0]?.id || '');
    setNodes(built.nodes as WorkflowNode[]);
    setEdges(built.edges as Edge[]);
    setWorkflowName(tpl.name);
    setSelectedNodeId(built.nodes[0]?.id || null);
    setTemplateOpen(false);
    toast.success(`已加载模板「${tpl.name}」`);
    setTimeout(() => fitView({ padding: 0.22, duration: 200 }), 80);
  };

  const handleExportJson = () => {
    const payload = {
      version: '3.1',
      name: workflowName,
      exportedAt: new Date().toISOString(),
      viewport: getViewport(),
      nodes: nodesRef.current.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data,
      })),
      edges: edgesRef.current.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workflowName.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'canvas'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已导出画布 JSON');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        toast.error('JSON 格式无效：缺少 nodes 或 edges 字段');
        return;
      }
      pushHistory();
      setNodes(parsed.nodes as WorkflowNode[]);
      setEdges(parsed.edges as Edge[]);
      if (parsed.name) setWorkflowName(String(parsed.name));
      setSaveState('dirty');
      toast.success(`已导入 ${parsed.nodes.length} 个节点`);
      setTimeout(() => fitView({ padding: 0.22 }), 80);
    } catch {
      toast.error('导入失败，请检查 JSON 文件格式');
    } finally {
      e.target.value = '';
    }
  };

  const handleAutoLayout = useCallback(() => {
    const currentNodes = nodesRef.current;
    const currentEdges = edgesRef.current;
    if (currentNodes.length === 0) return;

    pushHistory();
    const idSet = new Set(currentNodes.map((n) => n.id));
    const sorted = topoSortSubset(idSet, currentEdges);
    const levelMap = new Map<string, number>();

    for (const id of sorted) {
      const incoming = currentEdges.filter(
        (e) => e.target === id && idSet.has(e.source)
      );
      if (incoming.length === 0) {
        levelMap.set(id, 0);
      } else {
        const maxParent = Math.max(
          ...incoming.map((e) => levelMap.get(e.source) ?? 0)
        );
        levelMap.set(id, maxParent + 1);
      }
    }

    const columns = new Map<number, string[]>();
    for (const id of sorted) {
      const lvl = levelMap.get(id) ?? 0;
      const arr = columns.get(lvl) || [];
      arr.push(id);
      columns.set(lvl, arr);
    }

    const posMap = new Map<string, { x: number; y: number }>();
    columns.forEach((ids, colIdx) => {
      ids.forEach((id, rowIdx) => {
        posMap.set(id, {
          x: 80 + colIdx * 450,
          y: 120 + rowIdx * 320,
        });
      });
    });

    setNodes((nds) =>
      nds.map((n) => ({
        ...n,
        position: posMap.get(n.id) || n.position,
      }))
    );
    toast.success('已自动对齐排版');
    setTimeout(() => fitView({ padding: 0.22, duration: 200 }), 80);
  }, [setNodes, fitView, pushHistory]);

  const updateNodeData = useCallback(
    (
      nodeId: string,
      patch: Partial<CanvasNodeData>,
      markDownstreamStale = false
    ) => {
      const downstream = markDownstreamStale
        ? new Set(getDownstreamIds(nodeId, edgesRef.current))
        : new Set<string>();

      setNodes((nds) =>
        nds.map((node) => {
          if (node.id === nodeId) {
            return { ...node, data: { ...node.data, ...patch } };
          }
          if (downstream.has(node.id) && node.data.status === 'done') {
            return { ...node, data: { ...node.data, status: 'stale' } };
          }
          return node;
        })
      );
      if (hydratedRef.current) {
        setSaveState('dirty');
      }
    },
    [setNodes]
  );

  const deleteNode = useCallback(
    (nodeId: string) => {
      pushHistory();
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) =>
        eds.filter((e) => e.source !== nodeId && e.target !== nodeId)
      );
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
    },
    [setNodes, setEdges, pushHistory, selectedNodeId]
  );

  const duplicateNode = useCallback(
    (nodeId: string) => {
      const target = nodesRef.current.find((n) => n.id === nodeId);
      if (!target) return;
      pushHistory();
      const newId = `node-${target.type || 'custom'}-${Date.now().toString(36)}`;
      const cloned: WorkflowNode = {
        ...target,
        id: newId,
        selected: true,
        position: {
          x: target.position.x + 64,
          y: target.position.y + 64,
        },
        data: {
          ...structuredClone(target.data),
          label: `${target.data.label} 副本`,
        },
      };
      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        cloned,
      ]);
      setSelectedNodeId(newId);
      toast.success('已复制节点');
    },
    [setNodes, pushHistory]
  );

  const fanOutStoryboardShots = useCallback(
    (sbNodeId: string) => {
      const sbNode = nodesRef.current.find((n) => n.id === sbNodeId);
      const shots = sbNode?.data.shots || [];
      if (!sbNode || shots.length === 0) {
        toast.info('请先运行分镜节点拆解出镜头后再展开');
        return;
      }

      pushHistory();
      const imgBinding = getDefaultConfigBinding('imageGen');
      const ratio = sbNode.data.aspectRatio || '16:9';
      const newNodes: WorkflowNode[] = [];
      const newEdges: Edge[] = [];

      shots.forEach((shot, idx) => {
        const nid = `node-imageGen-${Date.now().toString(36)}-${idx}`;
        const offsetY = (idx - (shots.length - 1) / 2) * 300;
        newNodes.push({
          id: nid,
          type: 'imageGen',
          selected: idx === 0,
          position: {
            x: sbNode.position.x + 460,
            y: sbNode.position.y + offsetY,
          },
          data: buildDefaultNodeData('imageGen', `镜头 ${shot.shot_number} 画面`, {
            ...imgBinding,
            aspectRatio: ratio,
            promptOverride: `${shot.prompt_en} (${shot.visual_zh})`,
            negativePrompt: shot.negative_prompt,
          }),
        });
        newEdges.push({
          id: `e-${sbNodeId}-${nid}`,
          source: sbNodeId,
          target: nid,
          sourceHandle: 'right',
          targetHandle: 'left',
        });
      });

      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        ...newNodes,
      ]);
      setEdges((eds) => [...eds, ...newEdges]);
      setSelectedNodeId(newNodes[0]?.id || null);
      toast.success(`已将 ${shots.length} 个分镜展开为独立图片节点`);
      setTimeout(() => fitView({ padding: 0.22, duration: 220 }), 80);
    },
    [pushHistory, getDefaultConfigBinding, setNodes, setEdges, fitView]
  );

  const openQuickAddFromNode = useCallback(
    (nodeId: string) => {
      const node = nodesRef.current.find((n) => n.id === nodeId);
      if (!node) return;
      const targetFlowPos = {
        x: node.position.x + 450,
        y: node.position.y,
      };
      const screenPt = flowToScreenPosition(targetFlowPos);
      const rect = canvasContainerRef.current?.getBoundingClientRect();
      const relX = rect ? screenPt.x - rect.left : 420;
      const relY = rect ? screenPt.y - rect.top : 180;

      setNodeCtxMenu((prev) => ({ ...prev, open: false }));
      setQuickAdd({
        open: true,
        screenX: relX,
        screenY: relY,
        flowPosition: targetFlowPos,
        connectFromNodeId: node.id,
        connectFromKind: (node.type || 'llmFission') as CanvasNodeKind,
        connectFromLabel: node.data.label,
      });
    },
    [flowToScreenPosition]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveWorkflow(false);
        return;
      }

      if (isEditingText) return;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'c' && selectedNodeId) {
        const found = nodesRef.current.find((n) => n.id === selectedNodeId);
        if (found) {
          clipboardRef.current = structuredClone(found);
          toast.info(`已复制「${found.data.label}」`);
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'v' && clipboardRef.current) {
        e.preventDefault();
        const src = clipboardRef.current;
        pushHistory();
        const newId = `node-${src.type || 'custom'}-${Date.now().toString(36)}`;
        const pasted: WorkflowNode = {
          ...structuredClone(src),
          id: newId,
          selected: true,
          position: { x: src.position.x + 64, y: src.position.y + 64 },
          data: {
            ...structuredClone(src.data),
            label: `${src.data.label} 副本`,
          },
        };
        clipboardRef.current = pasted;
        setNodes((nds) => [
          ...nds.map((n) => ({ ...n, selected: false })),
          pasted,
        ]);
        setSelectedNodeId(newId);
        toast.success('已粘贴节点');
        return;
      }

      if (e.key === '0' && !mod) {
        e.preventDefault();
        fitView({ padding: 0.22, duration: 200 });
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        const rect = canvasContainerRef.current?.getBoundingClientRect();
        const centerX = rect ? rect.width / 2 - 160 : 300;
        const centerY = rect ? rect.height / 2 - 150 : 200;
        const flowPos = screenToFlowPosition({
          x: (rect?.left || 0) + (rect?.width || 800) / 2,
          y: (rect?.top || 0) + (rect?.height || 600) / 2,
        });
        setNodeCtxMenu((prev) => ({ ...prev, open: false }));
        setQuickAdd({
          open: true,
          screenX: Math.max(24, centerX),
          screenY: Math.max(80, centerY),
          flowPosition: flowPos,
          connectFromNodeId: null,
          connectFromKind: null,
          connectFromLabel: null,
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleSaveWorkflow,
    handleUndo,
    handleRedo,
    selectedNodeId,
    pushHistory,
    setNodes,
    fitView,
    screenToFlowPosition,
  ]);

  // Collect ALL upstream references cleanly without overwriting
  const collectUpstreamContext = useCallback(
    (targetId: string) => {
      const currentNodes = nodesRef.current;
      const currentEdges = edgesRef.current;

      const visited = new Set<string>();
      const queue: string[] = [];
      for (const e of currentEdges) {
        if (e.target === targetId && !visited.has(e.source)) {
          visited.add(e.source);
          queue.push(e.source);
        }
      }
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const e of currentEdges) {
          if (e.target === curr && !visited.has(e.source)) {
            visited.add(e.source);
            queue.push(e.source);
          }
        }
      }

      const sortedIds = topoSortSubset(visited, currentEdges);
      const ancestors = sortedIds
        .map((id) => currentNodes.find((n) => n.id === id))
        .filter((n): n is WorkflowNode => Boolean(n));

      const directSourceIds = new Set(
        currentEdges.filter((e) => e.target === targetId).map((e) => e.source)
      );

      let product: Product | null = null;
      const noteTexts: string[] = [];
      const customHooks: string[] = [];
      const assetTexts: string[] = [];
      const llmOutputs: string[] = [];
      const mediaContextNotes: string[] = [];
      let activeShot: StoryboardPromptCard | null = null;

      const referenceImages: CanvasReferenceItem[] = [];
      const allUpstreamRefs: CanvasReferenceItem[] = [];
      const seenUrls = new Set<string>();

      const addMediaRef = (item: CanvasReferenceItem) => {
        if (item.url && !seenUrls.has(item.url)) {
          seenUrls.add(item.url);
          referenceImages.push(item);
        }
        if (directSourceIds.has(item.sourceNodeId || '') || item.url) {
          if (!allUpstreamRefs.some((r) => r.id === item.id)) {
            allUpstreamRefs.push(item);
          }
        }
      };

      for (const anc of ancestors) {
        const isDirect = directSourceIds.has(anc.id);
        if (anc.type === 'textNote') {
          if (anc.data.noteText?.trim()) {
            noteTexts.push(anc.data.noteText.trim());
          }
          if (isDirect) {
            allUpstreamRefs.push({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '文本卡片',
              url: '',
              kind: 'text',
            });
          }
        } else if (anc.type === 'productInput') {
          if (anc.data.productId) {
            product = products.find((p) => p.id === anc.data.productId) || product;
          }
          if (anc.data.customHookNote) {
            customHooks.push(anc.data.customHookNote);
          }
          if (product?.reference_images?.[0]) {
            addMediaRef({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || product.name,
              url: product.reference_images[0],
              kind: 'image',
            });
          }
        } else if (anc.type === 'assetInput') {
          const found = assets.find((a) => a.id === anc.data.assetId);
          const text = anc.data.assetContent || found?.content || '';
          const fileUrl = anc.data.assetFileUrl || found?.file_url || '';
          if (text) assetTexts.push(text);
          if (fileUrl) {
            addMediaRef({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.assetTitle || anc.data.label || '素材',
              url: fileUrl,
              kind: anc.data.assetType === 'video' ? 'video' : 'image',
            });
          } else if (isDirect) {
            allUpstreamRefs.push({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '文本素材',
              url: '',
              kind: 'text',
            });
          }
        } else if (anc.type === 'llmFission') {
          if (anc.data.outputText) {
            llmOutputs.push(anc.data.outputText);
          }
          if (isDirect) {
            allUpstreamRefs.push({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '剧本节点',
              url: '',
              kind: 'text',
            });
          }
        } else if (anc.type === 'storyboard') {
          const shots = anc.data.shots || [];
          const idx = anc.data.selectedShotIndex ?? 0;
          if (shots[idx]) {
            activeShot = shots[idx];
          }
          if (isDirect) {
            allUpstreamRefs.push({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '分镜节点',
              url: '',
              kind: 'text',
            });
          }
        } else if (anc.type === 'imageGen') {
          const chosen =
            anc.data.resultUrls?.[anc.data.selectedResultIndex ?? 0] ||
            anc.data.resultUrl ||
            '';
          if (chosen) {
            addMediaRef({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '图片节点',
              url: chosen,
              kind: 'image',
            });
          } else if (isDirect) {
            allUpstreamRefs.push({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '图片节点',
              url: '',
              kind: 'image',
            });
          }
          if (anc.data.promptOverride) {
            mediaContextNotes.push(`上游「${anc.data.label}」画面：${anc.data.promptOverride}`);
          }
        } else if (anc.type === 'videoGen') {
          if (anc.data.resultUrl) {
            addMediaRef({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '视频节点',
              url: anc.data.resultUrl,
              kind: 'video',
            });
          } else if (isDirect) {
            allUpstreamRefs.push({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '视频节点',
              url: '',
              kind: 'video',
            });
          }
          if (anc.data.promptOverride) {
            mediaContextNotes.push(`上游「${anc.data.label}」视频：${anc.data.promptOverride}`);
          }
        } else if (anc.type === 'resultDisplay') {
          if (anc.data.resultUrl) {
            addMediaRef({
              id: `ref-${anc.id}`,
              sourceNodeId: anc.id,
              label: anc.data.label || '成果节点',
              url: anc.data.resultUrl,
              kind: /\.(mp4|webm|mov)(\?|$)/i.test(anc.data.resultUrl)
                ? 'video'
                : 'image',
            });
          }
          if (anc.data.outputText) {
            llmOutputs.push(anc.data.outputText);
          }
        }
      }

      const latestResultUrl = referenceImages[referenceImages.length - 1]?.url || '';
      const latestOutputText =
        (activeShot ? `${activeShot.visual_zh}\n${activeShot.prompt_en}` : '') ||
        llmOutputs[llmOutputs.length - 1] ||
        noteTexts[noteTexts.length - 1] ||
        assetTexts[assetTexts.length - 1] ||
        '';

      return {
        product,
        noteTexts,
        customHooks,
        assetTexts,
        llmOutputs,
        mediaContextNotes,
        activeShot,
        referenceImages,
        allUpstreamRefs,
        referenceImageUrl: referenceImages[0]?.url || '',
        endFrameImageUrl: referenceImages[1]?.url || '',
        latestResultUrl,
        latestOutputText,
      };
    },
    [products, assets]
  );

  const setIncomingEdgesAnimated = useCallback(
    (nodeId: string, animated: boolean) => {
      setEdges((eds) =>
        eds.map((e) =>
          e.target === nodeId
            ? {
                ...e,
                animated,
                style: animated
                  ? { strokeWidth: 2.5, stroke: '#38bdf8' }
                  : { strokeWidth: 2.2, stroke: '#71717a' },
              }
            : e
        )
      );
    },
    [setEdges]
  );

  const executeSingleNode = useCallback(
    async (nodeId: string): Promise<void> => {
      if (!activeWorkspaceId) return;
      const node = nodesRef.current.find((n) => n.id === nodeId);
      if (!node) return;

      if (SOURCE_ONLY_KINDS.has(node.type || '')) {
        updateNodeData(nodeId, { status: 'done', errorMessage: undefined });
        return;
      }

      const upstream = collectUpstreamContext(nodeId);
      setIncomingEdgesAnimated(nodeId, true);
      updateNodeData(nodeId, {
        status: 'running',
        errorMessage: undefined,
        progress: 15,
      });

      try {
        if (node.type === 'resultDisplay') {
          updateNodeData(nodeId, {
            resultUrl: upstream.latestResultUrl || node.data.resultUrl || '',
            outputText: upstream.latestOutputText || node.data.outputText || '',
            status: 'done',
            lastRunSnapshot: {
              executedAt: new Date().toISOString(),
            },
          });
          return;
        }

        if (node.type === 'llmFission') {
          const modeLabelMap: Record<string, string> = {
            original_script:
              '原创短剧/漫剧分场剧本（含角色性格、场景光影氛围、冲突动作与精炼台词，节奏紧凑可直接用于分镜拆解）',
            hooks: '前 3 秒黄金痛点钩子（输出 5 条不同情绪切入句式）',
            short_video: '短视频带货口播稿（150-220字，含黄金开头+卖点+转化）',
            seeding_post: '小红书高互动种草图文（含3个爆款标题+正文+标签）',
            live_script: '直播间高转化逼单话术（痛点+核心卖点+限时机制）',
            custom: '自定义创意内容创作',
          };
          const modeKey = node.data.fissionMode || 'original_script';
          const scene = modeKey === 'live_script' ? 'live_script' : 'copywriting';

          const contextParts = [
            upstream.noteTexts.length
              ? `上游文本/灵感输入：\n${upstream.noteTexts.join('\n\n')}`
              : '',
            upstream.customHooks.length
              ? `上游产品补充亮点/机制：\n${upstream.customHooks.join('\n')}`
              : '',
            upstream.assetTexts.length
              ? `上游参考素材文案：\n${upstream.assetTexts.join('\n\n')}`
              : '',
            upstream.llmOutputs.length
              ? `上游节点输出参考：\n${upstream.llmOutputs.join('\n\n')}`
              : '',
            upstream.mediaContextNotes.length
              ? `上游视觉节点参考：\n${upstream.mediaContextNotes.join('\n')}`
              : '',
            upstream.referenceImages.length
              ? `上游已关联 ${upstream.referenceImages.length} 个视觉素材：${upstream.referenceImages
                  .map((r, i) => `图${i + 1}(${r.label})`)
                  .join('、')}`
              : '',
          ].filter(Boolean);

          const validTextCfg =
            (node.data.configId &&
              activeTextConfigs.find((c) => c.id === node.data.configId)) ||
            activeTextConfigs.find((c) => c.is_default) ||
            activeTextConfigs[0];
          const modelName = validTextCfg
            ? node.data.configId
              ? node.data.model || validTextCfg.models[0]
              : validTextCfg.models[0]
            : undefined;

          const effectiveProductId = node.data.productId || upstream.product?.id;

          const res = await streamAiChat({
            workspaceId: activeWorkspaceId,
            configId: validTextCfg?.id,
            model: modelName,
            productId: effectiveProductId,
            scene,
            systemPrompt:
              '你是无限画布中的资深影视编剧与视觉创意总监。请直接输出高质量、画面感极强的中文剧本或文案正文，无需寒暄。',
            messages: [
              {
                role: 'user',
                content: [
                  `创作任务：${modeLabelMap[modeKey] || modeKey}`,
                  node.data.instruction
                    ? `创作主题与具体要求：${node.data.instruction}`
                    : '请创作一段极具视觉张力与反转魅力的短剧开场脚本',
                  ...contextParts,
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              },
            ],
            onDelta: (_chunk, full) => {
              updateNodeData(nodeId, { outputText: full });
            },
          });

          updateNodeData(nodeId, {
            outputText: res.content,
            status: 'done',
            lastRunSnapshot: {
              model: modelName || 'demo',
              executedAt: new Date().toISOString(),
            },
          });
        } else if (node.type === 'storyboard') {
          const shotCount = node.data.shotCount || 3;
          const aspectRatio = node.data.aspectRatio || '16:9';
          const cfg =
            (node.data.configId &&
              activeTextConfigs.find((c) => c.id === node.data.configId)) ||
            activeTextConfigs.find((c) => c.is_default) ||
            activeTextConfigs[0];

          const contextText = [
            node.data.instruction || '',
            upstream.noteTexts.join('\n\n'),
            upstream.customHooks.join('\n'),
            upstream.llmOutputs.join('\n\n'),
            upstream.assetTexts.join('\n\n'),
            upstream.mediaContextNotes.join('\n'),
          ]
            .filter(Boolean)
            .join('\n\n');

          const res = await streamAiChat({
            workspaceId: activeWorkspaceId,
            configId: cfg?.id,
            model: cfg?.models[0],
            productId: upstream.product?.id,
            scene: 'storyboard',
            systemPrompt: [
              '你是资深影视漫剧分镜导演与 AI 绘画提示词专家。',
              `请输出严格合法的 JSON 数组（包含 ${shotCount} 个分镜对象），不要输出 JSON 以外的说明文字。`,
              '字段要求：shot_number, shot_type, duration, visual_zh, prompt_en, negative_prompt, camera_movement, lighting_style, aspect_ratio, suggested_tool。',
            ].join('\n'),
            messages: [
              {
                role: 'user',
                content: `请基于以下剧本/创意拆解 ${shotCount} 个连续视觉分镜（画面比例 ${aspectRatio}）：\n\n${
                  contextText || upstream.product?.name || '电影感高张力都市奇幻漫剧开场'
                }`,
              },
            ],
            onDelta: () => {},
          });

          const parsed = parseStoryboardJson(res.content);
          if (parsed.length === 0) {
            throw new Error('分镜 JSON 解析失败，请重试');
          }
          updateNodeData(nodeId, {
            shots: parsed,
            selectedShotIndex: 0,
            status: 'done',
            lastRunSnapshot: {
              model: cfg?.models[0] || 'demo',
              executedAt: new Date().toISOString(),
            },
          });
        } else if (node.type === 'imageGen' || node.type === 'videoGen') {
          const isVideo = node.type === 'videoGen';

          // Merge upstream connected media refs + local uploaded refs without losing any!
          const mergedRefs: CanvasReferenceItem[] = [...upstream.referenceImages];
          const seen = new Set(mergedRefs.map((r) => r.url));
          const localUrls = Array.from(
            new Set(
              [
                ...(node.data.referenceImageUrls || []),
                ...(node.data.referenceImageUrl ? [node.data.referenceImageUrl] : []),
              ].filter(Boolean)
            )
          );
          localUrls.forEach((url, idx) => {
            if (!seen.has(url)) {
              seen.add(url);
              mergedRefs.push({
                id: `local-${idx}`,
                label: `本地图${idx + 1}`,
                url,
                kind: 'image',
              });
            }
          });

          const refSummary = mergedRefs
            .map((r, i) => `图${i + 1}(${r.label})`)
            .join('、');

          const basePrompt =
            node.data.promptOverride?.trim() ||
            upstream.activeShot?.prompt_en ||
            upstream.noteTexts[upstream.noteTexts.length - 1] ||
            upstream.llmOutputs[0]?.slice(0, 280) ||
            (upstream.product
              ? `Cinematic commercial visual of ${upstream.product.name}, ${upstream.product.selling_points.slice(0, 120)}`
              : '');

          const autoPrompt =
            mergedRefs.length >= 2
              ? basePrompt
                ? basePrompt.replace(
                    /@图(\d+)/g,
                    (_m, n: string) => `第${n}张输入参考图(Image ${n})`
                  )
                : isVideo
                  ? `以 ${refSummary} 作为首尾帧流畅运镜过渡生成视频大片`
                  : `Combine and seamlessly blend Image 1 and Image 2 into a cohesive high-quality visual composition`
              : basePrompt
                ? basePrompt.replace(
                    /@图(\d+)/g,
                    (_m, n: string) => `第${n}张输入参考图(Image ${n})`
                  )
                : 'Cinematic masterpiece, dramatic lighting, ultra detailed, 8k';

          const aspectRatio =
            node.data.aspectRatio ||
            upstream.activeShot?.aspect_ratio ||
            '16:9';

          const mediaMode = isVideo
            ? mergedRefs.length >= 2
              ? 'first_last_frame'
              : mergedRefs.length === 1
                ? 'i2v'
                : node.data.mediaMode || 't2v'
            : mergedRefs.length >= 1
              ? 'i2i'
              : node.data.mediaMode || 't2i';

          const batchCount = isVideo
            ? 1
            : Math.min(4, Math.max(1, node.data.batchCount || 1));

          const submitRes = await fetch('/api/ai/media', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspace_id: activeWorkspaceId,
              product_id: upstream.product?.id || null,
              api_config_id: node.data.configId || null,
              node_id: nodeId,
              task_type: isVideo ? 'video' : 'image',
              mode: mediaMode,
              prompt: autoPrompt,
              negative_prompt:
                node.data.negativePrompt ||
                upstream.activeShot?.negative_prompt ||
                'blurry, watermark, low quality, deformed',
              aspect_ratio: aspectRatio,
              resolution:
                node.data.resolution || (isVideo ? '720p' : '1920x1080'),
              duration_sec: isVideo ? node.data.durationSec || 5 : null,
              fps: isVideo ? node.data.fps || 24 : null,
              camera_movement: isVideo
                ? node.data.cameraMovement || 'push_in'
                : null,
              model_name:
                node.data.model ||
                (isVideo ? 'Wan2.1-I2V-Demo' : 'Seedream-3.0-Demo'),
              batch_count: batchCount,
              reference_image_url: mergedRefs[0]?.url || null,
              end_frame_image_url:
                isVideo && mergedRefs.length >= 2 ? mergedRefs[1]?.url : null,
              reference_image_urls: mergedRefs.map((r) => r.url),
            }),
          });

          const submitData = await submitRes.json();
          if (!submitRes.ok || !submitData.task?.id) {
            throw new Error(submitData.error || '提交异步生成任务失败');
          }

          let currentTask = submitData.task;
          updateNodeData(nodeId, {
            taskId: currentTask.id,
            progress: currentTask.progress || 20,
          });

          for (let attempt = 0; attempt < 40; attempt++) {
            if (
              currentTask.status === 'succeeded' ||
              currentTask.status === 'failed'
            ) {
              break;
            }
            await new Promise((r) => setTimeout(r, 1500));
            const pollRes = await fetch(`/api/ai/task/${currentTask.id}`);
            if (pollRes.ok) {
              const pollData = await pollRes.json();
              if (pollData.task) {
                currentTask = pollData.task;
                updateNodeData(nodeId, {
                  progress: currentTask.progress || 50,
                });
              }
            }
          }

          if (currentTask.status === 'failed') {
            throw new Error(currentTask.error_message || '多模态生成失败');
          }

          const urls: string[] = Array.isArray(currentTask.result_urls)
            ? currentTask.result_urls
            : [];
          updateNodeData(nodeId, {
            status: 'done',
            progress: 100,
            resultUrls: urls,
            selectedResultIndex: 0,
            resultUrl: urls[0] || '',
            lastRunSnapshot: {
              prompt: autoPrompt,
              model: currentTask.model_name,
              providerName: currentTask.provider_name || '内置引擎',
              executedAt: new Date().toISOString(),
            },
          });
        }
      } catch (err) {
        updateNodeData(nodeId, {
          status: 'error',
          errorMessage: err instanceof Error ? err.message : '节点运行失败',
        });
        const downstreamIds = getDownstreamIds(nodeId, edgesRef.current);
        for (const did of downstreamIds) {
          updateNodeData(did, { status: 'paused' });
        }
        throw err;
      } finally {
        setIncomingEdgesAnimated(nodeId, false);
      }
    },
    [
      activeWorkspaceId,
      activeTextConfigs,
      collectUpstreamContext,
      updateNodeData,
      setIncomingEdgesAnimated,
    ]
  );

  const runSequence = useCallback(
    async (targetIds: string[], smartReuse = false) => {
      if (targetIds.length === 0) return;
      setIsRunningAll(true);
      let skippedCount = 0;
      let ranCount = 0;
      try {
        for (const nid of targetIds) {
          const n = nodesRef.current.find((item) => item.id === nid);
          if (!n) continue;
          if (
            smartReuse &&
            !SOURCE_ONLY_KINDS.has(n.type || '') &&
            n.data.status === 'done'
          ) {
            skippedCount += 1;
            continue;
          }
          await executeSingleNode(nid);
          ranCount += 1;
        }
        if (skippedCount > 0 && ranCount === 0) {
          toast.info(`全部 ${skippedCount} 个节点均为最新结果（点击「重跑」可强制重新生成）`);
        } else if (skippedCount > 0) {
          toast.success(`执行完成：生成 ${ranCount} 个节点，复用 ${skippedCount} 个节点`);
        } else if (ranCount > 1) {
          toast.success('全链路节点已按顺序生成完成');
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? `节点执行中断：${err.message}`
            : '执行中断，下游已自动暂停'
        );
      } finally {
        setIsRunningAll(false);
      }
    },
    [executeSingleNode]
  );

  const runSingleNode = useCallback(
    async (nodeId: string) => {
      await runSequence([nodeId], false);
    },
    [runSequence]
  );

  const runDownstreamFrom = useCallback(
    async (startNodeId: string) => {
      const downIds = getDownstreamIds(startNodeId, edgesRef.current);
      if (downIds.length === 0) {
        toast.info('该节点右侧暂无下游节点');
        return;
      }
      const sorted = topoSortSubset(new Set(downIds), edgesRef.current);
      await runSequence(sorted, false);
    },
    [runSequence]
  );

  const handleRunAll = async (forceAll = false) => {
    const allIds = new Set(nodesRef.current.map((n) => n.id));
    if (allIds.size === 0) {
      toast.info('画布为空，请先创建节点');
      return;
    }
    const sorted = topoSortSubset(allIds, edgesRef.current);
    await runSequence(sorted, !forceAll);
  };

  const archiveSingleNode = useCallback(
    async (nodeId: string) => {
      if (!activeWorkspaceId) return;
      const node = nodesRef.current.find((n) => n.id === nodeId);
      if (!node) return;
      const upstream = collectUpstreamContext(nodeId);

      let assetType: 'copywriting' | 'script' | 'image' | 'video' = 'copywriting';
      let content: string | null = null;
      let fileUrl: string | null = null;

      if (node.type === 'llmFission') {
        if (!node.data.outputText?.trim()) {
          toast.info('该节点暂无可归档的文本');
          return;
        }
        assetType =
          node.data.fissionMode === 'live_script' ||
          node.data.fissionMode === 'original_script'
            ? 'script'
            : 'copywriting';
        content = node.data.outputText;
      } else if (node.type === 'storyboard') {
        if (!node.data.shots?.length) {
          toast.info('该分镜节点暂无分镜内容');
          return;
        }
        assetType = 'script';
        content = node.data.shots
          .map(
            (s) =>
              `镜#${s.shot_number} [${s.shot_type}] ${s.visual_zh}\nPrompt: ${s.prompt_en}`
          )
          .join('\n\n');
      } else if (
        node.type === 'imageGen' ||
        node.type === 'videoGen' ||
        node.type === 'resultDisplay'
      ) {
        const chosenUrl =
          node.data.resultUrls?.[node.data.selectedResultIndex ?? 0] ||
          node.data.resultUrl ||
          '';
        if (!chosenUrl && !node.data.outputText) {
          toast.info('该节点暂无可归档的成果');
          return;
        }
        if (chosenUrl) {
          const looksVideo =
            node.type === 'videoGen' || /\.(mp4|webm|mov)(\?|$)/i.test(chosenUrl);
          assetType = looksVideo ? 'video' : 'image';
          fileUrl = chosenUrl;
          content =
            node.data.promptOverride ||
            node.data.outputText ||
            upstream.activeShot?.prompt_en ||
            '画布创作成果';

          const trRes = await fetch('/api/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'transfer',
              workspaceId: activeWorkspaceId,
              sourceUrl: fileUrl,
              mediaType: assetType,
            }),
          });
          if (trRes.ok) {
            const trData = await trRes.json();
            if (trData.url) fileUrl = trData.url;
          }
        } else {
          assetType = 'copywriting';
          content = node.data.outputText || '';
        }
      }

      const res = await fetch('/api/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: activeWorkspaceId,
          product_id: node.data.productId || upstream.product?.id || null,
          asset_type: assetType,
          visibility: 'workspace',
          title: `${workflowName} · ${node.data.label}`,
          content,
          file_url: fileUrl,
          tags: ['无限画布', workflowName],
          generation_meta: {
            source_scene: 'canvas_v3',
            aspect_ratio: node.data.aspectRatio,
            prompt: content?.slice(0, 300),
          },
        }),
      });

      if (res.ok) {
        toast.success(`已存入云端素材库：${node.data.label}`);
        loadAssets();
      } else {
        toast.error('存入素材库失败');
      }
    },
    [activeWorkspaceId, collectUpstreamContext, workflowName, loadAssets]
  );

  const handleBatchArchiveAll = async () => {
    const candidates = nodesRef.current.filter((n) => {
      if (n.type === 'llmFission') return Boolean(n.data.outputText?.trim());
      if (n.type === 'storyboard') return Boolean(n.data.shots?.length);
      if (n.type === 'imageGen' || n.type === 'videoGen' || n.type === 'resultDisplay') {
        return Boolean(n.data.resultUrl || n.data.outputText);
      }
      return false;
    });

    if (candidates.length === 0) {
      toast.info('当前画布暂无已生成的成果可归档');
      return;
    }

    setArchivingAll(true);
    try {
      for (const n of candidates) {
        await archiveSingleNode(n.id);
      }
      toast.success(`已归档 ${candidates.length} 项成果至素材库`);
    } finally {
      setArchivingAll(false);
    }
  };

  // ============================================================================
  // Universal Node Connection + Multi-Asset Auto-Fusion
  // ============================================================================

  const isValidConnection = useCallback((connection: Connection | Edge) => {
    if (!connection.source || !connection.target) return false;
    if (connection.source === connection.target) return false;

    const alreadyExists = edgesRef.current.some(
      (e) => e.source === connection.source && e.target === connection.target
    );
    if (alreadyExists) return false;

    if (wouldCreateCycle(connection.source, connection.target, edgesRef.current)) {
      return false;
    }
    return true;
  }, []);

  const fuseNodeIdsInto = useCallback(
    (
      sourceIds: string[],
      targetKind: 'imageGen' | 'videoGen' | 'llmFission' = 'imageGen'
    ) => {
      const srcNodes = sourceIds
        .map((id) => nodesRef.current.find((n) => n.id === id))
        .filter((n): n is WorkflowNode => Boolean(n));
      if (srcNodes.length < 2) return;

      pushHistory();
      const maxX = Math.max(...srcNodes.map((n) => n.position.x));
      const avgY =
        srcNodes.reduce((sum, n) => sum + n.position.y, 0) / srcNodes.length;

      const imgCount = srcNodes.filter(
        (n) =>
          Boolean(n.data.assetFileUrl) ||
          Boolean(n.data.resultUrl) ||
          (n.data.resultUrls && n.data.resultUrls.length > 0) ||
          n.type === 'imageGen'
      ).length;

      const labelMap: Record<typeof targetKind, string> = {
        imageGen: `融合图片 ${nodesRef.current.filter((n) => n.type === 'imageGen').length + 1}`,
        videoGen: `${imgCount >= 2 ? '首尾帧视频' : '融合视频'} ${nodesRef.current.filter((n) => n.type === 'videoGen').length + 1}`,
        llmFission: `综合剧本 ${nodesRef.current.filter((n) => n.type === 'llmFission').length + 1}`,
      };

      const newId = `node-${targetKind}-${Date.now().toString(36)}`;
      const binding = getDefaultConfigBinding(targetKind);
      const refPrompt =
        targetKind === 'imageGen'
          ? `将 @图1 与 @图2 融合创作为一张全新高质量视觉作品`
          : targetKind === 'videoGen'
            ? imgCount >= 2
              ? `以 @图1 为首帧、@图2 为尾帧流畅运镜过渡`
              : `结合上游参考素材生成连贯动态视频`
            : `综合所引用的多个素材创作一段完整剧本`;

      const newNode: WorkflowNode = {
        id: newId,
        type: targetKind,
        selected: true,
        position: { x: maxX + 440, y: avgY },
        data: buildDefaultNodeData(targetKind, labelMap[targetKind], {
          ...binding,
          mediaMode:
            targetKind === 'videoGen'
              ? imgCount >= 2
                ? 'first_last_frame'
                : 'i2v'
              : targetKind === 'imageGen'
                ? 'i2i'
                : undefined,
          ...(targetKind === 'llmFission'
            ? { instruction: refPrompt }
            : { promptOverride: refPrompt }),
        }),
      };

      const newEdges: Edge[] = srcNodes.map((sn) => {
        const best = pickBestHandles(sn, newNode);
        return {
          id: `e-${sn.id}-${newId}`,
          source: sn.id,
          target: newId,
          sourceHandle: best.sourceHandle,
          targetHandle: best.targetHandle,
        };
      });

      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        newNode,
      ]);
      setEdges((eds) => [...eds, ...newEdges]);
      setSelectedNodeId(newId);

      const names = srcNodes.map((n) => `「${n.data.label}」`).join(' + ');
      toast.success(`已将 ${names} 引用合成新节点「${newNode.data.label}」`);
      setTimeout(() => fitView({ padding: 0.24, duration: 220 }), 80);
    },
    [pushHistory, getDefaultConfigBinding, setNodes, setEdges, fitView]
  );

  const connectNodes = useCallback(
    (
      rawSourceId: string,
      rawTargetId: string,
      rawSourceHandle?: string | null,
      rawTargetHandle?: string | null
    ) => {
      const rawSrc = nodesRef.current.find((n) => n.id === rawSourceId);
      const rawTgt = nodesRef.current.find((n) => n.id === rawTargetId);
      if (!rawSrc || !rawTgt || rawSrc.id === rawTgt.id) return;

      // Special Case: Connecting two pure source/asset nodes directly fuses both into a new Image Node!
      if (
        SOURCE_ONLY_KINDS.has(rawSrc.type || '') &&
        SOURCE_ONLY_KINDS.has(rawTgt.type || '')
      ) {
        fuseNodeIdsInto([rawSrc.id, rawTgt.id], 'imageGen');
        return;
      }

      // Normalize direction if user drags from a generative node back onto a pure input node
      const shouldSwap =
        !SOURCE_ONLY_KINDS.has(rawSrc.type || '') &&
        SOURCE_ONLY_KINDS.has(rawTgt.type || '');

      const srcNode = shouldSwap ? rawTgt : rawSrc;
      const tgtNode = shouldSwap ? rawSrc : rawTgt;

      const exists = edgesRef.current.some(
        (e) => e.source === srcNode.id && e.target === tgtNode.id
      );
      if (exists) {
        toast.info('这两个节点已经相连了');
        return;
      }

      if (wouldCreateCycle(srcNode.id, tgtNode.id, edgesRef.current)) {
        toast.error('不能形成首尾循环连线');
        return;
      }

      pushHistory();
      const best = pickBestHandles(srcNode, tgtNode);
      const sourceHandle = shouldSwap
        ? rawTargetHandle || best.sourceHandle
        : rawSourceHandle || best.sourceHandle;
      const targetHandle = shouldSwap
        ? rawSourceHandle || best.targetHandle
        : rawTargetHandle || best.targetHandle;

      setEdges((eds) =>
        addEdge(
          {
            id: `e-${srcNode.id}-${tgtNode.id}-${Date.now().toString(36)}`,
            source: srcNode.id,
            target: tgtNode.id,
            sourceHandle,
            targetHandle,
          },
          eds
        )
      );

      if (tgtNode.type === 'imageGen' || tgtNode.type === 'videoGen') {
        const currentInCount =
          edgesRef.current.filter((e) => e.target === tgtNode.id).length + 1;
        if (tgtNode.type === 'imageGen' && tgtNode.data.mediaMode === 't2i') {
          updateNodeData(tgtNode.id, { mediaMode: 'i2i' });
        } else if (tgtNode.type === 'videoGen' && currentInCount >= 2) {
          updateNodeData(tgtNode.id, { mediaMode: 'first_last_frame' });
        }
      }

      toast.success(`已连接「${srcNode.data.label}」→「${tgtNode.data.label}」`);
    },
    [fuseNodeIdsInto, pushHistory, setEdges, updateNodeData]
  );

  const disconnectNodes = useCallback(
    (sourceId: string, targetId: string) => {
      pushHistory();
      setEdges((eds) =>
        eds.filter((e) => !(e.source === sourceId && e.target === targetId))
      );
    },
    [pushHistory, setEdges]
  );

  const addNodeAtPosition = useCallback(
    (
      kind: CanvasNodeKind,
      position: { x: number; y: number },
      extra?: Partial<CanvasNodeData>,
      connectFromNodeId?: string | null
    ) => {
      pushHistory();
      const id = `node-${kind}-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 5)}`;

      const autoBinding = getDefaultConfigBinding(kind);
      const seqLabel = extra?.label || getNextSeqLabel(kind);

      const newNode: WorkflowNode = {
        id,
        type: kind,
        position,
        selected: true,
        data: buildDefaultNodeData(kind, seqLabel, {
          ...autoBinding,
          ...extra,
        }),
      };
      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        newNode,
      ]);
      setSelectedNodeId(id);

      if (connectFromNodeId) {
        const srcNode = nodesRef.current.find((n) => n.id === connectFromNodeId);
        const best = srcNode
          ? pickBestHandles(srcNode, newNode)
          : { sourceHandle: 'right', targetHandle: 'left' };
        setEdges((eds) =>
          addEdge(
            {
              id: `e-${connectFromNodeId}-${id}`,
              source: connectFromNodeId,
              target: id,
              sourceHandle: best.sourceHandle,
              targetHandle: best.targetHandle,
            },
            eds
          )
        );
      }
      return id;
    },
    [setNodes, setEdges, pushHistory, getDefaultConfigBinding, getNextSeqLabel]
  );

  const uploadImagesToCanvas = useCallback(
    async (files: File[], baseFlowPos?: { x: number; y: number }) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) {
        toast.info('请选择或拖入 PNG / JPG / WEBP 图片文件');
        return;
      }

      const rect = canvasContainerRef.current?.getBoundingClientRect();
      const startPos =
        baseFlowPos ||
        screenToFlowPosition({
          x: (rect?.left || 0) + (rect?.width || 1100) * 0.3,
          y: (rect?.top || 0) + (rect?.height || 720) * 0.28,
        });

      const createdIds: string[] = [];
      for (let i = 0; i < imageFiles.length; i++) {
        const file = imageFiles[i];
        const fd = new FormData();
        fd.append('file', file);
        fd.append('workspaceId', activeWorkspaceId);
        fd.append('folder', 'canvas-assets');
        try {
          const res = await fetch('/api/upload', { method: 'POST', body: fd });
          const d = await res.json();
          if (res.ok && d.url) {
            const title =
              file.name.replace(/\.[^.]+$/, '').slice(0, 14) || `图片素材 ${i + 1}`;
            const nid = addNodeAtPosition(
              'assetInput',
              { x: startPos.x + (i % 2) * 350, y: startPos.y + Math.floor(i / 2) * 260 },
              {
                label: title,
                assetTitle: title,
                assetType: 'image',
                assetFileUrl: d.url,
                status: 'done',
              }
            );
            createdIds.push(nid);
          }
        } catch {
          // continue uploading remaining files
        }
      }

      if (createdIds.length >= 2) {
        toast.success(
          `已导入 ${createdIds.length} 张素材！拖住蓝色圆点互相连线或框选即可一键融合`
        );
      } else if (createdIds.length === 1) {
        toast.success('已添加图片素材节点到画布');
      }
    },
    [activeWorkspaceId, screenToFlowPosition, addNodeAtPosition]
  );

  const handleLaunchpadAction = useCallback(
    (action: LaunchpadActionType) => {
      const rect = canvasContainerRef.current?.getBoundingClientRect();
      const centerPos = screenToFlowPosition({
        x: (rect?.left || 0) + (rect?.width || 1100) * 0.42,
        y: (rect?.top || 0) + (rect?.height || 720) * 0.24,
      });

      if (action === 'script') {
        addNodeAtPosition('llmFission', centerPos, {
          fissionMode: 'original_script',
        });
      } else if (action === 'image') {
        addNodeAtPosition('imageGen', centerPos, {
          aspectRatio: '16:9',
        });
      } else if (action === 'video') {
        addNodeAtPosition('videoGen', centerPos, {
          aspectRatio: '16:9',
          mediaMode: 't2v',
        });
      } else if (action === 'storyboard_flow') {
        const tpl = CANVAS_TEMPLATES[0].build(products[0]?.id || '');
        const txtBind = getDefaultConfigBinding('llmFission');
        const imgBind = getDefaultConfigBinding('imageGen');
        const vidBind = getDefaultConfigBinding('videoGen');

        const enrichedNodes = (tpl.nodes as WorkflowNode[]).map((n, idx) => ({
          ...n,
          selected: idx === 0,
          data: {
            ...n.data,
            ...(n.type === 'llmFission' || n.type === 'storyboard' ? txtBind : {}),
            ...(n.type === 'imageGen' ? imgBind : {}),
            ...(n.type === 'videoGen' ? vidBind : {}),
          },
        }));
        setNodes(enrichedNodes);
        setEdges(tpl.edges as Edge[]);
        setWorkflowName('漫剧分镜全流程');
        setSelectedNodeId(enrichedNodes[0]?.id || null);
        setSaveState('dirty');
        setTimeout(() => fitView({ padding: 0.24, duration: 220 }), 80);
      }
    },
    [
      screenToFlowPosition,
      addNodeAtPosition,
      products,
      getDefaultConfigBinding,
      setNodes,
      setEdges,
      fitView,
    ]
  );

  const handleDirectorSubmit = useCallback(
    async (brief: string) => {
      const txtBind = getDefaultConfigBinding('llmFission');
      const imgBind = getDefaultConfigBinding('imageGen');
      const vidBind = getDefaultConfigBinding('videoGen');

      const ts = Date.now().toString(36);
      const idScript = `node-llm-${ts}`;
      const idSb = `node-sb-${ts}`;
      const idImg = `node-img-${ts}`;
      const idVid = `node-vid-${ts}`;

      const isPortrait = /竖屏|9:16|抖音|口播|带货/.test(brief);
      const ratio = isPortrait ? '9:16' : '16:9';

      const builtNodes: WorkflowNode[] = [
        {
          id: idScript,
          type: 'llmFission',
          selected: true,
          position: { x: 60, y: 150 },
          data: buildDefaultNodeData('llmFission', '剧本节点 1', {
            ...txtBind,
            fissionMode: 'original_script',
            instruction: brief,
          }),
        },
        {
          id: idSb,
          type: 'storyboard',
          selected: false,
          position: { x: 490, y: 150 },
          data: buildDefaultNodeData('storyboard', '分镜节点 1', {
            ...txtBind,
            shotCount: 3,
            aspectRatio: ratio,
            instruction: brief,
          }),
        },
        {
          id: idImg,
          type: 'imageGen',
          selected: false,
          position: { x: 930, y: 140 },
          data: buildDefaultNodeData('imageGen', '图片节点 1', {
            ...imgBind,
            aspectRatio: ratio,
          }),
        },
        {
          id: idVid,
          type: 'videoGen',
          selected: false,
          position: { x: 1380, y: 140 },
          data: buildDefaultNodeData('videoGen', '视频节点 1', {
            ...vidBind,
            aspectRatio: ratio,
            mediaMode: 'i2v',
          }),
        },
      ];

      const builtEdges: Edge[] = [
        { id: `e-${idScript}-${idSb}`, source: idScript, target: idSb },
        { id: `e-${idSb}-${idImg}`, source: idSb, target: idImg },
        { id: `e-${idSb}-${idVid}`, source: idSb, target: idVid },
        { id: `e-${idImg}-${idVid}`, source: idImg, target: idVid },
      ];

      nodesRef.current = builtNodes;
      edgesRef.current = builtEdges;
      setNodes(builtNodes);
      setEdges(builtEdges);
      setWorkflowName(brief.slice(0, 16) || 'AI 导演创作流');
      setSelectedNodeId(idScript);
      setSaveState('dirty');

      toast.success('AI 导演已自动编排工作流，正在开始推演生成...');
      setTimeout(() => fitView({ padding: 0.24, duration: 240 }), 80);

      await runSequence([idScript, idSb, idImg, idVid], false);
    },
    [getDefaultConfigBinding, setNodes, setEdges, fitView, runSequence]
  );

  const openQuickAddAtPointer = useCallback(
    (
      clientX: number,
      clientY: number,
      connectInfo?: {
        nodeId: string;
        kind: CanvasNodeKind;
        label: string;
      } | null
    ) => {
      const rect = canvasContainerRef.current?.getBoundingClientRect();
      const relX = rect ? clientX - rect.left : clientX;
      const relY = rect ? clientY - rect.top : clientY;
      const flowPos = screenToFlowPosition({ x: clientX, y: clientY });

      setNodeCtxMenu((prev) => ({ ...prev, open: false }));
      setQuickAdd({
        open: true,
        screenX: relX,
        screenY: relY,
        flowPosition: flowPos,
        connectFromNodeId: connectInfo?.nodeId || null,
        connectFromKind: connectInfo?.kind || null,
        connectFromLabel: connectInfo?.label || null,
      });
    },
    [screenToFlowPosition]
  );

  const handlePaneClick = useCallback(
    (event: React.MouseEvent) => {
      setNodeCtxMenu((prev) => ({ ...prev, open: false }));
      const now = Date.now();
      const prev = lastPaneClickRef.current;
      const dist = Math.hypot(event.clientX - prev.x, event.clientY - prev.y);
      const isDoubleClick =
        event.detail >= 2 || (now - prev.time < 320 && dist < 24);

      if (isDoubleClick) {
        lastPaneClickRef.current = { time: 0, x: 0, y: 0 };
        openQuickAddAtPointer(event.clientX, event.clientY, null);
      } else {
        setSelectedNodeId(null);
        lastPaneClickRef.current = {
          time: now,
          x: event.clientX,
          y: event.clientY,
        };
      }
    },
    [openQuickAddAtPointer]
  );

  const handlePaneContextMenu = useCallback(
    (event: MouseEvent | React.MouseEvent) => {
      event.preventDefault();
      openQuickAddAtPointer(event.clientX, event.clientY, null);
    },
    [openQuickAddAtPointer]
  );

  const handleNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: WorkflowNode) => {
      event.preventDefault();
      setSelectedNodeId(node.id);
      const rect = canvasContainerRef.current?.getBoundingClientRect();
      const relX = rect ? event.clientX - rect.left : event.clientX;
      const relY = rect ? event.clientY - rect.top : event.clientY;
      setQuickAdd((prev) => ({ ...prev, open: false }));
      setNodeCtxMenu({
        open: true,
        nodeId: node.id,
        screenX: relX,
        screenY: relY,
      });
    },
    []
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      connectNodes(
        connection.source,
        connection.target,
        connection.sourceHandle,
        connection.targetHandle
      );
    },
    [connectNodes]
  );

  // Drop-on-Node Auto-Snap! Drag wire anywhere onto target card to snap & connect automatically.
  const onConnectEnd: OnConnectEnd = useCallback(
    (event, connectionState) => {
      if (!connectionState.isValid && connectionState.fromNode) {
        const touch =
          'changedTouches' in event ? event.changedTouches[0] : null;
        const clientX = touch ? touch.clientX : (event as MouseEvent).clientX;
        const clientY = touch ? touch.clientY : (event as MouseEvent).clientY;
        const flowPt = screenToFlowPosition({ x: clientX, y: clientY });

        const hitTarget = nodesRef.current.find((n) => {
          if (n.id === connectionState.fromNode?.id) return false;
          const w = n.measured?.width || 350;
          const h = n.measured?.height || 240;
          return (
            flowPt.x >= n.position.x - 36 &&
            flowPt.x <= n.position.x + w + 36 &&
            flowPt.y >= n.position.y - 36 &&
            flowPt.y <= n.position.y + h + 36
          );
        });

        if (hitTarget) {
          connectNodes(connectionState.fromNode.id, hitTarget.id);
          return;
        }

        const fromNode = nodesRef.current.find(
          (n) => n.id === connectionState.fromNode?.id
        );
        openQuickAddAtPointer(clientX, clientY, {
          nodeId: connectionState.fromNode.id,
          kind: (fromNode?.type || 'llmFission') as CanvasNodeKind,
          label: fromNode?.data.label || '上游节点',
        });
      }
    },
    [screenToFlowPosition, connectNodes, openQuickAddAtPointer]
  );

  const handleQuickAddSelect = useCallback(
    (selection: QuickAddSelection) => {
      addNodeAtPosition(
        selection.kind,
        quickAdd.flowPosition,
        selection.extra,
        quickAdd.connectFromNodeId
      );
      setQuickAdd((prev) => ({ ...prev, open: false }));
    },
    [addNodeAtPosition, quickAdd.flowPosition, quickAdd.connectFromNodeId]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = event.dataTransfer.files?.length ? 'copy' : 'move';
  }, []);

  const onDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
        await uploadImagesToCanvas(Array.from(event.dataTransfer.files), position);
        return;
      }

      const rawPayload = event.dataTransfer.getData('application/reactflow-node');
      if (!rawPayload) return;
      try {
        const parsed = JSON.parse(rawPayload) as {
          kind: CanvasNodeKind;
          extra?: Partial<CanvasNodeData>;
        };
        addNodeAtPosition(parsed.kind, position, parsed.extra);
      } catch {
        // Ignore invalid drop payload
      }
    },
    [screenToFlowPosition, uploadImagesToCanvas, addNodeAtPosition]
  );

  const handleMoveEnd = useCallback((_evt: unknown, vp: Viewport) => {
    setZoomPercent(Math.round((vp.zoom || 1) * 100));
  }, []);

  const contextValue = useMemo(
    () => ({
      workspaceId: activeWorkspaceId || '',
      products,
      assets,
      apiConfigs,
      isRunningAll,
      updateNodeData,
      runSingleNode,
      runDownstreamFrom,
      deleteNode,
      duplicateNode,
      openQuickAddFromNode,
      archiveSingleNode,
      fanOutStoryboardShots,
      connectNodes,
      disconnectNodes,
    }),
    [
      activeWorkspaceId,
      products,
      assets,
      apiConfigs,
      isRunningAll,
      updateNodeData,
      runSingleNode,
      runDownstreamFrom,
      deleteNode,
      duplicateNode,
      openQuickAddFromNode,
      archiveSingleNode,
      fanOutStoryboardShots,
      connectNodes,
      disconnectNodes,
    ]
  );

  const containerRect = canvasContainerRef.current?.getBoundingClientRect();
  const containerW = containerRect?.width || 1200;
  const containerH = containerRect?.height || 760;

  const ctxMenuNode = nodeCtxMenu.open
    ? nodes.find((n) => n.id === nodeCtxMenu.nodeId)
    : null;

  const selectedNodes = useMemo(
    () => nodes.filter((n) => Boolean(n.selected)),
    [nodes]
  );

  const selectedNode = useMemo(() => {
    if (selectedNodes.length === 1) return selectedNodes[0];
    return selectedNodeId
      ? nodes.find((n) => n.id === selectedNodeId) || null
      : null;
  }, [nodes, selectedNodes, selectedNodeId]);

  const selectedUpstreamInfo = useMemo(() => {
    if (!selectedNode) return { refs: [] as CanvasReferenceItem[] };
    const up = collectUpstreamContext(selectedNode.id);
    return {
      refs: up.allUpstreamRefs,
    };
  }, [selectedNode, collectUpstreamContext, nodes, edges]);

  return (
    <CanvasActionsProvider value={contextValue}>
      <div
        ref={canvasContainerRef}
        className="relative h-full w-full overflow-hidden bg-[#111114] text-zinc-100"
      >
        <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportJson}
        />
        <input
          ref={multiUploadInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            if (files.length > 0) {
              uploadImagesToCanvas(files);
            }
            e.target.value = '';
          }}
        />

        {/* 深色磨砂悬浮顶栏 */}
        <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-full border border-white/10 bg-[#19191f]/90 px-3 py-1.5 shadow-xl backdrop-blur-xl">
            <div className="flex items-center gap-1.5 pr-1">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" />
              <span className="text-xs font-semibold text-zinc-200">无限画布</span>
            </div>

            {workflows.length > 0 && (
              <Select value={activeWorkflowId} onValueChange={handleSelectWorkflow}>
                <SelectTrigger className="h-7 w-[140px] rounded-full border-white/10 bg-white/[0.05] text-xs text-zinc-200">
                  <SelectValue placeholder="切换画布" />
                </SelectTrigger>
                <SelectContent>
                  {workflows.map((wf) => (
                    <SelectItem key={wf.id} value={wf.id}>
                      {wf.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <input
              value={workflowName}
              onChange={(e) => {
                setWorkflowName(e.target.value);
                setSaveState('dirty');
              }}
              className="h-7 w-[140px] rounded-full border border-transparent bg-white/[0.04] px-2.5 text-xs text-zinc-100 outline-none focus:border-white/20"
              placeholder="画布名称"
            />

            <button
              type="button"
              onClick={() => setNewWfOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              新建空白
            </button>

            <button
              type="button"
              onClick={() => setTemplateOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              模板
            </button>

            {nodes.length > 0 && (
              <button
                type="button"
                onClick={handleClearCanvas}
                title="清空当前画布回到引导页"
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-100 transition-colors"
              >
                <Eraser className="h-3.5 w-3.5" />
                清空
              </button>
            )}

            <div className="mx-0.5 h-3.5 w-px bg-white/10" />
            <button
              type="button"
              disabled={past.length === 0}
              onClick={handleUndo}
              title="撤销 (Ctrl+Z)"
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={future.length === 0}
              onClick={handleRedo}
              title="重做 (Ctrl+Shift+Z)"
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-full border border-white/10 bg-[#19191f]/90 px-3 py-1.5 shadow-xl backdrop-blur-xl">
            <span className="hidden xl:inline-flex items-center gap-1 px-1.5 text-[11px] text-zinc-400">
              {saveState === 'saving' ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-sky-400" />
                  保存中...
                </>
              ) : saveState === 'dirty' ? (
                <span className="text-amber-400">未保存</span>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  已同步
                </>
              )}
            </span>

            <button
              type="button"
              onClick={handleExportJson}
              title="导出 JSON"
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              title="导入 JSON"
              className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10"
            >
              <Upload className="h-3.5 w-3.5" />
            </button>

            {nodes.length > 0 && (
              <button
                type="button"
                onClick={handleAutoLayout}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs text-zinc-300 hover:bg-white/10"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                排版
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSaveWorkflow(false)}
              disabled={saving}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 text-xs text-zinc-200 hover:bg-white/12 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              保存
            </button>

            {activeWorkflowId && (
              <button
                type="button"
                onClick={handleDeleteCurrentWorkflow}
                title="删除此画布"
                className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-rose-500/20 hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}

            {nodes.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleBatchArchiveAll}
                  disabled={archivingAll || isRunningAll}
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-40"
                >
                  <Archive className="h-3.5 w-3.5" />
                  归档
                </button>

                <button
                  type="button"
                  onClick={() => handleRunAll(true)}
                  disabled={isRunningAll}
                  title="强制重跑全部节点"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 disabled:opacity-40"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleRunAll(false)}
                  disabled={isRunningAll}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-black shadow hover:bg-zinc-200 disabled:opacity-40 transition-colors"
                >
                  <Play className="h-3 w-3 fill-current" />
                  {isRunningAll ? '运行中...' : '全链路运行'}
                </button>
              </>
            )}

            {selectedNode && (
              <button
                type="button"
                onClick={() => setInspectorOpen((v) => !v)}
                title="切换右侧高级参数面板"
                className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                  inspectorOpen
                    ? 'bg-white text-black'
                    : 'text-zinc-300 hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 左侧极简深色悬浮胶囊条 */}
        <div className="absolute left-3 top-1/2 z-20 -translate-y-1/2 flex flex-col gap-1.5 rounded-full border border-white/10 bg-[#19191f]/90 p-1.5 shadow-2xl backdrop-blur-xl">
          <button
            type="button"
            title="创建节点（也可双击画布或按 /）"
            onClick={() => {
              const rect = canvasContainerRef.current?.getBoundingClientRect();
              const cx = (rect?.left || 0) + (rect?.width || 900) / 2;
              const cy = (rect?.top || 0) + (rect?.height || 640) / 2;
              openQuickAddAtPointer(cx, cy, null);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white hover:text-black transition-all"
          >
            <Plus className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="批量上传本地图片素材到画布（支持多选图片后相连融合）"
            onClick={() => multiUploadInputRef.current?.click()}
            className="flex h-9 w-9 items-center justify-center rounded-full text-sky-400 hover:bg-sky-500/20 hover:text-sky-300 transition-colors"
          >
            <ImagePlus className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="资产库与产品库抽屉"
            onClick={() => setDrawerOpen((v) => !v)}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              drawerOpen
                ? 'bg-white text-black'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Layers className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="工作流模板市场"
            onClick={() => setTemplateOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            <LayoutTemplate className="h-4 w-4" />
          </button>

          <button
            type="button"
            title="居中适应视图 (快捷键 0)"
            onClick={() => fitView({ padding: 0.22, duration: 200 })}
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>

        {/* 深色资产与节点抽屉 */}
        {drawerOpen && (
          <aside className="absolute left-16 top-20 bottom-14 z-20 flex w-64 flex-col overflow-hidden rounded-3xl border border-white/12 bg-[#19191f]/95 text-zinc-100 shadow-2xl backdrop-blur-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
              <span className="text-xs font-semibold">节点与资产库</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <Tabs defaultValue="nodes" className="flex min-h-0 flex-1 flex-col">
              <div className="px-2.5 pt-2">
                <TabsList className="grid h-8 w-full grid-cols-2 bg-white/[0.06]">
                  <TabsTrigger value="nodes" className="text-xs">
                    创作节点
                  </TabsTrigger>
                  <TabsTrigger value="library" className="text-xs">
                    产品 & 素材
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent
                value="nodes"
                className="m-0 flex-1 space-y-2 overflow-y-auto p-2.5"
              >
                {CANVAS_NODE_PALETTE.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.type}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          'application/reactflow-node',
                          JSON.stringify({ kind: item.type })
                        );
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() =>
                        addNodeAtPosition(
                          item.type,
                          screenToFlowPosition({
                            x: (containerRect?.left || 0) + containerW * 0.45,
                            y: (containerRect?.top || 0) + containerH * 0.35,
                          })
                        )
                      }
                      className="cursor-grab rounded-2xl border border-white/8 bg-white/[0.03] p-2.5 hover:border-white/25 hover:bg-white/[0.06] transition-all"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-xl ${item.accent}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-xs font-semibold text-zinc-100">
                          {item.title}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-400 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  );
                })}
              </TabsContent>

              <TabsContent
                value="library"
                className="m-0 flex-1 space-y-3 overflow-y-auto p-2.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-zinc-400">
                    <Package className="h-3 w-3" /> 产品库 ({products.length})
                  </div>
                  {products.map((p) => (
                    <div
                      key={p.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          'application/reactflow-node',
                          JSON.stringify({
                            kind: 'productInput',
                            extra: {
                              label: `产品 · ${p.name.slice(0, 12)}`,
                              productId: p.id,
                              status: 'done',
                            },
                          })
                        );
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() =>
                        addNodeAtPosition(
                          'productInput',
                          screenToFlowPosition({
                            x: (containerRect?.left || 0) + containerW * 0.4,
                            y: (containerRect?.top || 0) + containerH * 0.4,
                          }),
                          {
                            label: `产品 · ${p.name.slice(0, 12)}`,
                            productId: p.id,
                            status: 'done',
                          }
                        )
                      }
                      className="cursor-grab rounded-xl border border-white/8 bg-white/[0.03] p-2 text-xs hover:border-white/25"
                    >
                      <div className="truncate font-medium text-zinc-100">
                        {p.name}
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[10px] text-zinc-500">
                        {p.selling_points}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 border-t border-white/10 pt-2">
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-zinc-400">
                    <Layers className="h-3 w-3" /> 云端素材 ({assets.length})
                  </div>
                  {assets.slice(0, 15).map((a) => (
                    <div
                      key={a.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          'application/reactflow-node',
                          JSON.stringify({
                            kind: 'assetInput',
                            extra: {
                              label: `素材 · ${a.title.slice(0, 12)}`,
                              assetId: a.id,
                              assetTitle: a.title,
                              assetType: a.asset_type,
                              assetContent: a.content || '',
                              assetFileUrl: a.file_url || '',
                              status: 'done',
                            },
                          })
                        );
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() =>
                        addNodeAtPosition(
                          'assetInput',
                          screenToFlowPosition({
                            x: (containerRect?.left || 0) + containerW * 0.42,
                            y: (containerRect?.top || 0) + containerH * 0.45,
                          }),
                          {
                            label: `素材 · ${a.title.slice(0, 12)}`,
                            assetId: a.id,
                            assetTitle: a.title,
                            assetType: a.asset_type,
                            assetContent: a.content || '',
                            assetFileUrl: a.file_url || '',
                            status: 'done',
                          }
                        )
                      }
                      className="cursor-grab rounded-xl border border-white/8 bg-white/[0.03] p-2 text-xs hover:border-white/25"
                    >
                      <div className="flex items-center gap-1.5">
                        {a.asset_type === 'image' || a.asset_type === 'video' ? (
                          <FileImage className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                        )}
                        <span className="truncate font-medium text-zinc-200">
                          {a.title}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </TabsContent>
            </Tabs>
          </aside>
        )}

        {/* 按需展开的右侧高级属性面板 */}
        {inspectorOpen && selectedNode && (
          <NodeInspector
            node={selectedNode}
            apiConfigs={apiConfigs}
            isRunningAll={isRunningAll}
            onUpdateData={updateNodeData}
            onRunNode={runSingleNode}
            onRunDownstream={runDownstreamFrom}
            onDuplicate={duplicateNode}
            onArchive={archiveSingleNode}
            onDelete={deleteNode}
            onClose={() => setInspectorOpen(false)}
          />
        )}

        {/* 空画布引导页 & AI 导演输入栏 */}
        {nodes.length === 0 && (
          <EmptyCanvasLaunchpad
            onQuickAction={handleLaunchpadAction}
            onDirectorSubmit={handleDirectorSubmit}
          />
        )}

        {/* 深色点阵无限画布（宽松模式 + 超大磁吸半径 + 拖到卡片自动吸附连线） */}
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          className="dark !bg-[#111114]"
          defaultEdgeOptions={DEFAULT_EDGE_OPTIONS}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={60}
          connectionLineStyle={{ stroke: '#38bdf8', strokeWidth: 2.5 }}
          edgesReconnectable
          isValidConnection={isValidConnection}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={() => {
            if (hydratedRef.current) setSaveState('dirty');
          }}
          onNodesDelete={() => {
            if (hydratedRef.current) setSaveState('dirty');
          }}
          onEdgesDelete={() => {
            if (hydratedRef.current) setSaveState('dirty');
          }}
          onEdgeDoubleClick={(_e, edge) => {
            pushHistory();
            setEdges((eds) => eds.filter((item) => item.id !== edge.id));
            toast.info('已断开连线');
          }}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onNodeClick={(_e, node) => {
            setSelectedNodeId(node.id);
          }}
          onPaneClick={handlePaneClick}
          onPaneContextMenu={handlePaneContextMenu}
          onNodeContextMenu={handleNodeContextMenu}
          onMoveEnd={handleMoveEnd}
          onDragOver={onDragOver}
          onDrop={onDrop}
          zoomOnDoubleClick={false}
          deleteKeyCode={['Backspace', 'Delete']}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1.35}
            color="#2b2b34"
          />
          <Controls
            position="bottom-right"
            className="!mb-3 !mr-3 !overflow-hidden !rounded-2xl !border !border-white/10 !bg-[#19191f]/90 !shadow-xl"
          />
          {nodes.length > 1 && (
            <MiniMap
              position="bottom-right"
              nodeColor="#3f3f46"
              maskColor="rgba(10, 10, 14, 0.75)"
              zoomable
              pannable
              className="!mb-3 !mr-14 !rounded-2xl !border !border-white/10 !bg-[#19191f]/90"
            />
          )}
        </ReactFlow>

        {/* 多选 2+ 个节点时弹出「多素材融合操作条」，单选时显示「底部悬浮创作台」 */}
        {selectedNodes.length >= 2 ? (
          <div className="pointer-events-auto absolute bottom-8 left-1/2 z-30 flex flex-wrap items-center gap-2 -translate-x-1/2 rounded-full border border-sky-400/35 bg-[#1c1c24]/95 px-4 py-2.5 shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl animate-in fade-in slide-in-from-bottom-2 duration-150">
            <span className="rounded-full bg-sky-500/20 px-2.5 py-1 text-xs font-semibold text-sky-300">
              已选中 {selectedNodes.length} 个节点
            </span>

            <button
              type="button"
              onClick={() =>
                fuseNodeIdsInto(
                  selectedNodes.map((n) => n.id),
                  'imageGen'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-black shadow hover:bg-zinc-200 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              引用融合生成新图片
            </button>

            <button
              type="button"
              onClick={() =>
                fuseNodeIdsInto(
                  selectedNodes.map((n) => n.id),
                  'videoGen'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/15 transition-colors"
            >
              <Film className="h-3.5 w-3.5 text-rose-400" />
              首尾帧融合生视频
            </button>

            <button
              type="button"
              onClick={() =>
                fuseNodeIdsInto(
                  selectedNodes.map((n) => n.id),
                  'llmFission'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/15 transition-colors"
            >
              <ScrollText className="h-3.5 w-3.5 text-violet-400" />
              综合素材写剧本
            </button>
          </div>
        ) : (
          <FloatingNodeComposer
            node={selectedNode}
            workspaceId={activeWorkspaceId || ''}
            apiConfigs={apiConfigs}
            products={products}
            upstreamReferences={selectedUpstreamInfo.refs}
            allCanvasNodes={nodes}
            isRunningAll={isRunningAll}
            onUpdateData={updateNodeData}
            onRunNode={runSingleNode}
            onFanOutShots={fanOutStoryboardShots}
            onConnectNode={(srcId, tgtId) => connectNodes(srcId, tgtId)}
            onDisconnectNode={disconnectNodes}
            onOpenInspector={() => setInspectorOpen((v) => !v)}
          />
        )}

        {/* 左下角轻量画布状态 & 连线引导胶囊 */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2 text-[11px] text-zinc-400">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/10 bg-[#19191f]/90 px-3 py-1 backdrop-blur-md tabular-nums">
            <span className="font-medium text-zinc-200">{zoomPercent}%</span>
            {nodes.length > 0 && (
              <>
                <span className="text-zinc-600">·</span>
                <span>{nodes.length} 节点</span>
                <span className="hidden md:inline text-zinc-600">·</span>
                <span className="hidden md:inline text-zinc-400">
                  拖蓝白圆点可连任意节点 · 两素材相连自动融合 · 双击连线断开 · Shift框选多节点融合
                </span>
              </>
            )}
            {isRunningAll && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="flex items-center gap-1 text-sky-400">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  生成中
                </span>
              </>
            )}
          </div>
        </div>

        {/* 双击空白 / 右侧 (+) 快捷创建菜单 */}
        <QuickAddMenu
          open={quickAdd.open}
          screenX={quickAdd.screenX}
          screenY={quickAdd.screenY}
          containerWidth={containerW}
          containerHeight={containerH}
          connectFromNodeId={quickAdd.connectFromNodeId}
          connectFromKind={quickAdd.connectFromKind}
          connectFromLabel={quickAdd.connectFromLabel}
          products={products}
          assets={assets}
          onSelect={handleQuickAddSelect}
          onClose={() => setQuickAdd((prev) => ({ ...prev, open: false }))}
        />

        {/* 深色右键节点菜单 */}
        {ctxMenuNode && (
          <div
            style={{
              left: Math.min(nodeCtxMenu.screenX, Math.max(12, containerW - 200)),
              top: Math.min(nodeCtxMenu.screenY, Math.max(12, containerH - 260)),
            }}
            onMouseLeave={() =>
              setNodeCtxMenu((prev) => ({ ...prev, open: false }))
            }
            className="absolute z-40 w-48 space-y-0.5 rounded-2xl border border-white/12 bg-[#1c1c22]/98 p-1.5 text-xs text-zinc-200 shadow-2xl backdrop-blur-xl"
          >
            <div className="mb-1 truncate border-b border-white/10 px-2.5 py-1 text-[10px] font-semibold text-zinc-400">
              {ctxMenuNode.data.label}
            </div>

            {!SOURCE_ONLY_KINDS.has(ctxMenuNode.type || '') && (
              <button
                type="button"
                onClick={() => {
                  setNodeCtxMenu((p) => ({ ...p, open: false }));
                  runSingleNode(ctxMenuNode.id);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 hover:bg-white/10"
              >
                <Play className="h-3.5 w-3.5 text-sky-400" />
                运行此节点
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setNodeCtxMenu((p) => ({ ...p, open: false }));
                runDownstreamFrom(ctxMenuNode.id);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 hover:bg-white/10"
            >
              <RefreshCw className="h-3.5 w-3.5 text-indigo-400" />
              触发下游重算
            </button>

            <button
              type="button"
              onClick={() => openQuickAddFromNode(ctxMenuNode.id)}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 hover:bg-white/10"
            >
              <Plus className="h-3.5 w-3.5 text-emerald-400" />
              向右延伸下游节点
            </button>

            <button
              type="button"
              onClick={() => {
                setNodeCtxMenu((p) => ({ ...p, open: false }));
                duplicateNode(ctxMenuNode.id);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 hover:bg-white/10"
            >
              <Copy className="h-3.5 w-3.5" />
              复制节点
            </button>

            {(ctxMenuNode.type === 'llmFission' ||
              ctxMenuNode.type === 'storyboard' ||
              ctxMenuNode.type === 'imageGen' ||
              ctxMenuNode.type === 'videoGen' ||
              ctxMenuNode.type === 'resultDisplay') && (
              <button
                type="button"
                onClick={() => {
                  setNodeCtxMenu((p) => ({ ...p, open: false }));
                  archiveSingleNode(ctxMenuNode.id);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 hover:bg-white/10"
              >
                <FolderPlus className="h-3.5 w-3.5 text-amber-400" />
                存入云端素材库
              </button>
            )}

            <div className="my-1 h-px bg-white/10" />
            <button
              type="button"
              onClick={() => {
                setNodeCtxMenu((p) => ({ ...p, open: false }));
                deleteNode(ctxMenuNode.id);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-rose-400 hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除节点
            </button>
          </div>
        )}

        {/* 工作流模板市场弹窗 */}
        <Dialog open={templateOpen} onOpenChange={setTemplateOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <LayoutTemplate className="h-5 w-5 text-primary" />
                创作流模板库
              </DialogTitle>
              <DialogDescription>
                按需选用 Toonflow 漫剧分镜流或电商短视频模板（新建画布默认保持纯净空白）。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              {CANVAS_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between gap-4 rounded-xl border p-4 hover:border-primary/60 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{tpl.name}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {tpl.badge}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{tpl.description}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => applyTemplate(tpl.id)}
                    className="shrink-0"
                  >
                    加载到画布
                  </Button>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>

        {/* 新建空白工作流弹窗 */}
        <Dialog open={newWfOpen} onOpenChange={setNewWfOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>新建空白创作画布</DialogTitle>
              <DialogDescription>
                创建一张全新的空白无限画布，可自由添加剧本、分镜、生图与生视频节点。
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateWorkflow} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="wf-name">画布名称</Label>
                <Input
                  id="wf-name"
                  value={newWfName}
                  onChange={(e) => setNewWfName(e.target.value)}
                  placeholder="例如：第一集《雨夜惊鸿》分镜画布"
                  required
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setNewWfOpen(false)}
                >
                  取消
                </Button>
                <Button type="submit">创建空白画布</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </CanvasActionsProvider>
  );
}

export default function CanvasPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center bg-[#111114] text-sm text-zinc-400">
          正在加载无限画布...
        </div>
      }
    >
      <ReactFlowProvider>
        <CanvasEditor />
      </ReactFlowProvider>
    </Suspense>
  );
}
