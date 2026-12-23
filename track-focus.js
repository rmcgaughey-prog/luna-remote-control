// Track Focus reuses Track Show/Hide's channel classification, hidden_tracks path,
// and shared session preset schema. Remote-only filtering never writes the host.
(() => {
  const PRESET_CONTEXT = 'com.track_show_hide.presets';
  const SYSTEM_TRACKS = new Set(['click', 'count_in']);
  const isBus = channel => channel && 'busType' in channel;
  const kindOf = channel => {
    if (isBus(channel)) return channel.isFolder ? 'folder' : 'bus';
    const type = channel.trackType?.value;
    if (type === 'midi_matrix') return 'midi';
    if (type === 'multi_output') return 'instrument';
    return type ?? 'audio';
  };
  const managed = channel => isBus(channel) ? channel.busType.value === 'aux' : !SYSTEM_TRACKS.has(channel.trackType.value ?? '');
  const channels = session => session.channelsInOrder.filter(managed);
  const presentIds = (session, ids) => {
    const available = new Set(channels(session).map(channel => channel.id));
    return [...new Set(ids)].filter(id => available.has(id));
  };
  const sameIds = (left, right) => left.length === right.length && left.every(id => right.includes(id));
  const stockKinds = [
    ['audio', 'Audio'], ['instrument', 'Instrument'], ['midi', 'MIDI'], ['bus', 'Buses'], ['folder', 'Folders'],
  ];
  const nameGroups = [
    ['drums', 'Drums / percussion', /\b(drums?|kick|snare|toms?|hats?|hi[ -]?hat|oh|overheads?|cymbals?|perc(?:ussion)?|rooms?)\b/i],
    ['vocals', 'Vocals', /\b(vox|vocals?|voices?|bgv|bvox|choir|harmon(?:y|ies))\b/i],
    ['guitars', 'Guitars', /\b(guitars?|gtrs?|acoustic|electric|strat|tele)\b/i],
    ['bass', 'Bass', /\bbass\b/i],
    ['keys', 'Keys / synths', /\b(keys?|piano|synths?|organ|rhodes|wurli|clav)\b/i],
  ];
  const nameText = channel => String(channel.name.value ?? '').replace(/[_-]/g, ' ').replace(/([a-zA-Z])([0-9])/g, '$1 $2');
  function stockPresets(session) {
    const list = channels(session);
    const kinds = stockKinds.map(([kind, name]) => ({id: `stock:${kind}`, name, ids: list.filter(ch => kindOf(ch) === kind).map(ch => ch.id)}));
    const groups = nameGroups.map(([id, name, pattern]) => ({id: `name:${id}`, name: `${name} (by name)`, ids: list.filter(ch => pattern.test(nameText(ch))).map(ch => ch.id)}));
    return [...kinds, ...groups].filter(preset => preset.ids.length);
  }

  class HiddenTracks {
    constructor(luna, session, changed) {
      this.luna = luna;
      this.session = session;
      this.unsubscribe = session.context.hiddenTracks.onChange(changed);
    }
    get available() { return Array.isArray(this.session.context.hiddenTracks.value); }
    get ids() { return this.available ? this.session.context.hiddenTracks.value : []; }
    isHidden(id) { return this.ids.includes(id); }
    async refresh() {
      await this.session.context.reload({children: false, commands: false, flatvalue: true});
      if (!this.available) throw Error('LUNA did not report track visibility. Remote-only Track View is still available.');
    }
    async change(transform, valid = () => true) {
      // Refresh before the read-modify-write so another device's last edit is heard.
      await this.refresh();
      if (!valid()) throw Error('Track visibility change cancelled.');
      const next = [...new Set(transform(this.ids))];
      if (sameIds(next, this.ids)) return;
      await this.luna.raw.set(`/sessions/${this.session.id}/contexts/main/hidden_tracks`, next);
      // LUNA does not echo our own raw write. Confirm a fresh read instead of
      // keeping a speculative local list that can disagree with another device.
      await this.refresh();
      if (!sameIds(next, this.ids)) {
        await Luna.settle(() => sameIds(next, this.ids), 'confirm track visibility', {refresh: () => this.refresh()});
      }
    }
    async showOnly(ids, valid) {
      await this.change(current => {
        const listed = channels(this.session).map(ch => ch.id);
        const available = new Set(listed);
        const keep = new Set(presentIds(this.session, ids));
        if (ids.length && !keep.size) throw Error('No channels from this view remain in the session.');
        return [...current.filter(id => !available.has(id)), ...listed.filter(id => !keep.has(id))];
      }, valid);
    }
    async setChannel(id, hide, valid) {
      await this.change(current => {
        if (!presentIds(this.session, [id]).length) throw Error('This channel is no longer in the session.');
        return hide ? [...current, id] : current.filter(value => value !== id);
      }, valid);
    }
    dispose() { this.unsubscribe(); }
  }

  // Compatible with the standalone Track Show/Hide store (one record per preset,
  // name/channels fields and optional key). Existing key assignments remain intact.
  class PresetStore {
    constructor(session) { this.store = session.storage.context(PRESET_CONTEXT); }
    async load() { await this.store.reload({levels: 2, commands: false, flatvalue: true}); }
    list() {
      return (this.store.records.value ?? []).map(id => ({
        id, name: this.store.value(id, 'name').value,
        ids: this.store.value(id, 'channels').value,
      })).filter(p => typeof p.name === 'string' && Array.isArray(p.ids))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'}));
    }
    onChange(fn) {
      let inner = [];
      const rebind = () => {
        inner.forEach(off => off());
        inner = [];
        for (const id of this.store.records.value ?? []) {
          inner.push(this.store.value(id, 'name').onChange(fn), this.store.value(id, 'channels').onChange(fn));
        }
      };
      let active = true;
      const outer = this.store.records.onChange(() => {
        rebind();
        fn();
        // A new record push can precede subscription to its first field.
        void this.load().then(() => { if (active) { rebind(); fn(); } }).catch(() => {});
      });
      rebind();
      return () => { active = false; outer(); inner.forEach(off => off()); };
    }
    async save(name, ids) {
      const clean = name.trim();
      if (!clean || !ids.length) throw Error('Choose at least one channel and enter a preset name.');
      await this.load();
      if (this.list().some(p => p.name.trim().toLowerCase() === clean.toLowerCase())) throw Error('That name already exists. Choose it in Track View and use Update Preset.');
      const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      // Add channels first, then name; incomplete records are never shown.
      await this.store.add(id, 'channels', [...ids]);
      try { await this.store.add(id, 'name', clean); }
      catch (error) { await this.store.remove(id).catch(() => {}); throw error; }
      return id;
    }
    async update(id, ids) {
      if (!ids.length) throw Error('Choose at least one channel.');
      await this.load();
      if (!this.list().some(p => p.id === id)) throw Error('This preset was removed on another device.');
      await this.store.set(id, 'channels', [...ids]);
    }
  }

  class TrackFocusState {
    constructor(session, hidden, presets) {
      this.session = session;
      this.hidden = hidden;
      this.presets = presets;
      this.mode = 'all';
      this.custom = [];
      this.members = null;
      this.listed = new Set();
      this.refresh();
    }
    options() {
      return [{id: 'all', name: 'All Tracks'}, {id: 'host', name: 'Follow LUNA visibility'},
        ...stockPresets(this.session), ...this.presets.list().map(p => ({...p, id: `saved:${p.id}`, name: p.name, saved: true})),
        ...(this.custom.length || this.mode === 'custom' ? [{id: 'custom', name: 'Custom selection', ids: this.custom}] : [])];
    }
    refresh() {
      const listed = channels(this.session).map(ch => ch.id);
      this.listed = new Set(listed);
      const options = this.options();
      const choice = options.find(option => option.id === this.mode);
      // Keep an empty view when its tracks were deleted; never silently apply
      // an empty stale preset to LUNA. Removed presets return to All Tracks.
      if (!choice && this.mode.startsWith('saved:')) this.mode = 'all';
      if (this.mode === 'all') this.members = null;
      else if (this.mode === 'host') this.members = new Set(listed.filter(id => !this.hidden.isHidden(id)));
      else this.members = new Set(presentIds(this.session, choice?.ids ?? []));
    }
    select(mode) { this.mode = mode; this.refresh(); }
    selectCustom(ids) { this.custom = presentIds(this.session, ids); this.select('custom'); }
    ids() { return [...(this.members ?? this.listed)]; }
    allows(channel, keepArmed = false) {
      if (keepArmed && channel.recordEnabled?.value === true) return true;
      return this.members === null || !managed(channel) || this.members.has(channel.id);
    }
  }
  globalThis.TrackFocusLogic = {HiddenTracks, PresetStore, TrackFocusState, channels, kindOf, presentIds, sameIds, PRESET_CONTEXT};
})();
