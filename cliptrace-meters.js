/* global OLLogic */
(() => {
  const { ClipFlags, streamLabel } = OLLogic;
  const listOptions = { properties: false, commands: false };
  const propOptions = { children: false, commands: false, flatvalue: true };
  const childPath = (base, path) => path.startsWith('/') ? path : `${base}/${path}`;
  const leaf = (path) => path.slice(path.lastIndexOf('/') + 1);
  const label = (name) => name.split('_').filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
  const insertLabel = (slot) => {
    const effect = /^effect_(\d+)$/.exec(slot);
    if (effect) return `Insert ${Number(effect[1]) + 1}`;
    const record = /^record_fx_(\d+)$/.exec(slot);
    return record ? `Record FX ${Number(record[1]) + 1}` : label(slot);
  };
  const getChildren = async (raw, path) => {
    const node = await raw.get(path, listOptions);
    return (node?.children ?? []).map((child) => childPath(path, child.path));
  };
  const getProps = async (raw, path, propfilter) =>
    (await raw.get(path, { ...propOptions, propfilter }))?.properties ?? {};

  async function batch(items, count, work) {
    const groups = [];
    for (let i = 0; i < items.length; i += count) {
      groups.push(...await Promise.all(items.slice(i, i + count).map(work)));
    }
    return groups;
  }

  function classifyInsert(meter) {
    if (/^(?:input|in)(?:_|$)/i.test(meter)) return 'insertIn';
    if (/^(?:output|out)(?:_|$)/i.test(meter)) return 'insertOut';
    if (/\b(?:clip|overload)\b/i.test(meter.replaceAll('_', ' '))) return 'insert';
    return undefined;
  }

  const devicePath = (key) => typeof key === 'string' && key.startsWith('/devices/');
  const deviceHealthMeter = (key) => devicePath(key) && /^\/devices\/[^/]+\/meters\/(?:render|renderio|mem)$/i.test(key);

  function portName(name) {
    const match = /^(input|output)\s+(\d+)(?:\s*[-–]\s*(\d+))?$/i.exec(name ?? '');
    return match ? `${label(match[1].toLowerCase())} ${match[2]}${match[3] ? `–${match[3]}` : ''}` : name;
  }

  function deviceEndpoint(path, direction, endpoint) {
    const types = Array.isArray(endpoint.IOType) ? endpoint.IOType : [endpoint.IOType];
    const monitor = direction === 'output' && types.length > 0
      && types.every((type) => /^(?:CtrlRoom|Control Room|Monitor)$/i.test(type ?? ''));
    const channelName = monitor ? 'Monitor output' : `Audio ${direction}`;
    const port = portName(endpoint.name) || label(leaf(path));
    const hardware = endpoint.device_name?.trim();
    const stage = hardware && !/^supercore$/i.test(hardware) && hardware !== port ? `${port} · ${hardware}` : port;
    return { channelName, path, tip: monitor ? 'monitor' : direction, stage, sourceKey: path };
  }

  function savedDeviceFinding(row) {
    if (!row || deviceHealthMeter(row.sourceKey)) return undefined;
    if (!devicePath(row.sourceKey) || !/^supercore$/i.test(row.channelName ?? '')) return row;
    const direction = /\/outputs\//i.test(row.sourceKey) ? 'output'
      : /\/inputs\//i.test(row.sourceKey) ? 'input' : undefined;
    const stage = row.stage?.replace(/^(?:Input|Output|Device) · /i, '');
    return { ...row, channelName: direction ? `Audio ${direction}` : 'Audio device', stage: portName(stage) || 'Level' };
  }

  async function channelMeters(raw, session, channel, isTrack, pluginNames) {
    const channelName = channel.name.value || (isTrack ? 'Track' : 'Bus');
    const bus = channel.busType?.value;
    const base = { channelName, channelUid: channel.id };
    const channelKind = isTrack ? 'track' : bus === 'master' ? 'main' : bus?.startsWith('cue') ? 'cue' : 'bus';
    const mainStage = isTrack ? 'Track meter' : bus === 'master' ? 'Main meter' : bus?.startsWith('cue') ? 'Cue master meter' : 'Bus meter';
    const [outputs, effects] = await Promise.all([
      getChildren(raw, `${channel.path}/outputs`),
      getChildren(raw, `${channel.path}/effects`),
    ]);
    const all = outputs.flatMap((path) => {
      const name = leaf(path);
      if (name === 'main') return [{ ...base, path: `${path}/meters/level`, routePath: path, stage: mainStage, tip: channelKind }];
      const match = /^(send|cue)_(\d+)$/.exec(name);
      if (!match) return [];
      const [, kind, index] = match;
      return [{ ...base, path: `${path}/meters/level`, routePath: path, stage: `${label(kind)} ${Number(index) + 1}`, tip: kind }];
    });
    // Some hardware/cue/aux buses publish a separate input-side meter.
    if (!isTrack) {
      const alternate = await getChildren(raw, `${channel.path}/meters`);
      for (const path of alternate) {
        all.push({ ...base, path, stage: bus?.startsWith('cue') ? 'Cue bus level' : 'Bus level meter', tip: channelKind });
      }
    }
    const inserts = await batch(effects, 12, async (path) => {
      const meters = await getChildren(raw, `${path}/meters`);
      const stages = meters.map((path) => [path, classifyInsert(leaf(path))]).filter(([, kind]) => kind);
      if (!stages.length) return [];
      const fx = await getProps(raw, path, ['plugin_id', 'plugin_name']);
      const slot = leaf(path);
      const pluginId = fx.plugin_id || undefined;
      let pluginName = fx.plugin_name;
      if (!pluginName && pluginId) {
        if (!pluginNames.has(pluginId)) {
          const named = getProps(raw, `/plugins/${pluginId}`, ['name', 'display_name']);
          pluginNames.set(pluginId, named.then((p) => p.display_name || p.name));
        }
        pluginName = await pluginNames.get(pluginId);
      }
      return stages.map(([path, tip]) => ({
        ...base, path, tip, slot, pluginId, pluginName,
        side: /_(l|r|left|right)$/i.exec(leaf(path))?.[1]?.[0]?.toUpperCase(),
        stage: `${insertLabel(slot)} · ${label(leaf(path).replace(/_meter(?=_|$)/, ''))}`.replace(/ · $/, ''),
      }));
    });
    return [...all, ...inserts.flat()].map((row) => ({
      ...row, sourceKey: row.path.slice(session.path.length) + (row.pluginId ? `:${row.pluginId}` : ''),
    }));
  }

  async function deviceMeters(raw) {
    const devices = await getChildren(raw, '/devices');
    return (await batch(devices, 4, async (device) => {
      const [deviceData, inputs, outputs, meterPaths] = await Promise.all([
        getProps(raw, device, ['online']),
        getChildren(raw, `${device}/inputs`),
        getChildren(raw, `${device}/outputs`),
        getChildren(raw, `${device}/meters`),
      ]);
      if (deviceData.online === false) return [];
      const endpoints = [...inputs.map((path) => [path, 'input']), ...outputs.map((path) => [path, 'output'])];
      const inputOutput = await batch(endpoints, 10, async ([path, tip]) => {
        const [p, meters] = await Promise.all([
          getProps(raw, path, ['name', 'enabled', 'IOType', 'device_name']),
          getChildren(raw, `${path}/meters`),
        ]);
        if (p.enabled === false) return [];
        return meters.map((path) => deviceEndpoint(path, tip, p));
      });
      return [...inputOutput.flat(), ...meterPaths.filter((path) => !deviceHealthMeter(path)).map((path) => ({
        channelName: 'Audio device', path, tip: 'device',
        stage: label(leaf(path)), sourceKey: path,
      }))];
    })).flat();
  }

  async function discoverMeters(luna, session) {
    const raw = luna.raw;
    const tracks = session.tracks.items.map((track) => [track, true]);
    const buses = session.buses.items.map((bus) => [bus, false]);
    const pluginNames = new Map();
    const [channels, devices] = await Promise.all([
      batch([...tracks, ...buses], 4, ([channel, isTrack]) => channelMeters(raw, session, channel, isTrack, pluginNames)),
      deviceMeters(raw),
    ]);
    const candidates = [...channels.flat(), ...devices];
    const measured = await batch(candidates, 32, async (row) => {
      const p = await getProps(raw, row.path, ['clip', 'num_streams', 'enabled', 'name', 'description', 'units']);
      if (!Object.hasOwn(p, 'clip')) return undefined;
      if (devicePath(row.path) && (/^percent$/i.test(p.units ?? '')
          || (row.tip === 'device' && !/^(?:level|dbfs|dbtp|amplitude)$/i.test(p.units ?? '')))) return undefined;
      const assignments = row.routePath && p.enabled !== false
        ? (await getProps(raw, row.routePath, ['assignments'])).assignments : undefined;
      const route = Array.isArray(assignments)
        ? [...new Set(assignments.filter((item) => item?.value && item.name && !item.connection_error)
          .map((item) => item.name))].join(', ') : '';
      return { ...row, route, flags: p.clip, streams: p.num_streams, enabled: p.enabled !== false,
        detail: p.description || p.name || '' };
    });
    return measured.filter(Boolean);
  }

  class MeterScan {
    constructor(luna, session, onFinding, observer = {}) {
      this.luna = luna;
      this.session = session;
      this.onFinding = onFinding;
      this.observer = observer;
      this.flags = new ClipFlags();
      this.releases = [];
      this.meters = new Map();
      this.pass = 0;
      this.lastTick = undefined;
      this.wasPlaying = false;
    }

    transportEvent(location) {
      const t = this.session.transport;
      if (location?.playing === false || (location?.playing !== true && !t.playing.value)) {
        this.wasPlaying = false;
        return;
      }
      const tick = location?.tick;
      if (!Number.isSafeInteger(tick) || (this.wasPlaying && tick === this.lastTick)) return;
      const seconds = this.session.musical.timeline.seconds(tick);
      if (!this.wasPlaying || tick < this.lastTick || seconds - this.lastSeconds > 0.33) this.pass += 1;
      this.wasPlaying = true;
      this.lastTick = tick;
      this.lastSeconds = seconds;
      this.observer.position?.(this.pass, seconds);
    }

    async start() {
      if (this.running) return;
      this.running = true;
      const t = this.session.transport;
      this.releases.push(t.playing.onChange(() => { if (!t.playing.value) this.wasPlaying = false; }));
      const queueRefresh = () => {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = setTimeout(() => this.refresh().catch((error) => this.observer.error?.(error)), 240);
      };
      this.releases.push(this.session.tracks.onChange(queueRefresh), this.session.buses.onChange(queueRefresh));
      const changed = /\/effects\/[^/]+\/plugin_id$|\/(?:tracks|buses)\/[^/]+\/name$|\/outputs\/[^/]+\/assignments$/;
      this.releases.push(this.luna.raw.subscribe(this.session.path, ({ path, operation, data }) => {
        if (path === `${this.session.path}/play_start` && t.playing.value) this.wasPlaying = false;
        if (path === `${this.session.path}/location`) this.transportEvent(data);
        if (path === `${this.session.path}/playing` && data === false) this.wasPlaying = false;
        if (changed.test(path) || (operation && /\/(?:meters|outputs)\//.test(path))) queueRefresh();
      }, { recursive: true }));
      this.transportEvent(t.location.value);
      return this.refresh();
    }

    async refresh() {
      const refresh = this.refreshSerial = (this.refreshSerial ?? 0) + 1;
      const discovered = await discoverMeters(this.luna, this.session);
      const targets = this.observer.sourceKey ? discovered.filter(meter => meter.sourceKey === this.observer.sourceKey) : discovered;
      if (!this.running || refresh !== this.refreshSerial) return;
      const present = new Set(targets.map((meter) => meter.sourceKey));
      for (const [key, watched] of this.meters) {
        if (present.has(key)) continue;
        watched.release();
        this.meters.delete(key);
        this.observer.unavailable?.(key);
      }
      for (const meter of targets) {
        const existing = this.meters.get(meter.sourceKey);
        if (existing) {
          existing.meter.channelName = meter.channelName;
          existing.meter.route = meter.route;
          continue;
        }
        this.flags.baseline(meter.sourceKey, meter.flags);
        const release = this.luna.raw.subscribe(meter.path, ({ path, data }) => this.read(meter, path, data));
        this.meters.set(meter.sourceKey, { meter, release });
      }
      const summary = { total: targets.length, active: targets.filter((m) => m.enabled).length,
        held: targets.filter((m) => Array.isArray(m.flags) && m.flags.some(Boolean)).length };
      this.observer.summary?.(summary, targets.filter((meter) => devicePath(meter.sourceKey)));
      return summary;
    }

    read(meter, path, data) {
      if (path === `${meter.path}/enabled`) {
        meter.enabled = data !== false;
        if (!meter.enabled) this.observer.unavailable?.(meter.sourceKey);
      }
      const isClip = path === `${meter.path}/clip` && Array.isArray(data);
      const isLevel = path === `${meter.path}/level` && Array.isArray(data);
      if (!isClip && (!isLevel || !this.observer.watches?.(meter.sourceKey))) return;
      const rising = isClip ? this.flags.update(meter.sourceKey, meter.flags = data) : [];
      if (!meter.enabled || !this.wasPlaying || !this.session.transport.playing.value) return;
      const seconds = this.lastSeconds;
      for (const stream of rising) {
        this.onFinding({
          kind: 'live', sourceKey: meter.sourceKey, tick: this.lastTick, seconds,
          stage: meter.stage, tip: meter.tip, channelName: meter.channelName, channelUid: meter.channelUid,
          slot: meter.slot, pluginId: meter.pluginId, pluginName: meter.pluginName,
          route: meter.route || undefined,
          stream, streamLabel: data.length === 1 && meter.side ? meter.side : streamLabel(stream, meter.streams || data.length),
        }, this);
      }
      this.observer.reading?.(meter, this.pass, seconds, isLevel ? data : undefined);
    }

    stop() {
      this.running = false;
      clearTimeout(this.refreshTimer);
      this.releases.splice(0).forEach((release) => release());
      for (const { release } of this.meters.values()) release();
      this.meters.clear();
    }
  }

  globalThis.OLMeters = { classifyInsert, savedDeviceFinding, discoverMeters, MeterScan };
})();
