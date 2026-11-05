/**
 * Takeover templates — product-capability L2 workstreams (Phase C)
 */

export const TEMPLATES = {
  pintu: {
    id: 'pintu',
    title: 'pintu 能力线接管',
    defaultGoal: '优化 pintu：按能力线切开并行推进',
    workstreams: [
      {
        id: 'ws-vision',
        title: '视觉识别',
        role: 'L2_workstream',
        writeSet: ['Host/vision/**', 'Host/PintuStudio/**/vision/**'],
      },
      {
        id: 'ws-solver',
        title: '拼图求解',
        role: 'L2_workstream',
        writeSet: ['Host/puzzle_device/**', 'Host/PintuStudio/**/solver/**'],
      },
      {
        id: 'ws-gantry',
        title: '龙门架执行拼图',
        role: 'L2_workstream',
        writeSet: ['Host/GantryControl/**', 'Host/rig_machine.json'],
      },
      {
        id: 'ws-eval',
        title: '打分与学习',
        role: 'L2_workstream',
        writeSet: ['Host/docs/**', 'tools/qa_*.py', 'tools/benchmark_*.py'],
      },
    ],
  },
};

export function listTemplates() {
  return Object.keys(TEMPLATES);
}

export function getTemplate(name) {
  const t = TEMPLATES[String(name || '').toLowerCase()];
  if (!t) {
    const err = new Error(`unknown takeover template: ${name} (have: ${listTemplates().join(', ')})`);
    err.code = 'BAD_TEMPLATE';
    throw err;
  }
  return t;
}

/** Apply template onto board: ensure L1 pm + L2 workstreams with writeSets */
export function applyTakeoverTemplate(board, template, { addNode }) {
  if (!board.nodes.some((n) => n.id === 'pm')) {
    addNode(board, { id: 'pm', title: '决策者', role: 'L1_pm', state: 'ready', writeSet: [] });
  }
  for (const ws of template.workstreams) {
    const existing = board.nodes.find((n) => n.id === ws.id);
    if (existing) {
      existing.title = ws.title;
      existing.role = ws.role;
      existing.parentId = 'pm';
      existing.writeSet = [...(ws.writeSet || [])];
      existing.sessionLabel = ws.title;
      if (!existing.state) existing.state = 'ready';
      continue;
    }
    addNode(board, {
      id: ws.id,
      title: ws.title,
      role: ws.role,
      parentId: 'pm',
      writeSet: [...(ws.writeSet || [])],
      state: 'ready',
    });
  }
  return board;
}
