// Reads Claude Code's local session history (~/.claude/projects/<folder>/<session>.jsonl)
// and builds a short summary of the most recent sessions.
// Transcripts can be hundreds of MB, so only the start and end of each file are read.

const fs = require('fs');
const path = require('path');
const os = require('os');

const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');
const HEAD_BYTES = 400 * 1024;
const TAIL_BYTES = 3 * 1024 * 1024;

function readSlice(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, start);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function parseLines(text, dropFirst, dropLast) {
  const lines = text.split('\n');
  if (dropFirst) lines.shift(); // first line may be cut in half
  if (dropLast) lines.pop();
  const out = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* partial line */ }
  }
  return out;
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.filter(c => c && c.type === 'text').map(c => c.text).join('\n');
  }
  return '';
}

function cleanPrompt(text) {
  if (!text) return '';
  return text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<[a-z_-]+>[\s\S]*?<\/[a-z_-]+>/gi, '')
    .trim();
}

function isRealUserPrompt(rec) {
  if (rec.type !== 'user' || rec.isSidechain || rec.isMeta) return false;
  const c = rec.message && rec.message.content;
  if (Array.isArray(c) && c.some(x => x.type === 'tool_result')) return false;
  const t = cleanPrompt(textOf(c));
  return t.length > 0 && !t.startsWith('Caveat:');
}

function listSessionFiles() {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  const files = [];
  for (const dir of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const full = path.join(PROJECTS_DIR, dir.name);
    for (const f of fs.readdirSync(full)) {
      if (!f.endsWith('.jsonl')) continue;
      const p = path.join(full, f);
      try {
        const st = fs.statSync(p);
        files.push({ path: p, mtime: st.mtimeMs, size: st.size });
      } catch { /* file vanished */ }
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime);
}

function summarize(file) {
  let head, all;
  if (file.size <= HEAD_BYTES + TAIL_BYTES) {
    // Small enough: read the whole file once.
    head = all = parseLines(readSlice(file.path, 0, file.size), false, false);
  } else {
    head = parseLines(readSlice(file.path, 0, HEAD_BYTES), false, true);
    all = parseLines(readSlice(file.path, file.size - TAIL_BYTES, TAIL_BYTES), true, false);
  }

  let title = '', lastPrompt = '', cwd = '', model = '', summary = '';
  const files = [];

  for (const r of all) {
    if (r.type === 'custom-title' && r.customTitle) title = r.customTitle;
    else if (r.type === 'agent-name' && r.agentName && !title) title = r.agentName;
    else if (r.type === 'last-prompt' && r.lastPrompt) lastPrompt = r.lastPrompt;
    else if (isRealUserPrompt(r)) lastPrompt = cleanPrompt(textOf(r.message.content));
    if (r.cwd) cwd = r.cwd;
    if (r.type === 'assistant' && !r.isSidechain && r.message) {
      if (r.message.model) model = r.message.model;
      const content = r.message.content || [];
      const t = textOf(content).trim();
      if (t) summary = t;
      for (const c of content) {
        if (c.type === 'tool_use' && ['Write', 'Edit', 'NotebookEdit'].includes(c.name)) {
          const fp = c.input && (c.input.file_path || c.input.notebook_path);
          if (fp) {
            const i = files.indexOf(fp);
            if (i >= 0) files.splice(i, 1);
            files.push(fp);
          }
        }
      }
    }
  }
  if (!cwd) for (const r of head) if (r.cwd) { cwd = r.cwd; break; }

  const firstUser = head.find(isRealUserPrompt);
  const firstPrompt = firstUser ? cleanPrompt(textOf(firstUser.message.content)) : '';

  return {
    id: path.basename(file.path, '.jsonl'),
    title: title || firstPrompt.slice(0, 60) || 'Untitled session',
    cwd,
    model,
    updated: file.mtime,
    firstPrompt: firstPrompt.slice(0, 600),
    lastPrompt: lastPrompt.slice(0, 600),
    summary: summary.slice(0, 2500),
    files: files.slice(-6).reverse(),
  };
}

function recentSessions(limit = 5) {
  const out = [];
  for (const f of listSessionFiles()) {
    if (out.length >= limit) break;
    try { out.push(summarize(f)); } catch (e) { /* skip unreadable */ }
  }
  return out;
}

module.exports = { recentSessions, PROJECTS_DIR };
