/* Quantize for LUNA: compiled MIDI selection and a single undoable Apply. */
(() => {
  'use strict';

  const { PPQ } = Quantize;
  const undoName = 'Quantize MIDI';
  const hasNumber = Number.isSafeInteger;
  const noteKey = (lane, clip, rowid) => JSON.stringify([lane, clip, rowid]);
  const clipKey = (lane, clip) => JSON.stringify([lane, clip]);
  const editable = track => track.enabled.value !== false && track.frozen.value !== true &&
    track.comments.value !== 'Managed Shape click by com.rmcg.subdivision-click';
  const MAX_NOTES = 6000;

  const signatureFor = (signatures, tick) =>
    signatures.findLast((signature) => signature.start <= tick) ?? signatures[0];

  function bookend(segment, noteStop) {
    return segment && hasNumber(noteStop) && noteStop <= segment.stop.value;
  }

  async function capture(session, { fresh = false, target = null } = {}) {
    const { context, musical } = session;
    await Promise.all([session.playlists.load(), musical.ready(),
      fresh && !target && context.refreshSelection()]);
    const start = target ? target.start : context.selectionStart.value;
    const stop = target ? target.stop : context.selectionStop.value;
    const explicit = target ? [] : context.notes;
    const range = hasNumber(start) && hasNumber(stop) && stop > start;
    const signatures = musical.timeSignatures.items.map((signature) => ({
      start: signature.tick.value, meter: [signature.numerator.value, signature.denominator.value],
    })).filter((signature) => hasNumber(signature.start) && signature.meter.every((value) => value > 0))
      .sort((a, b) => a.start - b.start);
    if (!signatures.length) signatures.push({ start: musical.timeline.tickAtBar(1), meter: [4, 4] });

    const tracks = new Set(target ? [target.trackId] : context.selectionTracks.value ?? []);
    const playlists = new Set(target ? [target.laneId] : context.selectionPlaylists.value ?? []);
    const selected = new Map(explicit.map((item) => [
      item.playlist_uid, new Map(item.notes.map((note) => [note[3], note])),
    ]));
    const lanes = [];
    for (const track of session.visibleTracks) {
      if (!['instrument', 'midi_matrix', 'multi_output'].includes(track.trackType.value) || !editable(track)) continue;
      const lane = session.playlistFor(track);
      if (lane && (target ? track.id === target.trackId && lane.id === target.laneId
        : explicit.length ? selected.has(lane.id) : range && (tracks.has(track.id) || playlists.has(lane.id)))) {
        lanes.push({ track, lane });
      }
    }
    if (target && !lanes.length) throw new Error('Select a MIDI clip on an enabled, unfrozen track.');
    const notes = [];
    const allNotes = [];
    let targetFound = false;
    const watchedClips = new Map();
    for (const { track, lane } of lanes) {
      if (fresh) await Promise.all([lane.clips.reload(), lane.compiledClips.reload()]);
      else await Promise.all([lane.clips.load(), lane.compiledClips.load()]);
      const byClip = new Map();
      for (const segment of lane.compiledClips.inOrder()) {
        const id = segment.clipUid.value;
        if (!id || !hasNumber(segment.start.value) || !hasNumber(segment.stop.value)) continue;
        if (!byClip.has(id)) byClip.set(id, []);
        byClip.get(id).push(segment);
      }
      const wanted = selected.get(lane.id);
      for (const [id, segments] of byClip) {
        const clip = lane.clips.byId(id);
        if (clip?.clipType.value !== 'midi') continue;
        if (target && id === target.clipId && segments.some(piece => piece.start.value === start && piece.stop.value === stop)) targetFound = true;
        const span = wanted ? [...wanted.values()].some(([, noteStart]) =>
          segments.some((segment) => segment.start.value <= noteStart && noteStart < segment.stop.value))
          : segments.some((segment) => segment.start.value < stop && segment.stop.value > start);
        if (!span) continue;
        await clip.midi.ready();
        if (fresh) await clip.midi.refresh();
        watchedClips.set(clipKey(lane.id,clip.id),clip);
        const clipStart = clip.start.value;
        if (!hasNumber(clipStart)) continue;
        for (const note of clip.midi.notes.items) {
          const absoluteStart = clipStart + note.startTick;
          const absoluteStop = note.stopTick === undefined ? undefined : clipStart + note.stopTick;
          const segment = segments.find((piece) => piece.start.value <= absoluteStart && absoluteStart < piece.stop.value);
          if (!segment) continue;
          const identification = wanted?.get(note.rowid);
          const isSelected = target ? id === target.clipId && segment.start.value === start && segment.stop.value === stop
            : wanted ? Boolean(identification && identification[0] === note.pitch &&
            identification[1] === absoluteStart && identification[2] === (absoluteStop ?? absoluteStart))
            : absoluteStart >= start && absoluteStart < stop;
          const signature = signatureFor(signatures, absoluteStart);
          const rawOff = note.offRowid === undefined ? undefined : clip.midi.events.byId(String(note.offRowid));
          const row = { key: noteKey(lane.id, clip.id, note.rowid), clipId: clip.id, laneId: lane.id,
            trackName: track.name.value ?? 'Instrument', clipName: clip.name.value ?? 'MIDI',
            clipStart, segmentStart: segment.start.value, segmentStop: segment.stop.value,
            start: absoluteStart, stop: absoluteStop, pitch: note.pitch, id: note.rowid,
            channel: note.channel, velocity: note.velocity, release: note.offVelocity,
            offStatus: rawOff?.status, muted: note.muted, meter: signature.meter, meterStart: signature.start,
            eligible: Boolean(bookend(segment, absoluteStop) && absoluteStop > absoluteStart && rawOff && !clip.muted.value) };
          if (allNotes.length >= MAX_NOTES) throw new Error('Choose a smaller MIDI selection (up to 6,000 audible notes).');
          allNotes.push(row);
          if (isSelected) notes.push(row);
        }
      }
    }

    if (target && !targetFound) throw new Error('The selected MIDI piece changed. Select it again.');
    const compare = (a, b) => a.start - b.start || a.pitch - b.pitch || a.key.localeCompare(b.key);
    notes.sort(compare);
    allNotes.sort(compare);
    const missing = explicit.reduce((sum, group) => sum + group.notes.length, 0) - notes.length;
    const fingerprint = JSON.stringify([session.uid, target, start, stop, [...tracks].sort(), [...playlists].sort(),
      explicit, signatures, allNotes, notes.map((note) => note.key)]);
    return { target, beat: Luna.TICKS_PER_BEAT, timeline: musical.timeline, notes, allNotes, missing: Math.max(0, missing),
      explicit, lanes, watchedClips, fingerprint };
  }

  function groupBy(rows, keyOf) {
    const groups = new Map();
    for (const row of rows) {
      const key = keyOf(row);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    return groups;
  }

  async function apply(session, snapshot, plan, isCurrent) {
    if (!plan.edits.length) return 0;
    const check = () => {
      const t = session.transport;
      if (!isCurrent() || session.disposed || session.readOnly.value === true || t.playing.value !== false || t.recordEnabled.value || t.punchedIn.value || t.countingIn.value) throw new Error('Stop transport and keep the same session and target to apply Quantize.');
    };
    check();
    const fresh = await capture(session, { fresh: true, target: snapshot.target });
    if (!isCurrent() || fresh.fingerprint !== snapshot.fingerprint) {
      throw new Error('The LUNA selection or MIDI changed. Review the refreshed preview before applying.');
    }
    check();
    const context = session.context;
    if (snapshot.target) await context.refreshSelection();
    const saved = context.snapshot();
    const clips = fresh.watchedClips;
    const changeVelocity = (row) => row.velocity !== row.newVelocity;
    const timing = groupBy(plan.edits.filter(row=>row.delta), row=>clipKey(row.laneId,row.clipId));
    const velocities = groupBy(plan.edits.filter(row=>!row.delta&&changeVelocity(row)), row=>clipKey(row.laneId,row.clipId));
    const previousNotes = context.notes;
    for (const row of plan.edits) if (!clips.has(clipKey(row.laneId, row.clipId))) throw new Error('The active MIDI playlist changed. Preview again.');
    const select = (rows) => context.selectNotes(rows[0].laneId,
      rows.map((row) => [row.pitch, row.start, row.stop, row.id]));

    await session.transaction(undoName, async () => {
      try {
        for (const [clipId, rows] of velocities) {
          check();
          await select(rows);
          check();
          await clips.get(clipId).midi.setVelocities(rows.map((row) => ({ note: row.id, velocity: row.newVelocity })));
        }
        // Replace final note-on/off pairs in the same transaction. This is the
        // donor's timing+velocity path and preserves the original release bytes.
        for (const [clipId, rows] of timing) {
          check();
          const clip = clips.get(clipId);
          await clip.midi.deleteNotes(rows.map((row) => row.id));
          await clip.addMidi(rows.flatMap((row) => [
            { tick: row.nextStart - row.clipStart, status: 0x90 | row.channel, data1: row.pitch, data2: row.newVelocity },
            { tick: row.nextStop - row.clipStart, status: row.offStatus, data1: row.pitch, data2: row.release },
          ]));
        }
        check();
      } finally {
        await context.restore(saved);
      }
    });

    // LUNA exposes MIDI table edits only after the outermost batch commits.
    async function verify() {
      const touched = new Set(plan.edits.map((row) => clipKey(row.laneId, row.clipId)));
      await Promise.all([...touched].map((id) => clips.get(id).midi.refresh()));
      const rebound = new Map();
      const used = new Set();
      for (const row of plan.edits) {
        const clip = clips.get(clipKey(row.laneId, row.clipId));
        const matches = clip.midi.notes.items.filter((note) => !used.has(noteKey(row.laneId, clip.id, note.rowid)) &&
          (row.delta || note.rowid === row.id) &&
          note.startTick + row.clipStart === row.nextStart && note.stopTick + row.clipStart === row.nextStop &&
          note.pitch === row.pitch && note.channel === row.channel && note.velocity === row.newVelocity &&
          note.offVelocity === row.release && note.muted === row.muted &&
          clip.midi.events.byId(String(note.offRowid))?.status === row.offStatus);
        if (matches.length !== 1) {
          throw new Error('LUNA returned a different MIDI result than the preview. Use LUNA Undo to reverse this Apply.');
        }
        const match = matches[0];
        used.add(noteKey(row.laneId, clip.id, match.rowid));
        rebound.set(row.key, [row.pitch, row.nextStart, row.nextStop, match.rowid]);
      }
      if (timing.size && previousNotes.length && isCurrent()) {
        const selectKey = (lane, note) => JSON.stringify([lane, ...note]);
        const originals = new Map(plan.edits.map(row => [selectKey(row.laneId, [row.pitch, row.start, row.stop, row.id]),row.key]));
        let changed = false;
        const selection = previousNotes.map((group) => ({
          playlist_uid: group.playlist_uid,
          notes: group.notes.map(note => {
            const replacement = rebound.get(originals.get(selectKey(group.playlist_uid, note)));
            if (replacement) changed = true;
            return replacement ?? note;
          }),
        }));
        const rows = selection.flatMap((group) => group.notes);
        if (changed) await context.restore({ selection_notes: selection,
          selection_start: rows.reduce((value, [, start]) => Math.min(value, start), Infinity),
          selection_stop: rows.reduce((value, [, , stop]) => Math.max(value, stop), -Infinity) });
      }
      return plan.edits.length;
    }
    return verify();
  }

  function captureGroove(snapshot, name, step) {
    const notes = snapshot.notes.filter((note) => !note.muted && note.eligible);
    if (!notes.length) throw new Error('Select an audible MIDI clip or notes first.');
    const first = notes[0];
    const meter = first.meter;
    if (notes.some((note) => note.meterStart !== first.meterStart)) {
      throw new Error('Choose a section within one time signature.');
    }
    const timeline = snapshot.timeline;
    const firstBar = timeline.barBeat(first.start).bar;
    const lastBar = timeline.barBeat(notes.at(-1).start).bar;
    const start = timeline.tickAtBar(firstBar);
    const stop = timeline.tickAtBar(lastBar + 1);
    const scale = PPQ / snapshot.beat;
    const period = Math.round((stop - start) * scale);
    if (period % step) throw new Error('Choose a base grid that divides the captured bars evenly.');
    return Quantize.capture(notes.map((note) => ({ tick: (note.start - start) * scale, velocity: note.velocity })),
      { name, period, step, meter, origin: 'LUNA Capture' });
  }

  Quantize.host = { undoName, capture, apply, captureGroove };
})();
