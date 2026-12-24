// The desktop controller owns the click pattern and background playback.
// Device pages send edits to that controller through the session's shared storage.
const SubdivisionRemote = (() => {
  const context = 'com.rmcg.subdivision-click';
  const methods = ['setClick', 'setMode', 'setRate', 'setPalette', 'setVoiceSound',
    'setRoleMuted', 'setRoleLevel', 'selectMixdownRange'];
  const heartbeatMs = 5000;
  const timeoutMs = 20000;

  async function channel(session) {
    const store = session.storage.context(context);
    await store.load();
    for (const field of ['snapshot', 'request', 'response']) await store.add('remote', field, null);
    return Object.fromEntries(['snapshot', 'request', 'response'].map(field =>
      [field, store.value('remote', field)]));
  }

  async function connect(luna, session, onChange) {
    const { snapshot: published, request, response } = await channel(session);
    let closed = false;
    let connected = false;
    let inFlight = false;
    let queue = Promise.resolve();
    function waitFor(prop, predicate, timeout = timeoutMs) {
      if (predicate()) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const finish = error => {
          clearTimeout(timer);
          off();
          if (error) reject(error);
          else resolve();
        };
        const off = prop.onChange(() => { if (predicate()) finish(); });
        const timer = setTimeout(() => finish(new Error('Open Subdivision Click in LUNA and try again.')), timeout);
      });
    }
    async function sendNow(method, args, timeout = timeoutMs) {
      if (closed) throw new Error('This remote panel is closed.');
      inFlight = true;
      try {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
        await request.set({ id, method, args });
        await waitFor(response, () => response.value?.id === id, timeout);
        if (response.value.error) throw new Error(response.value.error);
        connected = true;
      } finally { inFlight = false; }
    }
    function send(method, args, timeout = timeoutMs) {
      const run = queue.then(() => sendNow(method,args,timeout));
      queue = run.catch(() => {});
      return run;
    }
    try { await send('ping', [], 1500); }
    catch {
      await luna.gui.showAddOn(context);
      await send('ping', []);
    }
    const off = published.onChange(onChange);
    const interval = setInterval(() => {
      if (closed || inFlight) return;
      void send('ping', [], 2500).catch(() => { connected = false; }).finally(onChange);
    }, heartbeatMs);
    return {
      ready: Promise.resolve(),
      state: () => connected ? published.value : undefined,
      refreshPlayback: onChange,
      close: async () => { closed = true; off(); clearInterval(interval); },
      ...Object.fromEntries(methods.map(method => [method, (...args) => send(method, args)])),
    };
  }

  return { connect };
})();
globalThis.SubdivisionRemote = SubdivisionRemote;
