/* Musical calculations and groove data. No LUNA or DOM dependencies. */
(() => {
  'use strict';

  const PPQ = 960;
  const format = 'r-mcg-groove';
  const maxSlots = 2048;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const mod = (value, size) => ((value % size) + size) % size;

  function groove(source) {
    const { name, period, step, slots, meter, family = 'Imported', origin = 'My Grooves' } = source;
    if (typeof name !== 'string' || !name.trim() || !Number.isInteger(period) || period < 1 ||
        !Number.isInteger(step) || step < 1 || period % step || period / step > maxSlots ||
        !Array.isArray(slots) || !slots.length || slots.length > period / step) {
      throw new Error('The groove needs a name, a regular grid, and a complete repeat length.');
    }
    const keys = new Set();
    const validated = slots.map((slot) => {
      const [index, timing, accent] = Array.isArray(slot) ? slot : [];
      if (!Number.isInteger(index) || index < 0 || index >= period / step || keys.has(index) ||
          !Number.isFinite(timing) || Math.abs(timing) > step || (accent !== undefined &&
          (!Number.isFinite(accent) || Math.abs(accent) > 126))) {
        throw new Error('The groove contains an invalid timing or accent slot.');
      }
      keys.add(index);
      return accent === undefined ? [index, timing] : [index, timing, accent];
    });
    if (meter && (!Array.isArray(meter) || meter.length !== 2 ||
        !Number.isInteger(meter[0]) || meter[0] < 1 || meter[0] > 64 ||
        ![1, 2, 4, 8, 16, 32, 64].includes(meter[1]))) throw new Error('The groove has an invalid meter.');
    return { format, version: 1, name: name.trim().slice(0, 120), period, step,
      slots: validated.sort((a, b) => a[0] - b[0]), meter,
      family: typeof family === 'string' ? family.slice(0, 80) : 'Imported',
      origin: typeof origin === 'string' ? origin.slice(0, 80) : 'My Grooves' };
  }

  function capture(notes, { name, period, step, meter, origin }) {
    const bySlot = new Map();
    for (const { tick, velocity } of notes) {
      if (!Number.isFinite(tick) || tick < 0 || tick >= period) continue;
      const index = Math.round(tick / step);
      if (index >= period / step) continue;
      const timing = tick - index * step;
      const current = bySlot.get(index);
      if (!current || Math.abs(timing) < Math.abs(current.timing) ||
          (Math.abs(timing) === Math.abs(current.timing) && velocity > current.velocity)) {
        bySlot.set(index, { timing, velocity });
      }
    }
    const accents = [...bySlot.values()].map(({ velocity }) => velocity).filter(Number.isFinite);
    const average = accents.length ? accents.reduce((sum, value) => sum + value, 0) / accents.length : NaN;
    const slots = [...bySlot].map(([index, { timing, velocity }]) =>
      Number.isFinite(average) && Number.isFinite(velocity)
        ? [index, timing, Math.round(velocity - average)] : [index, timing]);
    return groove({ name, period, step, slots, meter, origin });
  }

  function gridStep(division, modifier) {
    const straight = PPQ * 4 / division;
    if (modifier === 'triplet') return straight * 2 / 3;
    if (modifier === 'dotted') return straight * 3 / 2;
    return straight;
  }

  function settingsFor(snapshot, settings) {
    const source = settings.groove;
    const scale = snapshot.beat / PPQ;
    const step = (source?.step ?? gridStep(settings.division, settings.modifier)) * scale;
    return { ...settings, step, scale, slots: new Map(source?.slots.map((row) => [row[0], row]) ?? []),
      cycle: source ? source.period / source.step : 0 };
  }

  function timingTarget(event, settings) {
    const { step, slots, cycle, scale, groove: source } = settings;
    const phase = settings.anchor === 'clip' ? event.clipStart : event.meterStart;
    const index = Math.round((event.start - phase) / step);
    let destination = phase + index * step;
    let accent = 0;
    if (source) {
      const slot = slots.get(mod(index, cycle));
      if (!slot) return undefined;
      destination += slot[1] * scale;
      accent = slot[2] ?? 0;
    } else if (settings.mode === 'Swing' && mod(index, 2) === 1) {
      destination += step * (2 * settings.swing / 100 - 1);
    }
    const distance = destination - event.start;
    const safe = Math.abs(distance) <= step * settings.safe / 100;
    const limit = step * settings.maxMove / 100;
    const delta = safe ? 0 : Math.round(clamp(distance * settings.timing / 100, -limit, limit));
    return { delta, accent };
  }

  function proposed(note, settings) {
    const unchanged = { ...note, delta: 0, newVelocity: note.velocity, nextStart: note.start, nextStop: note.stop };
    const skip = (reason) => ({ ...unchanged, reason });
    if (note.muted) return skip('Muted note');
    if (!note.eligible) return skip('Clip or note boundary');
    if (settings.groove?.meter && note.meter?.join('/') !== settings.groove.meter.join('/') &&
        settings.anchor !== 'clip') return skip('Groove meter differs');
    const aim = timingTarget(note, settings);
    if (!aim) return skip('No groove step');
    const start = note.start + aim.delta;
    const stop = note.stop + aim.delta;
    if (start < note.segmentStart || stop > note.segmentStop || !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(stop)) return skip('Clip or note boundary');
    const velocity = clamp(Math.round(note.velocity + aim.accent * settings.velocity / 100), 1, 127);
    return { ...unchanged, delta: aim.delta, newVelocity: velocity, nextStart: start, nextStop: stop };
  }

  function avoidCollisions(rows, allNotes, maxDelta) {
    const byVoice = new Map();
    const edits = new Map(rows.map((note) => [note.key, note]));
    for (const note of allNotes) {
      const voice = [note.laneId, note.channel, note.pitch].join('/');
      if (!byVoice.has(voice)) byVoice.set(voice, []);
      byVoice.get(voice).push(edits.get(note.key) ?? { ...note, nextStart: note.start, nextStop: note.stop });
    }
    const conflict = new Set();
    for (const notes of byVoice.values()) {
      notes.sort((a, b) => a.start - b.start || a.stop - b.stop);
      // A note can cross more than its immediate neighbor after a groove move.
      for (let first = 0; first < notes.length; first++) {
        const left = notes[first];
        for (let second = first + 1; second < notes.length; second++) {
          const right = notes[second];
          if (right.start > Math.max(left.stop, left.nextStop) + 2 * maxDelta) break;
          if (!left.delta && !right.delta) continue;
          const alreadyOverlaps = left.stop > right.start;
          const nowOverlaps = left.nextStop > right.nextStart || left.nextStart >= right.nextStart;
          if (left.delta === right.delta) continue;
          if (left.delta && (alreadyOverlaps || nowOverlaps || left.nextStop > right.start)) conflict.add(left.key);
          if (right.delta && (alreadyOverlaps || nowOverlaps || right.nextStart < left.stop)) conflict.add(right.key);
        }
      }
    }
    return rows.map((row) => conflict.has(row.key)
      ? { ...row, delta: 0, nextStart: row.start, nextStop: row.stop, reason: 'Same-pitch overlap' } : row);
  }

  function plan(snapshot, options) {
    const settings = settingsFor(snapshot, options);
    const source = snapshot.notes.map((note) => proposed(note, settings));
    const maxDelta = settings.step * options.maxMove / 100;
    const rows = avoidCollisions(source,
      snapshot.allNotes.filter((note) => Number.isSafeInteger(note.stop)), maxDelta);
    const edits = rows.filter((row) => row.delta || row.newVelocity !== row.velocity);
    return { rows, edits, moved: edits.filter((row) => row.delta).length,
      revoiced: edits.filter((row) => row.newVelocity !== row.velocity).length,
      skipped: rows.filter((row) => row.reason).length, step: settings.step };
  }

  globalThis.Quantize = { PPQ, format, maxSlots, groove, capture, gridStep, plan, settingsFor, timingTarget };
})();
