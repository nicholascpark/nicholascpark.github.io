// A GitHub in memory: only what github.mjs uses, with the same rules about moved branches and missing files.
import { createHash } from 'node:crypto';

export const blobSha = (text) => { const b = Buffer.from(text); return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };
export function fakeGitHub(repos, { key = 'good' } = {}) {
  const all = {};
  let n = 0;
  const blobs = new Map();
  const commit = (r, files, message, parent) => { const sha = `c${++n}`; r.commits[sha] = { files, message, parent }; return sha; };
  for (const [name, files] of Object.entries(repos)) { const r = { commits: {}, trees: {} }; if (files) r.head = commit(r, { ...files }, 'first'); else r.empty = true; all[name] = r; }
  const github = {
    log: [], fail: null,
    files: (name) => all[name].commits[all[name].head].files,
    messages: (name) => { const out = []; for (let c = all[name].commits[all[name].head]; c; c = all[name].commits[c.parent]) out.unshift(c.message); return out; },
    /** A change made on another device. */
    change(name, files) { const r = all[name]; const next = { ...github.files(name), ...files }; for (const k of Object.keys(next)) if (next[k] === null) delete next[k]; r.head = commit(r, next, 'other', r.head); },
    answer(url, { method = 'GET', headers = {}, body } = {}) {
      const [, name, path] = /repos\/([^/]+\/[^/]+)\/(.*)$/.exec(url);
      github.log.push(`${method} ${name} ${path}`);
      const failed = github.fail?.(method, name, path);
      if (failed) return failed;
      if ((headers.Authorization ?? headers.authorization) !== `Bearer ${key}`) return [401, { message: 'Bad credentials' }];
      const r = all[name];
      if (!r) return [404, { message: 'Not Found' }];
      const b = body && JSON.parse(body);
      let m;
      if (path === 'contents/README.md' && method === 'PUT') { if (r.empty && b.branch) return [404, { message: `Branch ${b.branch} not found` }]; r.empty = false; r.head = commit(r, { 'README.md': atob(b.content) }, b.message); return [201, { commit: { sha: r.head } }]; }
      if (r.empty) return [409, { message: 'Git Repository is empty.' }];
      if (path === 'git/ref/heads/main') return [200, { object: { sha: r.head } }];
      if ((m = /^git\/trees\/(\w+)\?recursive=1$/.exec(path))) return [200, { truncated: false, tree: Object.entries(r.commits[m[1]].files).map(([p, t]) => { blobs.set(blobSha(t), t); return { path: p, type: 'blob', sha: blobSha(t) }; }) }];
      if ((m = /^git\/blobs\/(\w+)$/.exec(path))) return [200, { content: Buffer.from(blobs.get(m[1])).toString('base64').replace(/(.{60})/g, '$1\n') }];
      if ((m = /^git\/commits\/(\w+)$/.exec(path))) return [200, { tree: { sha: `t-${m[1]}` } }];
      if (path === 'git/trees' && method === 'POST') {
        const files = { ...r.commits[b.base_tree.slice(2)].files };
        for (const f of b.tree) if (f.sha === null) { if (!(f.path in files)) return [422, { message: 'GitRPC::BadObjectState' }]; delete files[f.path]; } else files[f.path] = f.content;
        const sha = `t${++n}`; r.trees[sha] = files;
        return [201, { sha }];
      }
      if (path === 'git/commits' && method === 'POST') return [201, { sha: commit(r, r.trees[b.tree], b.message, b.parents[0]) }];
      if (path === 'git/refs/heads/main' && method === 'PATCH') {
        if (r.commits[b.sha].parent !== r.head) return [422, { message: 'Update is not a fast forward' }];
        r.head = b.sha;
        return [200, {}];
      }
      return [500, { message: `not made: ${method} ${path}` }];
    },
    fetch: async (url, options) => {
      const [status, body] = github.answer(url, options);
      if (status === 0) throw new TypeError('offline');
      return { ok: status < 300, status, json: async () => structuredClone(body) };
    },
  };
  return github;
}
