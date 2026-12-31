// One branch of one GitHub repository: read a folder of it, and commit changes to it.
// GitHub decides what the key may do. The key is sent to api.github.com only.
export class GitHubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** folder: the part of the repository to look at, such as "notebooks/content/". first: what an empty repository starts with. */
export function repository({ name, branch = 'main', folder = '', first, key, fetch: get = (...a) => fetch(...a) }) {
  const api = async (path, { method = 'GET', body } = {}) => {
    let answer;
    try {
      answer = await get(`https://api.github.com/repos/${name}/${path}`, {
        method, cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
      });
    } catch { throw new GitHubError(0, 'There is no connection to GitHub.'); }
    if (answer.ok) return answer.json();
    const { message } = await answer.json().catch(() => ({}));
    throw new GitHubError(answer.status, {
      401: 'GitHub does not accept this key. It may have expired.',
      403: `This key may not do this in ${name}. ${message ?? ''}`,
      404: !message || message === 'Not Found' ? `This key cannot open ${name}. Add it to the key's repositories on GitHub.` : `GitHub, about ${name}: ${message}`,
    }[answer.status] ?? `GitHub: ${message ?? answer.status}`);
  };
  const text = async (sha) => {
    const { content } = await api(`git/blobs/${sha}`);
    return new TextDecoder().decode(Uint8Array.from(atob(content.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  };

  return {
    name,
    async head() {
      try { return (await api(`git/ref/heads/${branch}`)).object.sha; } catch (e) {
        if (e.status !== 409 || !first) throw e;
        // An empty repository has no branch yet, so none is named: GitHub makes the default one.
        return (await api('contents/README.md', { method: 'PUT', body: { message: 'Start', content: btoa(first) } })).commit.sha;
      }
    },

    /** The files at a commit for which `wanted` holds. known: an earlier answer, whose texts are not read again. */
    async load(commit, wanted, known) {
      const { tree, truncated } = await api(`git/trees/${commit}?recursive=1`);
      if (truncated) throw new GitHubError(500, `${name} has too many files to read.`);
      const found = tree.filter((f) => f.type === 'blob' && f.path.startsWith(folder) && wanted(f.path.slice(folder.length)));
      const texts = new Map([...(known?.shas ?? [])].map(([file, sha]) => [sha, known.files.get(file)]));
      const read = await Promise.all(found.map(async (f) => [f.path.slice(folder.length), f.sha, texts.get(f.sha) ?? await text(f.sha)]));
      return { commit, files: new Map(read.map(([file, , t]) => [file, t])), shas: new Map(read.map(([file, sha]) => [file, sha])) };
    },

    /** changes: { file: text, or null to remove }. Fails with status 422 when the branch has moved on from `parent`. */
    async commit(parent, changes, message) {
      const { tree: base } = await api(`git/commits/${parent}`);
      const tree = Object.entries(changes).map(([file, t]) => ({ path: folder + file, mode: '100644', type: 'blob', ...(t === null ? { sha: null } : { content: t }) }));
      const { sha } = await api('git/trees', { method: 'POST', body: { base_tree: base.sha, tree } });
      const made = await api('git/commits', { method: 'POST', body: { message, tree: sha, parents: [parent] } });
      await api(`git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: made.sha, force: false } });
      return made.sha;
    },
  };
}
