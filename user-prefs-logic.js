/* global Luna */
// Adapted from User Prefs 0.1.11. Keep application-wide profile storage compatible.
// Remote recalls are guarded against transport changes and session cancellation.
'use strict';

const ProfileLogic = (() => {
  const preferenceContext = 'com.r-mcg.luna-profiles';
  const profileStoreVersion = 3;
  const onOff = [[false, 'Off'], [true, 'On']];
  const visibility = [[true, 'Show'], [false, 'Hide']];
  const options = {
    solo: [['latching', 'Latching'], ['exclusive', 'Exclusive']],
    tempo: [['ticks', 'Follow Tempo'], ['time', 'Don’t Follow Tempo']],
    midi: [[false, 'Replace'], [true, 'Merge']],
    grid: [
      ['bar', 'Bar'], ['beat', 'Beat'], ['1_1', 'Whole note'], ['1_2', 'Half note'], ['1_4', 'Quarter note'],
      ['1_8', 'Eighth note'], ['1_16', 'Sixteenth note'], ['1_32', 'Thirty-second note'],
      ['1_64', 'Sixty-fourth note'],
    ],
  };
  const sessionTempo = {
    id: 'sessionFollowTempo', label: 'Session Default for New Audio Tracks', group: 'Timeline',
    key: 'track_follows', values: options.tempo,
  };
  const trackTempo = {
    id: 'trackFollowTempo', label: 'Existing Audio Tracks', group: 'Timeline', key: 'follows',
    values: options.tempo, keepLabel: 'Keep each track’s setting',
  };
  const settings = [
    { id: 'looping', label: 'Loop Playback', group: 'Transport', key: 'looping', values: onOff, sdk: 'looping' },
    { id: 'playFromStop', label: 'Play From Stop Location', group: 'Transport', target: 'preferences', key: 'play_from_stop_location', values: onOff, sdk: 'playFromStopLocation' },
    { id: 'countIn', label: 'Count In', group: 'Recording', key: 'count_in_enabled', values: onOff, sdk: 'countInEnabled' },
    { id: 'preRoll', label: 'Pre-Roll', group: 'Recording', key: 'pre_roll_enabled', values: onOff, sdk: 'preRollEnabled' },
    { id: 'preRollLength', label: 'Pre-Roll Length', group: 'Recording', key: 'pre_roll', type: 'duration', sdk: 'preRoll' },
    { id: 'postRoll', label: 'Post-Roll', group: 'Recording', key: 'post_roll_enabled', values: onOff, sdk: 'postRollEnabled' },
    { id: 'postRollLength', label: 'Post-Roll Length', group: 'Recording', key: 'post_roll', type: 'duration', sdk: 'postRoll' },
    { id: 'consoleTracking', label: 'Console Tracking Mode', group: 'Recording', target: 'preferences', key: 'console_tracking_mode', values: onOff },
    { id: 'mergeMidi', label: 'MIDI Recording', group: 'Recording', key: 'merge_midi', values: options.midi, sdk: 'mergeMidi' },
    { id: 'clickPlay', label: 'Click During Playback', group: 'Click', key: 'click_during_play', values: onOff, sdk: 'clickDuringPlay' },
    { id: 'clickRecord', label: 'Click During Recording', group: 'Click', key: 'click_during_record', values: onOff, sdk: 'clickDuringRecord' },
    { id: 'clickCountIn', label: 'Click During Count In', group: 'Click', key: 'click_during_count_in', values: onOff, sdk: 'clickDuringCountIn' },
    { id: 'clickSound', label: 'Click Sound', group: 'Click', target: 'preferences', key: 'metronome_sound', type: 'sound', sdk: 'metronomeSound' },
    { id: 'soloMode', label: 'Solo Mode', group: 'Mixing', key: 'solo_mode', values: options.solo, sdk: 'soloMode' },
    sessionTempo,
    trackTempo,
    { id: 'grid', label: 'Grid Resolution', group: 'Timeline', target: 'context', key: 'grid', values: options.grid, sdk: 'grid' },
    { id: 'adaptiveGrid', label: 'Adaptive Grid', group: 'Timeline', target: 'context', key: 'grid_adaptive', values: onOff },
    { id: 'gridModifier', label: 'Grid Modifier', group: 'Timeline', target: 'context', key: 'grid_modifier',
      sdk: 'gridModifier', values: [['normal', 'Normal'], ['dotted', 'Dotted'], ['triplet', 'Triplet'], ['swing', 'Swing']] },
    { id: 'snap', label: 'Snap', group: 'Timeline', target: 'context', key: 'grid_enable', values: onOff, sdk: 'gridEnable' },
    { id: 'relativeSnap', label: 'Relative Snap', group: 'Timeline', target: 'context', key: 'relative_grid', values: onOff },
    { id: 'linkEditPlay', label: 'Link Edit/Play Selections', group: 'Timeline', target: 'context', key: 'link_edit_and_play', values: onOff, sdk: 'linkEditAndPlay' },
    ...[
      ['rulerLoop', 'Loop Ruler', 'loop_show', 'show_ruler_loop'],
      ['rulerMinSec', 'Min:Sec Ruler', 'min_sec_show', 'show_ruler_min_sec'],
      ['rulerSamples', 'Samples Ruler', 'samples_show', 'show_ruler_samples'],
      ['rulerClick', 'Click Ruler', 'click_show', 'show_ruler_click'],
      ['rulerTempo', 'Tempo Ruler', 'tempo_show', 'show_ruler_tempo'],
      ['rulerSignature', 'Signature Ruler', 'time_signature_show', 'show_ruler_signatures'],
      ['rulerKey', 'Key Ruler', 'key_signature_show', 'show_ruler_keys'],
      ['rulerMarkers', 'Markers Ruler', 'markers_show', 'show_ruler_markers'],
      ['showClipNames', 'Clip Names', 'clips_show.names', 'show_clip_names'],
      ['showClipQuantize', 'Clip Quantize', 'clips_show.quantize', 'show_clip_quantize'],
      ['showClipGains', 'Clip Gain Control', 'clips_show.gains', 'show_clip_gains'],
      ['showClipPitches', 'Clip Pitch Control', 'clips_show.pitches', 'show_clip_pitches'],
      ['showGridLines', 'Grid Lines', 'show_grid_lines', 'show_grid_lines'],
    ].map(([id, label, key, command]) => ({ id, label, group: 'Timeline Settings', key, command, values: visibility })),
  ];
  const groups = [...new Set(settings.map(setting => setting.group))];
  const gridResolution = {
    id: 'gridResolution',
    label: 'Grid Resolution',
    group: 'Timeline',
    values: [
      [{ adaptiveGrid: true }, 'Adaptive'],
      ...options.grid.map(([grid, label]) => [{ grid, adaptiveGrid: false }, label]),
    ],
  };
  const profileFields = settings.filter(setting => setting.id !== 'adaptiveGrid')
    .map(setting => setting.id === 'grid' ? gridResolution : setting);

  function gridValues(values) {
    const selection = {};
    if (values.grid !== undefined) selection.grid = values.grid;
    if (values.adaptiveGrid !== undefined) selection.adaptiveGrid = values.adaptiveGrid;
    return Object.keys(selection).length ? selection : undefined;
  }

  function fieldValue(field, values) {
    return field === gridResolution ? gridValues(values) : values[field.id];
  }

  function gridLabel(selection, legacy = false) {
    const { grid, adaptiveGrid } = selection;
    const division = options.grid.find(([value]) => value === grid)?.[1] ?? grid;
    if (adaptiveGrid === true) return legacy && division ? 'Adaptive (saved division: ' + division + ')' : 'Adaptive';
    if (division) return legacy && adaptiveGrid === undefined ? division + ' (keep current mode)' : division;
    return legacy ? 'Fixed (keep current division)' : 'Fixed';
  }

  function fieldChoices(field, saved) {
    if (field === trackTempo) return field.values.map(([value, label]) => [value, 'Set all to ' + label]);
    if (field !== gridResolution || !saved) return field.values;
    const value = JSON.stringify(saved);
    if (field.values.some(([choice]) => JSON.stringify(choice) === value)) return field.values;
    return [...field.values, [saved, gridLabel(saved, true)]];
  }

  function fieldContains(field, setting) {
    return field === gridResolution ? setting.id === 'grid' || setting.id === 'adaptiveGrid' : field.id === setting.id;
  }

  function fieldValues(field, value) {
    return field === gridResolution ? value : { [field.id]: value };
  }

  function currentFieldValue(field, luna, session) {
    if (field.command) return timelineValue(readTimelineLayout(session.context.settings.value), field);
    if (field === trackTempo) {
      const modes = tempoModeTracks(session).map(track => track.property(trackTempo.key).value);
      if (!modes.length) return 'no-audio-tracks';
      if (modes.some(value => !validValue(trackTempo, value))) return undefined;
      return modes.every(value => value === modes[0]) ? modes[0] : 'mixed';
    }
    if (field !== gridResolution) return propFor(luna, session, field).value;
    return gridValues({ grid: session.context.grid.value, adaptiveGrid: session.context.property('grid_adaptive').value });
  }

  function recallSession(sessions) {
    const focused = sessions.focused.value;
    if (focused && !focused.disposed) return focused;
    const open = sessions.items.filter(session => !session.disposed);
    const normalize = uid => typeof uid === 'string' ? uid.replaceAll('-', '').toLowerCase() : '';
    const id = normalize(sessions.focusedUid.value);
    const match = id && open.find(session => normalize(session.uid) === id);
    if (match) return match;
    return open.length === 1 ? open[0] : undefined;
  }

  function recallBlocker(luna, session) {
    if (!luna?.connected) return 'LUNA disconnected. Try again when it reconnects.';
    if (!session) return 'Open or select a LUNA session to recall this profile.';
    if (session.disposed || recallSession(luna.sessions)?.uid !== session.uid) {
      return 'LUNA switched sessions during recall. Select the intended session and try again.';
    }
    if (session.loaded.value !== true) return 'LUNA is still loading the session.';
    if (session.readOnly.value === true) return 'Open a writable LUNA session to recall this profile.';
    const t = session.transport;
    if (t.playing.value !== false || t.recordEnabled.value === true || t.countingIn.value === true || t.punchedIn.value === true) {
      return 'Stop transport before recalling a profile.';
    }
    return null;
  }

  function fieldMatches(field, expected, current) {
    if (field === trackTempo && current === 'no-audio-tracks') return true;
    if (field !== gridResolution) return expected === current;
    return current && Object.entries(expected).every(([key, value]) => current[key] === value);
  }

  function nodeFor(luna, session, setting) {
    if (setting.target === 'preferences') return luna.preferences;
    if (setting.target === 'context') return session.context;
    return session;
  }

  function propFor(luna, session, setting) {
    const node = nodeFor(luna, session, setting);
    const owner = setting.target ? node : session.transport;
    const typedProp = setting.id === 'soloMode' ? session.soloMode : owner[setting.sdk];
    return typeof typedProp?.set === 'function' ? typedProp : node.property(setting.key);
  }

  function tempoModeTracks(session) {
    return session.tracks.items.filter(track => track.trackType.value === 'audio');
  }

  function duration(value) {
    const parts = value.trim().split(/[,|:\/\s]+/);
    if (parts.length > 3 || parts.some(part => !/^\d+$/.test(part))) return null;
    const numbers = parts.map(Number);
    if (numbers.some(number => !Number.isSafeInteger(number) || number > 2147483647)) return null;
    const [bars, beats = 0, ticks = 0] = numbers;
    return [bars, beats, ticks].join(',');
  }

  function validValue(setting, value) {
    if (setting.type === 'duration') return typeof value === 'string' && duration(value) === value;
    if (setting.type === 'sound') return typeof value === 'string' && value.trim() !== '';
    if (setting.id === 'grid') return typeof value === 'string' && /^(bar|beat|1_(1|2|4|8|16|32|64))$/.test(value);
    return setting.values.some(([option]) => option === value);
  }

  function validProfile(profile) {
    return profile && typeof profile.id === 'string' && profile.id && typeof profile.name === 'string' &&
      profile.name.trim() && profile.name.length <= 64 && profile.values &&
      Object.getPrototypeOf(profile.values) === Object.prototype &&
      settings.some(setting => Object.hasOwn(profile.values, setting.id)) &&
      settings.every(setting => !Object.hasOwn(profile.values, setting.id) || validValue(setting, profile.values[setting.id]));
  }

  function upgradeProfile(profile) {
    if (!Object.hasOwn(profile?.values ?? {}, 'followTempo')) return profile;
    const { followTempo, ...values } = profile.values;
    return { ...profile, values: { sessionFollowTempo: followTempo, trackFollowTempo: followTempo, ...values } };
  }

  function decodeProfiles(stored) {
    if (![1, 2, profileStoreVersion].includes(stored?.version) || !Array.isArray(stored.profiles)) {
      throw new Error('Profile data could not be read.');
    }
    const profiles = stored.profiles.map(upgradeProfile);
    if (!profiles.every(validProfile) || new Set(profiles.map(profile => profile.id)).size !== profiles.length) {
      throw new Error('Profile data could not be read.');
    }
    return profiles;
  }

  const comparable = profiles => JSON.stringify(profiles?.map(({ id, name, values }) => [
    id, name, Object.entries(values).sort(([left], [right]) => left.localeCompare(right)),
  ]));
  const sameProfile = (left, right) => !!left && !!right && comparable([left]) === comparable([right]);

  async function openProfileStore(luna) {
    const storage = luna.storage.context(preferenceContext);
    const read = async () => {
      const stored = await storage.get('profiles');
      return stored == null ? null : decodeProfiles(stored);
    };
    return {
      read,
      async write(profiles, expected, canContinue = () => true) {
        const upgraded = profiles.map(upgradeProfile);
        if (expected !== undefined && comparable((await read()) ?? []) !== comparable(expected)) {
          throw new Error('Profiles changed on another device. Refresh and try again.');
        }
        if (!upgraded.every(validProfile)) throw new Error('Profile data contains an invalid setting.');
        if (!canContinue()) throw new Error('Profile save cancelled.');
        await storage.set('profiles', { version: profileStoreVersion, profiles: upgraded });
        const saved = await read();
        if (comparable(saved) !== comparable(upgraded)) throw new Error('LUNA did not save these profiles.');
      },
    };
  }

  function labelFor(setting, value) {
    if (setting === gridResolution) return value ? gridLabel(value) : 'Unavailable';
    if (setting.type === 'duration') {
      if (typeof value !== 'string') return 'Unavailable';
      return (value || '0,0,0').replaceAll(',', ' | ');
    }
    if (setting === trackTempo && value === 'mixed') return 'Mixed';
    if (setting === trackTempo && value === 'no-audio-tracks') return 'No audio tracks';
    return setting.values?.find(([option]) => option === value)?.[1] ?? value ?? 'Unavailable';
  }

  async function readNode(luna, node, selection) {
    const response = await luna.raw.get(node.path, {
      flatvalue: true,
      children: false,
      commands: false,
      propfilter: selection.map(setting => setting.key),
    });
    if (!response.properties) throw new Error('LUNA did not publish these settings for this session.');
    return response.properties;
  }

  async function applyTempoModes(luna, session, values, selection, checkSession) {
    const targets = [];
    if (selection.includes(sessionTempo)) targets.push({ node: session, setting: sessionTempo });
    if (selection.includes(trackTempo)) {
      await session.tracks.membersReady();
      targets.push(...tempoModeTracks(session).map(track => ({ node: track, setting: trackTempo })));
    }
    checkSession();
    const states = await Promise.all(targets.map(async ({ node, setting }) => {
      const mode = (await readNode(luna, node, [setting]))[setting.key];
      if (!validValue(setting, mode)) throw new Error('LUNA did not confirm a value for “' + setting.label + '”.');
      return { node, setting, mode };
    }));
    const changes = states.filter(({ setting, mode }) => mode !== values[setting.id]);
    if (!changes.length) return;

    checkSession();
    await session.transaction('Session Tempo Mode', async () => {
      for (const { node, setting } of changes) {
        checkSession();
        const value = values[setting.id];
        await node.property(setting.key).set(value);
        if ((await readNode(luna, node, [setting]))[setting.key] !== value) {
          throw new Error('LUNA kept a different value for ' + setting.label + '.');
        }
      }
      checkSession();
    });
  }

  function recallIssue(error) {
    if (error.code === 'disconnected') return 'LUNA disconnected during recall.';
    if (error.code === 'timeout') return 'LUNA did not respond to the request.';
    if (error.code === 'uasrv.read_only') return 'LUNA marked this setting read-only.';
    if (error.code === 'uasrv.invalid_property' || error.code === 'uasrv.invalid_object') {
      return 'This LUNA build does not allow the add-on to change this setting.';
    }
    if (error.code === 'uasrv.invalid_value') return 'LUNA rejected the saved value.';
    return error.message || 'LUNA could not apply this setting.';
  }

  function readTimelineLayout(value) {
    if (typeof value !== 'string') return undefined;
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  }

  function timelineValue(layout, setting) {
    const value = setting.key.split('.').reduce((parent, key) => parent?.[key], layout);
    return typeof value === 'boolean' ? value : undefined;
  }

  async function applyTimelineSettings(luna, session, values, selection, checkSession, cancelled) {
    const context = session.context;
    const refreshOptions = { children: false, commands: false, propfilter: ['settings'] };
    const confirmed = [];
    const issues = [];
    const pending = [];
    let layout;
    try {
      checkSession();
      if (!await luna.gui.available()) throw new Error('Timeline display settings require the LUNA desktop app.');
      await context.reload(refreshOptions);
      layout = readTimelineLayout(context.settings.value);
      if (!layout) throw new Error('LUNA has not published the Timeline layout. Open the Timeline view and try again.');
    } catch (error) {
      for (const setting of selection) issues.push({ setting, message: recallIssue(error) });
      return { confirmed, issues };
    }

    for (const setting of selection) {
      try {
        checkSession();
        if (timelineValue(layout, setting) === undefined) throw new Error('LUNA did not publish this Timeline setting.');
        // Send the desired state even if the last saved layout matches. That snapshot can lag a manual edit.
        await luna.gui.execute(setting.command, { context_type: 'main', show: values[setting.id] });
        pending.push(setting);
      } catch (error) {
        issues.push({ setting, message: recallIssue(error) });
      }
    }

    if (!pending.length) return { confirmed, issues };
    const confirmedByLuna = setting => timelineValue(readTimelineLayout(context.settings.value), setting) === values[setting.id];
    const waitForLayout = entries => Luna.settle(() => entries.every(confirmedByLuna), 'Timeline settings', {
      timeoutMs: 4000,
      disposed: () => cancelled() || !!recallBlocker(luna, session),
      refresh: () => context.reload(refreshOptions),
    });
    let failure;
    const rejected = new Set();
    try {
      // The host queues the UI commands and publishes its layout after a delayed save.
      try {
        await waitForLayout(pending);
      } catch (error) {
        if (error.code !== 'no_effect') throw error;
        checkSession();
        const remaining = pending.filter(setting => !confirmedByLuna(setting));
        if (remaining.length) {
          // Floating windows can leave the native Timeline without an active page for these commands.
          await luna.gui.setPage('timeline', 'main');
          for (const setting of remaining) {
            try {
              checkSession();
              await luna.gui.execute(setting.command, { context_type: 'main', show: values[setting.id] });
            } catch (retryError) {
              rejected.add(setting);
              issues.push({ setting, message: recallIssue(retryError) });
            }
          }
          await waitForLayout(remaining.filter(setting => !rejected.has(setting)));
        }
      }
    } catch (error) {
      failure = recallBlocker(luna, session) ||
        (error.code === 'no_effect' ? 'LUNA did not confirm the Timeline display change.' : recallIssue(error));
    }
    for (const setting of pending.filter(setting => !rejected.has(setting))) {
      if (confirmedByLuna(setting)) confirmed.push(setting);
      else issues.push({ setting, message: failure ?? 'LUNA did not confirm the Timeline display change.' });
    }
    return { confirmed, issues };
  }

  // These are LUNA preferences and plain property writes. LUNA does not put all of them
  // in its undo history. Keep each confirmed write and report exactly which rows failed.
  async function applyProfile(luna, session, profile, canContinue = () => true) {
    profile = upgradeProfile(profile);
    if (!validProfile(profile)) throw new Error('This profile contains invalid settings.');
    const selected = settings.filter(setting => Object.hasOwn(profile.values, setting.id));
    const settingsByNode = new Map();
    const timelineSettings = selected.filter(setting => setting.command);
    const tempoSettings = selected.filter(setting => setting === sessionTempo || setting === trackTempo);
    for (const setting of selected) {
      if (setting.command || tempoSettings.includes(setting)) continue;
      const node = nodeFor(luna, session, setting);
      if (!settingsByNode.has(node)) settingsByNode.set(node, []);
      settingsByNode.get(node).push(setting);
    }
    const confirmed = [];
    const issues = [];
    const checkSession = () => {
      const blocker = recallBlocker(luna, session);
      if (!canContinue()) throw new Error('Profile recall cancelled.');
      if (blocker) throw new Error(blocker);
    };

    for (const [node, selection] of settingsByNode) {
      let live;
      try {
        checkSession();
        live = await readNode(luna, node, selection);
      } catch (error) {
        for (const setting of selection) issues.push({ setting, message: recallIssue(error) });
        continue;
      }

      for (const setting of selection) {
        const value = profile.values[setting.id];
        try {
          checkSession();
          if (!Object.hasOwn(live, setting.key)) throw new Error('Unavailable in this LUNA build.');
          if (live[setting.key] !== value) {
            await propFor(luna, session, setting).set(value);
            const readBack = await readNode(luna, node, [setting]);
            if (readBack[setting.key] !== value) throw new Error('LUNA kept a different value.');
          }
          confirmed.push(setting);
        } catch (error) {
          issues.push({ setting, message: recallIssue(error) });
        }
      }
    }

    if (tempoSettings.length) {
      try {
        await applyTempoModes(luna, session, profile.values, tempoSettings, checkSession);
        confirmed.push(...tempoSettings);
      } catch (error) {
        for (const setting of tempoSettings) issues.push({ setting, message: recallIssue(error) });
      }
    }
    if (timelineSettings.length) {
      const result = await applyTimelineSettings(luna, session, profile.values, timelineSettings, checkSession, () => !canContinue());
      confirmed.push(...result.confirmed);
      issues.push(...result.issues);
    }
    return { confirmed, issues };
  }

  function captureValues(luna, session) {
    const values = {};
    for (const field of profileFields) {
      try {
        const current = currentFieldValue(field, luna, session);
        if (current === undefined) continue;
        const candidate = fieldValues(field, current);
        if (!candidate || !Object.keys(candidate).length) continue;
        if (settings.filter(setting => Object.hasOwn(candidate, setting.id)).every(setting => validValue(setting, candidate[setting.id]))) {
          Object.assign(values, candidate);
        }
      } catch { /* An unavailable host setting is left at Keep current. */ }
    }
    return values;
  }

  return {
    settings, groups, profileFields, fieldValue, fieldChoices, fieldContains, fieldValues,
    currentFieldValue, fieldMatches, recallBlocker, propFor, duration, validValue, validProfile, openProfileStore,
    labelFor, applyProfile, captureValues, sameProfile, tempoModeTracks, trackTempo,
  };
})();

globalThis.ProfileLogic = ProfileLogic;
