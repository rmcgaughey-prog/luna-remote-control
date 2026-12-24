// Studio Setup shares User Prefs' application-wide library on every target.
// Only the selected profile is recalled; unsaved fields always keep their value.
class RemoteUserPrefs {
  constructor(options) {
    this.options = options;
    this.$ = id => document.getElementById(id);
    this.generation = 0;
    this.$('setup-panel').addEventListener('toggle', () => this.refreshIfOpen());
    this.$('setup-profile').addEventListener('change', () => {
      this.selectedId = this.$('setup-profile').value;
      this.outcomes = null;
      this.render();
    });
    this.$('setup-refresh').addEventListener('click', () => void this.refresh());
    this.$('setup-apply').addEventListener('click', () => this.recall());
    this.$('setup-new').addEventListener('click', () => this.startEditor(null, {}));
    this.$('setup-capture').addEventListener('click', () => void this.capture());
    this.$('setup-edit').addEventListener('click', () => {
      const profile = this.selected();
      if (profile) this.startEditor(profile, profile.values);
    });
    this.$('setup-cancel').addEventListener('click', () => this.closeEditor());
    this.$('setup-editor').addEventListener('submit', event => { event.preventDefault(); this.save(false); });
    this.$('setup-delete').addEventListener('click', () => {
      if (!this.editor?.original) return;
      if (this.$('setup-delete').textContent !== 'Confirm Delete') {
        this.$('setup-delete').textContent = 'Confirm Delete';
        this.formMessage('Delete this profile from the shared User Prefs library?');
        return;
      }
      this.save(true);
    });
    this.$('setup-editor').addEventListener('input', () => {
      this.$('setup-delete').textContent = 'Delete Profile';
      this.formMessage('');
      this.updateFieldCounts();
    });
    this.$('setup-details').addEventListener('toggle', () => this.renderDetails());
    this.clear();
  }
  get open() { return this.$('setup-panel').open; }
  selected() { return this.profiles.find(p => p.id === this.selectedId); }
  message(text = '', error = false) {
    const status = this.$('setup-status');
    status.textContent = text;
    status.classList.toggle('setup-error', error);
  }
  formMessage(text = '') { this.$('setup-form-message').textContent = text; }
  clear() {
    ++this.generation;
    this.scope?.dispose(); this.trackScope?.dispose(); this.preferenceWatch?.release();
    this.scope = this.trackScope = this.preferenceWatch = this.session = this.luna = this.store = null;
    this.profiles = []; this.selectedId = ''; this.editor = null; this.outcomes = null;
    this.loading = false; this.capturing = false;
    this.$('setup-panel').open = false;
    this.$('setup-editor').hidden = true;
    this.$('setup-library').hidden = false;
    this.$('setup-details').open = false;
    this.$('setup-fields').replaceChildren();
    this.message('Open a LUNA session to use saved profiles.');
    this.render();
  }
  bind(session, luna) {
    this.clear();
    this.session = session; this.luna = luna;
    const ticket = this.generation;
    this.scope = new Luna.Bindings();
    this.preferenceWatch = luna.preferences.watch();
    this.scope.on(session.context.settings, () => this.renderDetails());
    this.scope.on(luna.preferences.metronomeSounds, () => this.refreshSounds());
    for (const setting of ProfileLogic.settings) {
      if (setting.command || setting === ProfileLogic.trackTempo) continue;
      try { this.scope.on(ProfileLogic.propFor(luna, session, setting), () => this.renderDetails()); }
      catch { /* Host may not expose an optional preference. */ }
    }
    this.scope.on(session.tracks, () => this.watchTempoTracks());
    this.watchTempoTracks();
    void this.preferenceWatch.ready.then(() => {
      if (ticket === this.generation) this.renderDetails();
    }).catch(() => {});
    void this.refresh();
  }
  watchTempoTracks() {
    if (!this.session) return;
    this.trackScope?.dispose();
    const scope = this.trackScope = new Luna.Bindings();
    for (const track of ProfileLogic.tempoModeTracks(this.session)) scope.on(track.property('follows'), () => this.renderDetails());
    this.renderDetails();
  }
  async refreshSettings() {
    if (!this.session || !this.luna) return;
    const options = {children: false, commands: false, flatvalue: true};
    await Promise.allSettled([
      this.session.reload(options), this.session.context.reload(options), this.luna.preferences.reload(options), this.session.tracks.membersReady(),
    ]);
  }
  refreshIfOpen() {
    if (this.open && this.session && !this.editor && this.options.canChange()) void this.refresh();
  }
  async refresh() {
    if (!this.session || !this.options.connected() || this.loading || this.editor) return;
    const ticket = this.generation;
    this.loading = true;
    this.renderAvailability();
    this.message('Loading shared User Prefs profiles…');
    try {
      const store = this.store ?? await ProfileLogic.openProfileStore(this.luna);
      const profiles = (await store.read()) ?? [];
      if (ticket !== this.generation) return;
      this.store = store;
      this.setProfiles(profiles);
      this.outcomes = null;
      await this.refreshSettings();
      if (ticket !== this.generation) return;
      this.message(profiles.length ? 'Choose a profile and tap Apply.' : 'Create a profile or capture the current LUNA setup.');
    } catch (error) {
      if (ticket !== this.generation) return;
      this.store = null;
      this.message(`Shared profile library unavailable: ${error.message ?? error}. Retry Refresh.`, true);
    } finally {
      if (ticket === this.generation) { this.loading = false; this.render(); }
    }
  }
  setProfiles(profiles) {
    this.profiles = profiles;
    if (!this.selected()) { this.selectedId = profiles[0]?.id ?? ''; this.outcomes = null; }
  }
  render() {
    const select = this.$('setup-profile');
    const signature = JSON.stringify(this.profiles.map(p => [p.id, p.name]));
    if (select.dataset.signature !== signature) {
      select.replaceChildren(...(this.profiles.length ? this.profiles.map(p => new Option(p.name, p.id)) : [new Option('No saved profiles', '')]));
      select.dataset.signature = signature;
    }
    select.value = this.selectedId;
    this.$('setup-summary').textContent = this.selected()?.name ?? 'User Prefs';
    const fieldCount = this.selected() ? ProfileLogic.profileFields.filter(f => ProfileLogic.fieldValue(f, this.selected().values) !== undefined).length : 0;
    this.$('setup-count').textContent = fieldCount ? `${fieldCount} saved setting${fieldCount === 1 ? '' : 's'}` : '';
    this.renderAvailability();
    this.renderDetails();
  }
  renderAvailability() {
    const online = !!this.session && this.options.connected();
    const usable = online && !!this.store && !this.loading && !this.capturing;
    const idle = usable && this.options.idle();
    const edit = !!this.editor;
    const selected = !!this.selected();
    this.$('setup-profile').disabled = !usable || edit || !selected || !this.options.canChange();
    this.$('setup-refresh').disabled = !online || this.loading || this.capturing || edit || !this.options.canChange();
    const blocker = online ? ProfileLogic.recallBlocker(this.luna, this.session) : null;
    this.$('setup-apply').disabled = !idle || !selected || edit || !!blocker;
    this.$('setup-apply').title = blocker ?? 'Recall the selected User Prefs profile';
    this.$('setup-new').disabled = !idle || edit;
    this.$('setup-capture').disabled = !idle || edit;
    this.$('setup-edit').disabled = !idle || !selected || edit;
    for (const control of this.$('setup-editor').elements) {
      if (control.dataset.unavailable === 'true') control.disabled = true;
      else control.disabled = !idle;
    }
    this.$('setup-cancel').disabled = !online || !this.options.canChange();
  }
  current(field) {
    if (!this.session || !this.luna) return undefined;
    try { return ProfileLogic.currentFieldValue(field, this.luna, this.session); }
    catch { return undefined; }
  }
  renderDetails() {
    const root = this.$('setup-detail-rows');
    if (!this.open || !this.$('setup-details').open || this.editor) return;
    const profile = this.selected();
    root.replaceChildren();
    if (!profile) return;
    for (const field of ProfileLogic.profileFields) {
      const value = ProfileLogic.fieldValue(field, profile.values);
      if (value === undefined) continue;
      const row = document.createElement('tr');
      const label = document.createElement('th'); label.scope = 'row'; label.textContent = field.label;
      const saved = document.createElement('td'); saved.textContent = ProfileLogic.labelFor(field, value);
      const current = document.createElement('td');
      const issue = this.outcomes?.id === profile.id && this.outcomes.issues.find(item => ProfileLogic.fieldContains(field, item.setting));
      if (issue) {
        current.textContent = issue.message;
        current.className = 'setup-error';
      } else {
        const live = this.current(field);
        current.textContent = ProfileLogic.labelFor(field, live);
        current.classList.toggle('setup-match', live !== undefined && ProfileLogic.fieldMatches(field, value, live));
      }
      row.append(label, saved, current); root.append(row);
    }
  }
  recall() {
    const profile = this.selected();
    if (!profile || !this.store || !this.options.idle() || this.editor) return;
    if (this.options.fullShapeClick() && ('clickPlay' in profile.values || 'clickRecord' in profile.values)) {
      this.message('Choose LUNA Click or LUNA + Shape before recalling click playback or recording flags.', true);
      return;
    }
    const ticket = this.generation, store = this.store, client = this.luna;
    this.options.action(async (session, valid) => {
      const latest = (await store.read()) ?? [];
      const current = latest.find(item => item.id === profile.id);
      if (ticket !== this.generation || !valid()) return;
      this.setProfiles(latest); this.outcomes = null;
      if (!ProfileLogic.sameProfile(current, profile)) {
        this.render();
        this.message('This profile changed on another device. Review the current library before applying.', true);
        throw Error('Profile changed; review before applying.');
      }
      if (this.options.fullShapeClick() && ('clickPlay' in current.values || 'clickRecord' in current.values)) throw Error('Switch out of All Shape before recalling click playback flags.');
      this.message(`Applying ${profile.name}…`);
      const touchesClick = 'clickPlay' in current.values || 'clickRecord' in current.values;
      const result = await ProfileLogic.applyProfile(client, session, current, () => valid() && ticket === this.generation && (!touchesClick || !this.options.fullShapeClick()));
      if (ticket !== this.generation) return;
      const fields = ProfileLogic.profileFields.filter(field => ProfileLogic.fieldValue(field, current.values) !== undefined);
      const failures = fields.filter(field => result.issues.some(issue => ProfileLogic.fieldContains(field, issue.setting)));
      this.outcomes = {...result, id: profile.id};
      const count = fields.length - failures.length;
      const summary = `Applied ${count} of ${fields.length} settings · ${profile.name}`;
      this.message(failures.length ? `${summary}. Check Saved Settings for details.` : summary, failures.length > 0);
      if (failures.length) this.$('setup-details').open = true;
      this.render();
      if (failures.length) throw Error(summary);
    }, 'Recall profile');
  }
  async capture() {
    if (!this.store || !this.options.idle() || this.editor) return;
    const ticket = this.generation;
    this.capturing = true; this.renderAvailability();
    await this.refreshSettings();
    if (ticket !== this.generation) return;
    this.capturing = false; this.renderAvailability();
    if (!this.options.idle()) return;
    const values = ProfileLogic.captureValues(this.luna, this.session);
    if (this.options.fullShapeClick()) { delete values.clickPlay; delete values.clickRecord; }
    this.startEditor(null, values);
    const count = ProfileLogic.profileFields.filter(field => ProfileLogic.fieldValue(field, values) !== undefined).length;
    this.formMessage(`Captured ${count} available settings. Change any to Keep current before saving.`);
  }
  startEditor(original, values) {
    if (!this.store || !this.options.idle() || this.editor) return;
    this.editor = {original, values};
    this.$('setup-editor-title').textContent = original ? 'Edit Profile' : 'New Profile';
    this.$('setup-name').value = original?.name ?? '';
    this.$('setup-delete').hidden = !original;
    this.$('setup-delete').textContent = 'Delete Profile';
    this.formMessage('');
    this.buildFields(values);
    this.$('setup-editor').hidden = false;
    this.$('setup-library').hidden = true;
    this.renderAvailability();
    this.$('setup-name').focus();
  }
  closeEditor() {
    if (!this.editor) return;
    this.editor = null;
    this.$('setup-editor').hidden = true;
    this.$('setup-library').hidden = false;
    this.render();
  }
  buildFields(values) {
    const root = this.$('setup-fields');
    const groups = ProfileLogic.groups.map(group => {
      const box = document.createElement('details'); box.className = 'setup-group';
      box.open = group === 'Transport' || group === 'Recording';
      const summary = document.createElement('summary'); summary.textContent = group;
      const count = document.createElement('span'); count.className = 'setup-group-count'; summary.append(count);
      box.append(summary);
      for (const field of ProfileLogic.profileFields.filter(f => f.group === group)) {
        const label = document.createElement('label'); label.className = 'setup-field';
        const caption = document.createElement('span'); caption.textContent = field.label;
        if (field.target === 'preferences') {
          const scope = document.createElement('small'); scope.textContent = 'LUNA-wide'; caption.append(scope);
        }
        const saved = ProfileLogic.fieldValue(field, values);
        const live = this.current(field);
        const control = document.createElement(field.type === 'duration' ? 'input' : 'select');
        control.id = `setup-field-${field.id}`;
        control.setAttribute('aria-label', field.label);
        if (field.type === 'duration') {
          control.type = 'text'; control.inputMode = 'text'; control.placeholder = 'Keep current';
          control.title = 'Bars or bars | beats | ticks'; control.value = saved?.replaceAll(',', ' | ') ?? '';
        } else {
          control.append(new Option(field.keepLabel ?? 'Keep current', ''));
          for (const [value, text] of ProfileLogic.fieldChoices(field, saved) ?? []) control.append(new Option(text, JSON.stringify(value)));
          if (field.type === 'sound' && saved !== undefined) control.append(new Option(saved, JSON.stringify(saved)));
          if (saved !== undefined) control.value = JSON.stringify(saved);
        }
        if (live === undefined && saved === undefined && field.type !== 'sound') {
          control.dataset.unavailable = 'true';
          const unavailable = document.createElement('small'); unavailable.textContent = 'Unavailable in current LUNA session'; caption.append(unavailable);
        }
        control.dataset.profileField = field.id;
        label.append(caption, control); box.append(label);
      }
      return box;
    });
    root.replaceChildren(...groups);
    this.refreshSounds(); this.updateFieldCounts();
  }
  refreshSounds() {
    if (!this.editor) return;
    const control = this.$('setup-field-clickSound');
    if (!control) return;
    const current = control.value;
    const sounds = this.luna?.preferences.metronomeSounds.value;
    const names = new Set(Array.isArray(sounds) ? sounds.filter(name => typeof name === 'string') : []);
    if (current) names.add(JSON.parse(current));
    control.replaceChildren(new Option(names.size ? 'Keep current' : 'Sound list unavailable', ''));
    for (const sound of names) control.append(new Option(sound, JSON.stringify(sound)));
    control.value = current;
    control.dataset.unavailable = String(!names.size);
    this.renderAvailability();
  }
  updateFieldCounts() {
    for (const box of this.$('setup-fields').querySelectorAll('.setup-group')) {
      const selected = [...box.querySelectorAll('[data-profile-field]')].filter(control => control.value.trim()).length;
      box.querySelector('.setup-group-count').textContent = `${selected} selected`;
    }
  }
  editorValues() {
    const values = {};
    for (const field of ProfileLogic.profileFields) {
      const control = this.$(`setup-field-${field.id}`);
      const text = control.value.trim();
      if (!text) continue;
      const value = field.type === 'duration' ? ProfileLogic.duration(text) : JSON.parse(text);
      const next = ProfileLogic.fieldValues(field, value);
      if (!next || !ProfileLogic.settings.filter(setting => Object.hasOwn(next, setting.id)).every(setting => ProfileLogic.validValue(setting, next[setting.id]))) {
        throw Error(`Enter a valid value for ${field.label}.`);
      }
      Object.assign(values, next);
    }
    return values;
  }
  save(remove) {
    if (!this.editor || !this.store || !this.options.idle()) return;
    const original = this.editor.original;
    if (remove && !original) return;
    const name = this.$('setup-name').value.trim();
    let profile;
    if (!remove) {
      try {
        const id = original?.id ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
        profile = {id, name, values: this.editorValues()};
        if (!ProfileLogic.validProfile(profile)) throw Error('Enter a name and choose at least one valid setting.');
      } catch (error) { this.formMessage(error.message); return; }
    }
    const store = this.store, ticket = this.generation;
    this.options.action(async (session, valid) => {
      try {
        const existing = (await store.read()) ?? [];
        if (original && !ProfileLogic.sameProfile(existing.find(p => p.id === original.id), original)) {
          throw Error('This profile changed or was deleted on another device. Cancel, refresh and edit it again.');
        }
        if (!remove && existing.some(p => p.id !== profile.id && p.name.toLowerCase() === name.toLowerCase())) throw Error('A profile with that name already exists.');
        const next = remove ? existing.filter(p => p.id !== original.id) : original ? existing.map(p => p.id === original.id ? profile : p) : [...existing, profile];
        if (ticket !== this.generation || !valid()) throw Error('Profile save cancelled.');
        await store.write(next, existing, () => ticket === this.generation && valid());
        if (ticket !== this.generation) return;
        this.setProfiles(next);
        if (!remove) this.selectedId = profile.id;
        this.outcomes = null;
        this.closeEditor();
        this.message(remove ? 'Profile deleted.' : `Saved ${profile.name} in User Prefs.`);
      } catch (error) {
        if (ticket === this.generation) this.formMessage(error.message ?? String(error));
        throw error;
      }
    }, remove ? 'Delete profile' : 'Save profile');
  }
}
