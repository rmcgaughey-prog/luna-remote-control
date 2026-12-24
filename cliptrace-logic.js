/* global Luna */
(() => {
  const REPEAT_SECONDS = 0.15;
  const CHECK_SECONDS = 0.18;
  const MAX_FINDINGS = 1500;
  const clipped = (value) => value === true || (Number.isFinite(value) && value > 0);

  class FindingList {
    constructor(saved = []) {
      this.rows = [];
      this.serial = 0;
      for (const row of saved) {
        if (row && typeof row.sourceKey === 'string' && Number.isFinite(row.tick)
            && Number.isFinite(row.seconds) && ['open', 'ignored'].includes(row.state)) {
          this.rows.push({ ...row, tick: Math.round(row.tick), id: ++this.serial });
        }
      }
    }

    add(event, pass) {
      const matches = this.rows.filter((row) => row.sourceKey === event.sourceKey
        && row.stream === event.stream && (event.kind === 'audio' ? row.tick === event.tick
          && row.aboveFullScale === event.aboveFullScale
          : Math.abs(row.seconds - event.seconds) <= REPEAT_SECONDS));
      matches.sort((a, b) => Math.abs(a.seconds - event.seconds) - Math.abs(b.seconds - event.seconds));
      const repeat = matches[0];
      if (repeat) {
        if (event.kind === 'live' && repeat.pass !== pass) repeat.count += 1;
        if (event.kind !== 'live') Object.assign(repeat, event);
        repeat.pass = pass;
        return repeat;
      }
      if (this.rows.length === MAX_FINDINGS) {
        if (event.kind !== 'live') return undefined;
        const oldestOpen = this.rows.findIndex((row) => row.state === 'open');
        if (oldestOpen < 0) return undefined;
        this.rows.splice(oldestOpen, 1);
      }
      const row = { ...event, id: ++this.serial, state: 'open', count: 1, pass };
      this.rows.push(row);
      return row;
    }

    setState(row, state) {
      row.state = state;
    }

    remember() {
      return this.rows.map(({ id, pass, ...row }) => row);
    }

    removeOpen(matches) {
      this.rows = this.rows.filter((row) => row.state !== 'open' || !matches(row));
    }
  }

  function sampleClipping(attempt, meter, stream, level) {
    const flag = meter.flags?.[stream];
    if (typeof flag !== 'boolean' && !Number.isFinite(flag)) return;
    attempt.clipped ||= clipped(flag) || level >= 1;
    attempt.sampled ||= Number.isFinite(level) && level >= 0 && level < 1;
  }

  class PlaybackRecheck {
    constructor(onClean) {
      this.onClean = onClean;
      this.meters = new Map();
      this.attempts = new Map();
    }

    watch(rows) {
      this.meters.clear();
      const watched = new Set();
      for (const row of rows) {
        if (row.kind !== 'live' || row.state !== 'open') continue;
        if (!this.meters.has(row.sourceKey)) this.meters.set(row.sourceKey, []);
        this.meters.get(row.sourceKey).push(row);
        watched.add(row);
      }
      for (const row of this.attempts.keys()) if (!watched.has(row)) this.attempts.delete(row);
    }

    position(pass, seconds) {
      if (pass !== this.pass) {
        this.pass = pass;
        this.from = seconds;
        this.attempts.clear();
      }
      for (const [row, attempt] of this.attempts) {
        if (seconds <= row.seconds + CHECK_SECONDS + 0.065) continue;
        this.attempts.delete(row);
        if (attempt.sampled && !attempt.clipped && row.pass !== pass) this.onClean(row);
      }
    }

    reading(meter, pass, seconds, levels) {
      if (this.pass !== pass) return;
      for (const row of this.meters.get(meter.sourceKey) ?? []) {
        if (row === this.audition?.row || row.pass === pass || Math.abs(row.seconds - seconds) > CHECK_SECONDS
            || this.from > Math.max(0, row.seconds - CHECK_SECONDS) + 0.04) continue;
        const attempt = this.attempts.get(row) ?? { sampled: false, clipped: false };
        sampleClipping(attempt, meter, row.stream, levels?.[row.stream]);
        this.attempts.set(row, attempt);
      }
    }

    unavailable(key) {
      for (const row of this.meters.get(key) ?? []) this.attempts.delete(row);
      if (this.audition?.row.sourceKey === key) this.audition.sampled = false;
    }
  }

  // Auditions verify the selected event at the actual playback boundary.
  // A short or zero pre-roll still permits a sample at the event itself.
  class AuditionCheck {
    constructor(row) {
      this.row = row;
      this.reset();
    }

    reset() {
      this.clipped = this.sampled = false;
    }

    read(meter, seconds, levels) {
      const { row } = this;
      if (meter.sourceKey !== row.sourceKey || Math.abs(seconds - row.seconds) > CHECK_SECONDS) return;
      sampleClipping(this, meter, row.stream, seconds >= row.seconds - 0.04 ? levels?.[row.stream] : undefined);
      // Peaks from either side of the approximate timestamp invalidate the pass.
      this.clipped ||= levels?.[row.stream] >= 1;
    }
  }

  class ClipFlags {
    constructor() {
      this.previous = new Map();
    }

    baseline(key, streams) {
      if (Array.isArray(streams)) this.previous.set(key, streams.map(clipped));
    }

    update(key, streams) {
      if (!Array.isArray(streams)) return [];
      const flags = streams.map(clipped);
      const previous = this.previous.get(key);
      this.previous.set(key, flags);
      if (!previous) return [];
      return flags.flatMap((on, index) => on && previous[index] === false ? [index] : []);
    }
  }

  function liveTick(transport) {
    const location = transport.location.value;
    if (transport.playing.value !== true || location?.playing === false) return undefined;
    return Number.isSafeInteger(location?.tick) ? location.tick : undefined;
  }

  function streamLabel(index, streams) {
    if (streams === 1) return 'Mono';
    if (streams === 2) return index === 0 ? 'L' : 'R';
    return `Ch ${index + 1}`;
  }

  function auditionRange(session, tick, preRoll, postRoll, stopTick = tick) {
    const timeline = session.musical.timeline;
    const startSeconds = timeline.seconds(tick);
    const stopSeconds = timeline.seconds(Math.max(tick, stopTick));
    const start = Math.round(timeline.tickAtSeconds(Math.max(0, startSeconds - preRoll)));
    const end = Math.round(timeline.tickAtSeconds(stopSeconds + Math.max(0.25, postRoll)));
    return { start, end: Math.max(start + 1, end) };
  }

  function checkTransport(transport) {
    if (transport.recordEnabled.value || transport.punchedIn.value || transport.countingIn.value) {
      throw new Error('Exit Record mode in LUNA before navigating or auditioning.');
    }
  }

  async function locate(session, row) {
    checkTransport(session.transport);
    const track = row.channelUid && session.tracks.byId(row.channelUid);
    const bus = row.channelUid && session.buses.byId(row.channelUid);
    const channel = track || bus;
    const playlist = track?.playlistUid.value;
    const tick = Math.round(row.tick);
    await session.context.select({ startTick: tick, stopTick: tick,
      ...(channel && { trackUids: [channel.id], playlistUids: playlist ? [playlist] : [] }) });
    await session.transport.playStart.set(tick);
    if (session.transport.playing.value) await session.transport.sync();
    return channel;
  }

  function readLoop(t) {
    return { start: t.loopStart.value, end: t.loopStop.value, enabled: t.looping.value };
  }

  function sameLoop(a, b) {
    return a.start === b.start && a.end === b.end && a.enabled === b.enabled;
  }

  async function writeLoop(transport, state) {
    const current = readLoop(transport);
    if (current.enabled && !state.enabled) await transport.looping.set(false);
    if (current.start !== state.start || current.end !== state.end) {
      await transport.setLoop(state.start, state.end);
    }
    if (state.enabled && !current.enabled) await transport.looping.set(true);
  }

  class Audition {
    constructor(session, onEnd, onError) {
      this.session = session;
      this.onEnd = onEnd;
      this.onError = onError;
    }

    async start(row, { preRoll, postRoll, loop, rearm, onPass }) {
      await this.stop();
      const t = this.session.transport;
      checkTransport(t);
      if (t.playing.value) throw Error('Stop playback before auditioning.');
      const range = auditionRange(this.session, row.tick, preRoll, postRoll, row.stopTick);
      const previous = readLoop(t);
      const applied = loop ? { ...range, enabled: true } : { ...previous, enabled: false };
      const state = { previous, applied, range, loop, rowId: row.id };
      this.active = state;
      let playRequested = false;
      try {
        if (t.looping.value) await t.looping.set(false);
        await t.playStart.set(range.start);
        await writeLoop(t, applied);
        await rearm?.();
        if (this.active !== state) return range;
        checkTransport(t);
        if (t.playing.value) throw Error('Playback started before the audition was ready.');
        playRequested = true;
        await t.play();
        await t.reload({ children: false, commands: false, propfilter: ['playing', 'location'] });
        await Luna.settle(() => t.playing.value === true, 'Start audition playback', {
          refresh: () => t.reload({ children: false, commands: false, propfilter: ['playing'] }),
        });
        if (this.active !== state) return range;
        let lastTick = liveTick(t);
        const timeline = this.session.musical.timeline;
        state.release = t.client.raw.subscribe(t.path, ({ path, data }) => {
          if (this.active !== state) return;
          if (path === `${t.path}/playing` && data === false) this.finish(state, false);
          if (path !== `${t.path}/location` || data?.playing === false || !Number.isSafeInteger(data?.tick)) return;
          const tick = data.tick;
          const wrapped = loop && tick < lastTick
            && timeline.seconds(range.end) - timeline.seconds(lastTick) < 0.25
            && tick >= range.start && timeline.seconds(tick) - timeline.seconds(range.start) < 0.25;
          if (wrapped || (!loop && tick >= range.end)) {
            const complete = wrapped || (Number.isSafeInteger(lastTick)
              && timeline.seconds(tick) - timeline.seconds(lastTick) <= 0.33);
            const clean = onPass?.(complete);
            if (!loop || clean) this.finish(state, true);
            else Promise.resolve(rearm?.()).catch(this.onError);
          }
          lastTick = tick;
        });
      } catch (error) {
        this.active = undefined;
        if (!t.recordEnabled.value && !t.punchedIn.value && !t.countingIn.value) {
          if (playRequested && t.playing.value) await t.stop();
          if (!t.playing.value || sameLoop(readLoop(t), applied)) await writeLoop(t, previous);
        }
        throw error;
      }
      return range;
    }

    finish(state, stopPlayback) {
      if (this.active !== state) return;
      void this.stop({ stopPlayback }).catch(this.onError);
    }

    async stop({ stopPlayback = true } = {}) {
      if (this.stopping) return this.stopping;
      if (!this.active) return;
      const state = this.active;
      this.active = undefined;
      state.release?.();
      const t = this.session.transport;
      this.stopping = (async () => {
        if (stopPlayback && t.playing.value && !t.recordEnabled.value && !t.punchedIn.value && !t.countingIn.value) {
          await t.stop();
        }
        if (!t.recordEnabled.value && !t.punchedIn.value && !t.countingIn.value && sameLoop(readLoop(t), state.applied)) await writeLoop(t, state.previous);
      })();
      try {
        await this.stopping;
      } finally {
        this.stopping = undefined;
        this.onEnd?.();
      }
    }
  }

  const tips = {
    track: 'Check clip gain, channel trim and the level leaving the last insert. Replay the section to verify the change.',
    bus: 'Compare overloads on the tracks and sends feeding this bus. If the overload first appears here, check the sum and the bus inserts.',
    main: 'Check the upstream buses and the last Main insert. Reduce the level feeding the first stage that overloads.',
    send: 'Check the send gain and the signal feeding it. A pre-fader send can stay hot when the track fader is lowered.',
    cue: 'Check the cue send or cue master level and the signal feeding it.',
    input: 'Reduce the gain feeding this input. If the recorded waveform is already distorted, audition the original take.',
    output: 'Reduce the level upstream of this output and replay the section.',
    monitor: 'Check the Main track meter and the level leaving its last insert. In LUNA’s Audio Settings, check which output pair carries the monitor signal.',
    device: 'Check the active input and output routing in LUNA’s Audio Settings. Replay to see whether the same meter overloads.',
    insertIn: 'Reduce the signal feeding this insert. Check the previous insert or the channel trim.',
    insertOut: 'Compare this insert’s input and output. Check its drive, makeup or output gain.',
    insert: 'Check the named meter in this insert and compare with the adjacent stages.',
  };

  globalThis.OLLogic = { FindingList, PlaybackRecheck, AuditionCheck, ClipFlags, liveTick, streamLabel, auditionRange, locate, Audition, tips };
})();
