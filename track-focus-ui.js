// One shared, collapsible Track View serves Tracks, Mixer and Edit.
class RemoteTrackFocus {
  constructor(options) {
    this.options = options;
    this.$ = id => document.getElementById(id);
    this.generation = 0;
    this.$('focus-view').addEventListener('change', () => this.choose(this.$('focus-view').value));
    this.$('focus-apply-host').addEventListener('click', () => {
      if (!this.state || this.state.mode === 'host' || !this.state.ids().length) return;
      const ids = this.state.ids();
      this.hostAction((hidden, valid) => hidden.showOnly(ids, valid), 'Apply Track View in LUNA');
    });
    this.$('focus-show-host').addEventListener('click', () => this.hostAction(
      (hidden, valid) => hidden.showOnly(TrackFocusLogic.channels(this.session).map(ch => ch.id), valid), 'Show all tracks in LUNA'));
    this.$('focus-select-luna').addEventListener('click', () => {
      if (this.hidden?.available) this.setDraft(TrackFocusLogic.channels(this.session).filter(ch => !this.hidden.isHidden(ch.id)).map(ch => ch.id));
    });
    this.$('focus-select-all').addEventListener('click', () => this.setDraft(TrackFocusLogic.channels(this.session).map(ch => ch.id)));
    this.$('focus-clear-selection').addEventListener('click', () => this.setDraft([]));
    this.$('focus-use-selection').addEventListener('click', () => {
      if (!this.state || !this.draft.size) return;
      this.state.selectCustom([...this.draft]);
      this.dirty = false;
      this.changed(true);
    });
    this.$('focus-save-form').addEventListener('submit', event => { event.preventDefault(); this.savePreset(false); });
    this.$('focus-update-preset').addEventListener('click', () => this.savePreset(true));
    this.$('focus-preset-name').addEventListener('input', () => this.renderAvailability());
    this.$('focus-channel-list-wrap').addEventListener('toggle', () => {
      if (this.$('focus-channel-list-wrap').open) this.renderRows();
    });
    this.clear();
  }
  allows(channel, keepArmed = false) { return this.state?.allows(channel, keepArmed) ?? true; }
  setView(view) { this.$('track-focus-panel').hidden = !['tracks', 'mixer', 'timeline'].includes(view); }
  clear() {
    ++this.generation;
    this.scope?.dispose(); this.channelScope?.dispose(); this.hidden?.dispose(); this.presetOff?.();
    this.scope = this.channelScope = this.hidden = this.presets = this.presetOff = this.state = this.session = null;
    this.storeReady = false;
    this.draft = new Set(); this.dirty = false; this.hostButtons = [];
    this.$('focus-view').replaceChildren(new Option('All Tracks', 'all'));
    delete this.$('focus-view').dataset.signature;
    this.$('focus-summary').textContent = 'All Tracks';
    this.$('focus-status').textContent = 'Open a LUNA session.';
    this.$('focus-preset-status').textContent = '';
    this.$('focus-preset-name').value = '';
    this.$('focus-channel-list').replaceChildren();
    this.$('focus-channel-list-wrap').open = false;
    this.$('track-focus').open = false;
    this.renderAvailability();
  }
  bind(session, luna) {
    this.clear();
    const ticket = this.generation;
    this.session = session;
    this.hidden = new TrackFocusLogic.HiddenTracks(luna, session, () => this.changed());
    this.presets = new TrackFocusLogic.PresetStore(session);
    this.state = new TrackFocusLogic.TrackFocusState(session, this.hidden, this.presets);
    this.scope = new Luna.Bindings();
    this.scope.on(session.tracks, () => this.watchChannels());
    this.scope.on(session.buses, () => this.watchChannels());
    this.watchChannels();
    void this.presets.load().then(() => {
      if (ticket !== this.generation) return;
      this.storeReady = true;
      this.presetOff = this.presets.onChange(() => this.changed());
      this.changed();
    }).catch(error => {
      if (ticket !== this.generation) return;
      this.$('focus-preset-status').textContent = `Preset storage unavailable: ${error.message ?? error}`;
      this.renderAvailability();
    });
  }
  watchChannels() {
    if (!this.session) return;
    this.channelScope?.dispose();
    const scope = this.channelScope = new Luna.Bindings();
    for (const ch of this.session.channelsInOrder) {
      for (const prop of [ch.name, ch.order, ch.trackType, ch.busType, ch.folderMode].filter(Boolean)) scope.on(prop, () => this.changed(true));
      if (ch.recordEnabled) scope.on(ch.recordEnabled, () => {
        if (this.$('focus-channel-list-wrap').open) this.renderRows();
      });
    }
    this.changed(true);
  }
  choose(mode) {
    if (!this.state) return;
    this.state.select(mode);
    this.dirty = false;
    this.changed(true);
  }
  changed(force = false) {
    if (!this.state) return;
    const before = this.state.ids();
    this.state.refresh();
    const ids = this.state.ids();
    this.draft = new Set(this.dirty ? TrackFocusLogic.presentIds(this.session, [...this.draft]) : ids);
    this.render();
    if (force || !TrackFocusLogic.sameIds(before, ids)) this.options.changed();
  }
  setDraft(ids) {
    if (!this.state) return;
    this.draft = new Set(TrackFocusLogic.presentIds(this.session, ids));
    this.dirty = true;
    this.renderRows();
    this.renderAvailability();
  }
  render() {
    if (!this.state) return;
    const select = this.$('focus-view');
    const options = this.state.options();
    if (!options.some(p => p.id === this.state.mode)) options.push({id: this.state.mode, name: 'No matching channels'});
    const signature = JSON.stringify(options.map(p => [p.id, p.name]));
    if (select.dataset.signature !== signature) {
      select.replaceChildren(...options.map(p => new Option(p.name, p.id)));
      select.dataset.signature = signature;
    }
    select.value = this.state.mode;
    const host = [...select.options].find(option => option.value === 'host');
    if (host) host.disabled = !this.hidden.available;
    const all = TrackFocusLogic.channels(this.session);
    const shown = all.filter(ch => !this.hidden.isHidden(ch.id)).length;
    this.$('focus-summary').textContent = options.find(p => p.id === this.state.mode)?.name ?? 'Track View';
    const hostText = this.hidden.available ? `${shown} of ${all.length} shown in LUNA` : 'LUNA visibility unavailable';
    this.$('focus-status').textContent = `${this.state.ids().length} of ${all.length} in remote view · ${hostText}`;
    if (this.$('focus-channel-list-wrap').open) this.renderRows();
    this.renderAvailability();
  }
  renderRows() {
    const list = this.$('focus-channel-list');
    const oldTop = list.scrollTop;
    this.hostButtons = [];
    if (!this.state) { list.replaceChildren(); return; }
    const items = TrackFocusLogic.channels(this.session).map(ch => {
      const row = document.createElement('div'); row.className = 'focus-channel';
      const label = document.createElement('label');
      const check = document.createElement('input'); check.type = 'checkbox'; check.checked = this.draft.has(ch.id);
      const name = ch.name.value ?? ch.id;
      check.setAttribute('aria-label', `Include ${name} in custom view`);
      const detail = document.createElement('span'); detail.className = 'focus-channel-name';
      detail.textContent = `${name} · ${TrackFocusLogic.kindOf(ch)}${ch.recordEnabled?.value === true ? ' · ARMED' : ''}`;
      label.append(check, detail);
      check.addEventListener('change', () => {
        if (check.checked) this.draft.add(ch.id); else this.draft.delete(ch.id);
        this.dirty = true;
        this.renderAvailability();
      });
      const toggle = document.createElement('button'); toggle.type = 'button';
      const shown = !this.hidden.isHidden(ch.id);
      toggle.textContent = shown ? 'Hide' : 'Show';
      toggle.setAttribute('aria-label', `${shown ? 'Hide' : 'Show'} ${name} in LUNA`);
      toggle.title = 'Change visibility in LUNA Timeline and Mixer';
      toggle.addEventListener('click', () => this.hostAction((hidden, valid) => hidden.setChannel(ch.id, shown, valid), `${shown ? 'Hide' : 'Show'} ${name} in LUNA`));
      this.hostButtons.push(toggle); row.append(label, toggle);
      return row;
    });
    list.replaceChildren(...items); list.scrollTop = oldTop;
    this.renderAvailability();
  }
  renderAvailability() {
    const online = !!this.state && this.options.connected();
    const idle = online && this.options.idle();
    const host = idle && this.hidden.available;
    this.$('focus-view').disabled = !online;
    this.$('focus-apply-host').disabled = !host || this.state.mode === 'host' || !this.state.ids().length;
    this.$('focus-show-host').disabled = !host;
    this.$('focus-select-luna').disabled = !online || !this.hidden.available;
    this.$('focus-select-all').disabled = !online;
    this.$('focus-clear-selection').disabled = !online;
    this.$('focus-use-selection').disabled = !online || !this.draft.size;
    this.$('focus-save-preset').disabled = !idle || !this.storeReady || !this.draft.size || !this.$('focus-preset-name').value.trim();
    this.$('focus-update-preset').disabled = !idle || !this.storeReady || !this.draft.size || !this.state?.mode.startsWith('saved:');
    this.$('focus-draft-count').textContent = `${this.draft.size} selected`;
    for (const button of this.hostButtons) button.disabled = !host;
  }
  hostAction(fn, label) {
    if (!this.state || !this.options.idle() || !this.hidden.available) return;
    const hidden = this.hidden, session = this.session;
    this.options.action(async (s, valid) => {
      const t = s.transport;
      const stillIdle = () => valid() && this.session === session && t.playing.value === false && t.recordEnabled.value !== true && t.countingIn.value !== true && t.punchedIn.value !== true;
      if (s !== session || !stillIdle()) throw Error('Stop transport before changing LUNA track visibility.');
      try { await fn(hidden, stillIdle); }
      finally { if (this.session === session) this.changed(); }
    }, label);
  }
  savePreset(update) {
    if (!this.state || !this.storeReady || !this.options.idle()) return;
    const state = this.state, presets = this.presets;
    const name = this.$('focus-preset-name').value;
    const ids = TrackFocusLogic.presentIds(this.session, [...this.draft]);
    if (update && !state.mode.startsWith('saved:')) return;
    this.options.action(async () => {
      const id = update ? state.mode.slice('saved:'.length) : await presets.save(name, ids);
      if (update) await presets.update(id, ids);
      if (this.state !== state) return;
      this.$('focus-preset-name').value = '';
      this.choose(`saved:${id}`);
      this.$('focus-preset-status').textContent = update ? 'Updated shared preset.' : 'Saved with this LUNA session.';
    }, update ? 'Update Track View preset' : 'Save Track View preset');
  }
}
