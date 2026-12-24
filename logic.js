// Engine actions for LUNA Remote. This module also runs in the SDK mock tests.
const RemoteLogic = {
  isRecordTrack(track) {
    return ['audio', 'instrument'].includes(track?.trackType?.value) && track.comments?.value !== 'Managed Shape click by com.rmcg.subdivision-click';
  },
  recordTracks(session) {
    return session.tracks.items.filter(track => this.isRecordTrack(track));
  },
  recordControlAvailable(track, key) {
    if (!this.isRecordTrack(track) || track.frozen.value === true || track.enabled.value === false) return false;
    if (key === 'inputMonitor' && track.trackType.value !== 'audio') return false;
    return ['recordEnabled', 'inputMonitor'].includes(key) && typeof track[key]?.value === 'boolean';
  },
  async toggleRecordControl(track, key, canChange) {
    if (!canChange() || !this.recordControlAvailable(track, key)) throw Error('Stop transport and select an available recording track.');
    await track[key].set(!track[key].value);
  },
  armedTracks(session) {
    return this.recordTracks(session).filter(track => track.recordEnabled.value === true);
  },
  problems(session) {
    const armed = this.armedTracks(session);
    if (!armed.length) return 'Arm at least one track before recording.';
    const bad = armed.filter(track =>
      track.frozen.value === true || track.enabled.value === false ||
      !!track.inputError.value || !!track.midiInputError.value ||
      (track.trackType.value === 'audio' && !track.inputNodeUid.value));
    return bad.length ? 'Check recording input or track state: ' + bad.map(t => t.name.value || t.id).join(', ') : '';
  },
  state(transport) {
    if (transport.countingIn.value) return 'COUNT-IN';
    if (transport.punchedIn.value) return 'RECORDING';
    if (transport.playing.value) return transport.recordEnabled.value ? 'RECORD READY' : 'PLAYING';
    return transport.recordEnabled.value ? 'RECORD READY' : 'STOPPED';
  },
  async selectTrack(session, track, selected) {
    const ids = new Set(session.context.selectionTracks.value ?? []);
    if (selected) ids.add(track.id); else ids.delete(track.id);
    await session.context.select({trackUids:[...ids]});
    await session.context.lastSelectedTrack.set(selected ? track.id : [...ids].at(-1) ?? null);
  },
  selectedTracks(session) {
    const selected = new Set(session.context.selectionTracks.value ?? []);
    return this.recordTracks(session).filter(track => selected.has(track.id));
  },
  playlistsFor(session, track) {
    return session.playlists.items.filter(playlist => playlist.trackUid.value === track.id)
      .sort((a,b) => (a.version.value ?? 0) - (b.version.value ?? 0));
  },
  requireStopped(session) {
    const t = session.transport;
    if (t.playing.value !== false || t.recordEnabled.value === true || t.countingIn.value === true || t.punchedIn.value === true) {
      throw Error('Stop and exit record before changing the recording setup or session.');
    }
  },
  editableTrack(session, id) {
    const track = this.recordTracks(session).find(item => item.id === id);
    if (!track || track.frozen.value === true || track.enabled.value === false) throw Error('Choose an available, unfrozen audio or instrument track.');
    return track;
  },
  async newPlaylists(session, trackIds) {
    this.requireStopped(session);
    if (!trackIds.length) throw Error('Select at least one track.');
    const tracks = [...new Set(trackIds)].map(id => this.editableTrack(session,id));
    await session.newPlaylists(tracks.map(t => t.id), {duplicate:false});
    await session.playlists.reload();
    await session.playlists.membersReady();
  },
  async recallPlaylist(session, trackId, playlistId) {
    this.requireStopped(session);
    const track = this.editableTrack(session,trackId);
    const playlist = this.playlistsFor(session,track).find(p => p.id === playlistId);
    if (!playlist) throw Error('Choose an existing playlist on this track.');
    await session.setActivePlaylist(track,playlist);
  },
  async renamePlaylist(session,playlistId,name) {
    this.requireStopped(session);
    const playlist=session.playlists.byId(playlistId);
    const label=String(name??'').trim();
    if(!playlist||!label||!Number.isInteger(playlist.version.value))throw Error('Choose a playlist and enter its name.');
    const track=this.editableTrack(session,playlist.trackUid.value);
    if(playlist.frozen.value===true)throw Error('The playlist is frozen.');
    if(playlist.name.value===label)return;
    // Native set_playlist_name schema uses the track UID and version number,
    // not the playlist UID. Read back the name to prove the rename landed.
    await session.command('set_playlist_name',{session_uid:session.uid,track_uid:track.id,version:playlist.version.value,name:label});
    await Luna.settle(()=>playlist.name.value===label,'rename playlist',{refresh:()=>playlist.reload({children:false,commands:false,flatvalue:true})});
  },
  insertBypassState(slot) {
    if(slot.isEmpty)return undefined;
    // The native tape strip switch controls the extension slot itself.
    // Its internal power parameter is a separate control.
    if(slot.id==='tape')return typeof slot.enabled.value==='boolean'?!slot.enabled.value:undefined;
    const id=slot.bypassControl.value;
    if(id){
      const value=slot.controls.get(id).value.value;
      if(typeof value!=='number')return undefined;
      return slot.bypassControlActiveLow.value===true?value===0:value!==0;
    }
    if(id!==undefined&&slot.pluginPower.value===false)return true;
    return slot.bypassed.value;
  },
  async setInsertBypass(slot,bypassed,client,settle,mayContinue=()=>true) {
    if(slot.id==='tape'){
      const pluginId=slot.pluginId.value;
      const check=()=>{
        if(!mayContinue())throw Error('Tape change cancelled.');
        if(!pluginId||slot.pluginId.value!==pluginId||slot.frozen.value===true)throw Error('The tape extension changed or is frozen.');
      };
      const refresh=async()=>{
        await slot.reload({children:false,commands:false,flatvalue:true});
        await client.settled();
        check();
      };
      await refresh();
      if(typeof slot.enabled.value!=='boolean')throw Error('Wait for LUNA to report the tape slot state.');
      if(this.insertBypassState(slot)===bypassed)return;
      // This is the same Enabled flag the native tape lever changes.
      // The effect instance can be unloaded/reloaded without losing its slot.
      await slot.property('enabled').set(!bypassed);
      await refresh();
      await settle(()=>this.insertBypassState(slot)===bypassed,'Verify tape extension switch',{
        refresh,timeoutMs:2500,disposed:()=>!mayContinue()||slot.pluginId.value!==pluginId
      });
      return;
    }
    const pluginId=slot.pluginId.value,instance=slot.instanceId.value;
    const check=(allowInstanceChange=false)=>{
      if(!mayContinue())throw Error('Bypass change cancelled.');
      if(!pluginId||slot.pluginId.value!==pluginId||(!allowInstanceChange&&slot.instanceId.value!==instance)||slot.frozen.value===true)
        throw Error('The plug-in changed or is frozen. Reopen the channel inserts.');
    };
    const readOptions={children:false,commands:false,flatvalue:true};
    const refresh=async(allowInstanceChange=false)=>{
      await slot.reload(readOptions);
      const id=slot.bypassControl.value;
      if(id)await slot.controls.get(id).reload(readOptions);
      await client.settled();
      check(allowInstanceChange);
    };
    await refresh();
    if(this.insertBypassState(slot)===bypassed)return;
    const id=slot.bypassControl.value;
    const verify=async()=>{
      // Force a fresh read even when the SDK write was optimistic. Some
      // power changes recreate the plug-in instance in the same slot.
      await refresh(true);
      await settle(()=>this.insertBypassState(slot)===bypassed,'Verify plug-in bypass',{
        timeoutMs:1200,refresh:()=>refresh(true),disposed:()=>!mayContinue()||slot.pluginId.value!==pluginId
      });
      check(true);
    };
    if(id){
      // Use the same engine-native parameter that supplies the displayed
      // IN/OUT state. A Control write carries the SDK's touch and undo handling.
      const control=slot.controls.get(id);
      const nonzero=slot.bypassControlActiveLow.value===true?!bypassed:bypassed;
      try{
        await control.value.set(nonzero?1:0);
        await verify();
        return;
      }catch(error){
        check();
        // A dedicated native mixer command is the alternative if this
        // plug-in refuses a direct parameter write.
        await refresh();
        if(this.insertBypassState(slot)===bypassed)return;
      }
      check();
      await slot.setIn(!bypassed);
    }else{
      // Native power handles plug-ins without a bypass parameter, including
      // a power-off instance that is no longer loaded.
      check();
      if(id===undefined)throw Error('Wait for LUNA to report the plug-in bypass control.');
      await slot.setPower(!bypassed);
    }
    await verify();
  },
  async setArmMode(session,client,transportNode,enabled,settle,mayContinue=()=>true){
    this.requireStopped(session);
    if(client.activeAudioEngine.engineType.value!=='apollo'||client.activeAudioEngine.enabled.value!==true)throw Error('ARM requires LUNA in Apollo mode.');
    if(typeof enabled!=='boolean'||typeof client.gui.armMode.value!=='boolean')throw Error('ARM mode is unavailable.');
    if(!mayContinue())throw Error('ARM change cancelled.');
    await client.gui.armMode.set(enabled);
    const refresh=async()=>{
      await transportNode.reload({children:false,commands:false,flatvalue:true});
      await client.settled();
    };
    await refresh();
    await settle(()=>client.gui.armMode.value===enabled,'Verify ARM mode',{refresh,timeoutMs:2000,disposed:()=>!mayContinue()});
  },
  async saveBookmark(session,name,comments='') {
    this.requireStopped(session);
    const label=name.trim();
    if(!label)throw Error('Enter a bookmark name.');
    return session.save({label,comments:comments.trim()});
  },
  async createTrack(session,options,availableInputs,mayContinue=()=>true) {
    this.requireStopped(session);
    const name=options.name.trim();
    const {trackType,stemFormat,inputUid,color,arm}=options;
    if(!name||!['audio','instrument'].includes(trackType)||!['mono','stereo'].includes(stemFormat))throw Error('Enter a track name and format.');
    if(inputUid&&(trackType!=='audio'||!availableInputs.some(i=>i.uid===inputUid&&i.stemFormat===stemFormat)))throw Error('Choose a compatible input.');
    if(arm&&(trackType!=='audio'||!inputUid))throw Error('Choose an audio input before arming.');
    if(color!==null&&(!Number.isInteger(color)||color<0||color>0xffffffff))throw Error('Choose a track color.');
    if(!mayContinue())throw Error('Track creation cancelled.');
    const [track]=await session.newTrack({name,trackType,stemFormat,makeNameUnique:true});
    if(!track)throw Error('LUNA did not return the new track.');
    try{
      const check=()=>{if(!mayContinue())throw Error('Setup cancelled.');this.requireStopped(session);};
      check();
      if(color!==null){await track.color.set(color);if((track.color.value>>>0)!==color)throw Error('Track color was not confirmed.');}
      check();
      if(inputUid){
        await track.inputNodeUid.set(inputUid);
        if(track.inputNodeUid.value!==inputUid)throw Error('Input assignment was not confirmed.');
      }
      check();
      if(arm){
        if(track.inputError.value)throw Error('Check the input before arming.');
        await track.recordEnabled.set(true);
        if(track.recordEnabled.value!==true)throw Error('Record enable was not confirmed.');
      }
      check();
      await session.context.select({trackUids:[track.id]});
      await session.context.lastSelectedTrack.set(track.id);
    }catch(error){throw Error(`Track ${track.name.value||name} was created. ${error.message}`);}
    return track;
  },
  async startAutoGain(session,service,trackId,duration,settle) {
    this.requireStopped(session);
    const track=this.editableTrack(session,trackId);
    if(track.trackType.value!=='audio'||track.supportsAutoGain.value!==true)throw Error('Auto Gain requires a supported hardware input.');
    if(![0,5,10,15,20].includes(duration))throw Error('Choose an Auto Gain duration.');
    if(service.channels.items.some(c=>c.sessionUid.value!==session.uid||c.channelUid.value!==track.id))throw Error('Another Auto Gain channel is active. Stop it in LUNA first.');
    await service.start(track,{duration});
    await settle(()=>!!service.channelFor(track),'Auto Gain start',{refresh:()=>service.channels.reload()});
  },
  async stopAutoGain(session,service,trackId,settle) {
    const channel=service.channels.items.find(c=>c.sessionUid.value===session.uid&&c.channelUid.value===trackId);
    if(!channel)return;
    const target={sessionUid:session.uid,channelUid:trackId};
    await service.stop(target);
    await settle(()=>!service.channelFor(target),'Auto Gain stop',{refresh:()=>service.channels.reload()});
  },
  takeStore(session) { return session.storage.context('com.rmcg.luna_remote.takes'); },
  async saveTakeNotes(session,playlistId,rating,notes) {
    this.requireStopped(session);
    if(!session.playlists.byId(playlistId))throw Error('That take no longer exists.');
    if(!Number.isInteger(rating)||rating<0||rating>5||typeof notes!=='string'||notes.length>2000)throw Error('Choose a rating from 0 to 5 and notes up to 2000 characters.');
    const store=this.takeStore(session);
    await store.load();
    for(const [key,value] of [['rating',rating],['notes',notes]]){
      if(store.value(playlistId,key).value===undefined)await store.add(playlistId,key,value);
      if(store.value(playlistId,key).value!==value)await store.set(playlistId,key,value);
    }
  },
  async auditionPlaylist(session,trackId,playlistId,mayPlay=()=>true){
    this.requireStopped(session);
    const playlist=session.playlists.byId(playlistId);
    if(!playlist||playlist.trackUid.value!==trackId)throw Error('Choose a playlist on this track.');
    await playlist.clips.reload();
    await playlist.clips.membersReady();
    const clipIds=playlist.clips.items.filter(c=>Number.isFinite(c.start.value)&&Number.isFinite(c.stop.value)&&c.start.value<c.stop.value).map(c=>c.id);
    if(!clipIds.length)throw Error('This playlist has no recorded material to audition.');
    await this.auditionTake(session,[{trackId,playlistId,clipIds}],mayPlay);
  },
  async duplicateEmptyTracks(session, trackIds, mayContinue = () => true) {
    this.requireStopped(session);
    if (!trackIds.length) throw Error('Select at least one track.');
    // Validate the entire selection before creating any copies.
    const tracks = [...new Set(trackIds)].map(id => this.editableTrack(session,id))
      .sort((a,b)=>(a.order.value??0)-(b.order.value??0));
    const copies = [];
    let failure;
    try {
      for (const track of tracks) {
        if (!mayContinue()) throw Error('Duplication cancelled.');
        this.requireStopped(session);
        this.editableTrack(session,track.id);
        const copy = await track.duplicate({includeContent:false});
        copies.push(copy);
        if (copy.recordEnabled.value === true) await copy.recordEnabled.set(false);
        if (copy.inputMonitor.value === true) await copy.inputMonitor.set(false);
      }
    } catch (error) {
      failure = error;
    }
    if (copies.length && mayContinue()) {
      await session.context.select({trackUids:copies.map(track=>track.id)});
      await session.context.lastSelectedTrack.set(copies.at(-1).id);
    }
    if (failure) throw Error(`${copies.length} of ${tracks.length} copies created. ${failure.message}`);
    return copies;
  },
  async duplicateEmpty(session, trackId) {
    return (await this.duplicateEmptyTracks(session,[trackId]))[0];
  },
  markerRange(session, inId, outId) {
    const inMarker = session.markers.byId(inId);
    const outMarker = session.markers.byId(outId);
    if (!inMarker || !outMarker) throw Error('Choose a punch-in and punch-out marker.');
    const start = inMarker.location.value;
    const end = outMarker.location.value;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start >= end) throw Error('Punch Out must be later than Punch In.');
    return {start,end};
  },
  async setPunchRange(session, inId, outId, mayContinue = () => true) {
    this.requireStopped(session);
    const range = this.markerRange(session,inId,outId);
    const t = session.transport;
    if (!mayContinue()) throw Error('Punch range cancelled.');
    await t.setLoop(range.start,range.end);
    if (!mayContinue()) throw Error('Punch range cancelled.');
    this.requireStopped(session);
    await t.setPlayStart(range.start);
    if (t.loopStart.value !== range.start || t.loopStop.value !== range.end || t.playStart.value !== range.start) {
      throw Error('LUNA did not confirm the selected punch range.');
    }
    return range;
  },
  async setRollDuration(session, key, value) {
    this.requireStopped(session);
    const parts = typeof value === 'string' && value.split(',');
    if (!['preRoll','postRoll'].includes(key) || !parts || parts.length !== 3 ||
        !parts.every(part => /^\d+$/.test(part) && Number.isSafeInteger(Number(part)))) {
      throw Error('Enter nonnegative whole bars, beats and ticks.');
    }
    const prop = session.transport[key];
    await prop.set(value);
    if (prop.value !== value) throw Error('LUNA did not confirm the roll duration.');
  },
  async recordPunch(session, inId, outId, mayStart = () => true, looping = false, beforeRecord = async () => {}) {
    this.requireStopped(session);
    const problem = this.problems(session);
    if (problem) throw Error(problem);
    const range = await this.setPunchRange(session,inId,outId,mayStart);
    if (!mayStart()) throw Error('Punch recording cancelled.');
    // Use LUNA's own loop recording for repeated takes. A single punch turns Loop off.
    this.requireStopped(session);
    if (session.transport.looping.value !== looping) await session.transport.looping.set(looping);
    if (!mayStart()) throw Error('Punch recording cancelled.');
    this.requireStopped(session);
    const t = session.transport;
    const latest = this.markerRange(session,inId,outId);
    if (latest.start !== range.start || latest.end !== range.end ||
        t.loopStart.value !== range.start || t.loopStop.value !== range.end || t.playStart.value !== range.start ||
        t.looping.value !== looping) throw Error('The markers or transport changed before recording. Check the range.');
    const latestProblem = this.problems(session);
    if (latestProblem) throw Error(latestProblem);
    // LUNA performs the punch using the engine marks. No phone-side timing.
    await beforeRecord(range.start);
    if (!mayStart()) throw Error('Punch recording cancelled.');
    this.requireStopped(session);
    if(t.playStart.value!==range.start||t.loopStart.value!==range.start||t.loopStop.value!==range.end||t.looping.value!==looping||this.problems(session))throw Error('Recording setup changed. Check the range and tracks.');
    await t.record();
  },
  markerTick(session) {
    const t = session.transport;
    return t.playing.value ? t.location.value?.tick : t.playStart.value;
  },
  async createMarker(session, tick, name) {
    const label = typeof name === 'string' ? name.trim() : '';
    if (!label) throw Error('Enter a marker name.');
    if (!Number.isFinite(tick) || !Number.isInteger(tick)) throw Error('Wait for LUNA’s playhead position.');
    const before = new Set(session.markers.items.map(m => m.id));
    const reply = await session.addMarker(tick,label);
    const fresh = session.markers.items.filter(m => !before.has(m.id) && m.location.value === tick && m.name.value === label);
    const confirmed = reply?.rowid !== undefined ? fresh.find(m => String(m.id) === String(reply.rowid)) : undefined;
    if (confirmed) return confirmed;
    if (fresh.length === 1) return fresh[0];
    throw Error('Marker added, but its row could not be identified. Open Markers to edit it.');
  },
  async quickMarker(session, tick) {
    const names = new Set(session.markers.items.map(m => m.name.value));
    let number = 1;
    while (names.has(`Marker ${number}`)) ++number;
    return this.createMarker(session,tick,`Marker ${number}`);
  },
  async editMarker(session,id,name,color) {
    const marker = session.markers.byId(id);
    if (!marker) throw Error('That marker is no longer in the session.');
    const label = typeof name === 'string' ? name.trim() : '';
    if (!label) throw Error('Enter a marker name.');
    if (color !== null && (!Number.isInteger(color) || color < 0 || color > 0xffffffff)) throw Error('Choose a marker color.');
    if (marker.name.value !== label) await marker.rename(label);
    if (color !== null && (marker.color.value >>> 0) !== color) await marker.setColor(color);
  },
  async locate(session, tick) {
    if (session.transport.playing.value || session.transport.recordEnabled.value) throw Error('Stop and exit record before locating.');
    await session.transport.setPlayStart(tick);
  },
  async startRecord(session, maxMinutes, mayStart = () => true, beforeRecord = async () => {}) {
    const t = session.transport;
    if (t.playing.value || t.recordEnabled.value) throw Error('Stop before starting a new recording.');
    const problem = this.problems(session);
    if (problem) throw Error(problem);
    const start = t.playStart.value;
    if (!Number.isFinite(start)) throw Error('Wait for the play start to load.');
    const from=t.loopStart.value,to=t.loopStop.value;
    if(t.looping.value===true&&Number.isFinite(from)&&Number.isFinite(to)&&from<to){
      // A selected loop records full passes from its beginning.
      if(start!==from)await t.setPlayStart(from);
      if(t.playStart.value!==from||t.loopStart.value!==from||t.loopStop.value!==to)throw Error('LUNA did not confirm the loop range.');
    }else{
      await this.prepareRange(session, maxMinutes, start, false);
    }
    if (!mayStart()) throw Error("Recording start cancelled.");
    if (t.playing.value || t.recordEnabled.value) throw Error("Transport changed while preparing. Check the transport and try again.");
    const latestProblem = this.problems(session);
    if (latestProblem) throw Error(latestProblem);
    await beforeRecord(t.playStart.value);
    if (!mayStart()) throw Error('Recording start cancelled.');
    this.requireStopped(session);
    if(this.problems(session))throw Error(this.problems(session));
    await t.record();
  },
  async prepareRange(session, maxMinutes, point, rolling) {
    const t = session.transport;
    const from = t.loopStart.value;
    const to = t.loopStop.value;
    const hasRange = Number.isFinite(from) && Number.isFinite(to) && from < to;
    if (hasRange && from <= point && point < to) return;
    // Respect an explicitly selected range while the transport is moving.
    if (rolling && hasRange) throw Error('The playhead is outside the recording range. Wait until it enters the range or stop and choose another location.');
    if (![10, 30, 60].includes(maxMinutes)) throw Error('Choose a recording range length.');
    const timeline = session.musical.timeline;
    // An empty range cannot gate a native punch. Cover the original play start
    // and current position without seeking or changing the Loop switch.
    const playStart = t.playStart.value;
    const start = rolling && Number.isFinite(playStart) ? Math.min(playStart, point) : point;
    const end = Math.ceil(timeline.tickAtSeconds(timeline.seconds(point) + maxMinutes * 60));
    if (!Number.isFinite(end) || end <= point) throw Error('Could not calculate the recording range.');
    await t.setLoop(start, end);
  },
  async toggleRecord(session, maxMinutes, mayStart = () => true, beforeRecord = async () => {}) {
    const t = session.transport;
    // Disarm the session record switch to punch out. The native SDK command
    // deliberately leaves the playback switch and track arms untouched.
    if (t.recordEnabled.value === true) {
      await t.toggleRecord();
      return;
    }
    if (t.playing.value !== true) return this.startRecord(session, maxMinutes, mayStart, beforeRecord);
    const problem = this.problems(session);
    if (problem) throw Error(problem);
    const point = t.location.value?.tick;
    if (!Number.isFinite(point)) throw Error('Wait for LUNA’s current playhead.');
    await this.prepareRange(session, maxMinutes, point, true);
    if (!mayStart()) throw Error('Punch-in cancelled.');
    if (t.playing.value !== true || t.recordEnabled.value === true) throw Error('Transport changed while preparing. Check the transport and try again.');
    const latestProblem = this.problems(session);
    if (latestProblem) throw Error(latestProblem);
    await beforeRecord(t.location.value?.tick);
    if (!mayStart() || t.playing.value !== true || t.recordEnabled.value === true) throw Error('Punch-in cancelled.');
    if(this.problems(session))throw Error(this.problems(session));
    await t.toggleRecord();
  },
  // Capture the existing active clips so only newly recorded clips are auditioned.
  // Keep IDs, not live model handles, across a recording and playlist refresh.
  async capturePlan(session, start) {
    const t=session.transport;
    const tracks=this.armedTracks(session);
    const entries=await Promise.all(tracks.map(async track=>{
      const playlist=session.playlists.byId(track.playlistUid.value);
      if(!playlist)throw Error('Wait for the active playlist on '+track.name.value+'.');
      await playlist.clips.load();
      await playlist.clips.membersReady();
      return {trackId:track.id,playlistId:playlist.id,
        clips:new Set(playlist.clips.items.map(clip=>clip.id)),
        sources:new Set(playlist.clips.items.map(clip=>clip.sourceUid.value).filter(Boolean)),
        playlists:new Set(this.playlistsFor(session,track).map(p=>p.id))};
    }));
    if(!Number.isFinite(start)||!entries.length)throw Error('Wait for the recording start and armed tracks.');
    return {start,from:t.loopStart.value,to:t.loopStop.value,looping:t.looping.value===true,entries};
  },
  async findRecordedTake(session, plan) {
    await session.playlists.reload();
    await session.playlists.membersReady();
    const results=[];
    for(const entry of plan.entries){
      const track=session.tracks.byId(entry.trackId);
      if(!track)continue;
      const candidates=this.playlistsFor(session,track).filter(p=>p.id===entry.playlistId||!entry.playlists.has(p.id));
      // Native loop recording creates Versions. Prefer the latest version that
      // contains a new recorded clip in this pass's range.
      for(const playlist of candidates.reverse()){
        await playlist.clips.reload();
        await playlist.clips.membersReady();
        const clips=playlist.clips.items.filter(c=>!entry.clips.has(c.id)&&
          !entry.sources.has(c.sourceUid.value)&&Number.isFinite(c.start.value)&&Number.isFinite(c.stop.value)&&
          c.stop.value>c.start.value&&c.stop.value>plan.from&&c.start.value<plan.to);
        if(clips.length){
          results.push({trackId:entry.trackId,playlistId:playlist.id,clipIds:clips.map(c=>c.id),
            start:Math.min(...clips.map(c=>c.start.value)),end:Math.max(...clips.map(c=>c.stop.value))});
          break;
        }
      }
    }
    return results;
  },
  async recordAgain(session, plan, mayStart=()=>true, beforeRecord=async()=>{}) {
    this.requireStopped(session);
    const problem=this.problems(session);
    if(problem)throw Error(problem);
    if(!plan||!Number.isFinite(plan.start)||!Number.isFinite(plan.from)||!Number.isFinite(plan.to)||plan.from>=plan.to)throw Error('Record a take first.');
    const tracks=this.armedTracks(session);
    const prior=new Map(tracks.map(track=>[track.id,track.playlistUid.value]));
    if(!mayStart())throw Error('Record Again cancelled.');
    await this.newPlaylists(session,tracks.map(track=>track.id));
    // Do not start writing audio unless every armed track has a fresh empty lane.
    const fresh=new Map();
    for(const track of tracks){
      await track.reload();
      const lane=session.playlists.byId(track.playlistUid.value);
      if(!lane||lane.id===prior.get(track.id)||lane.trackUid.value!==track.id)throw Error('Check the new playlists before recording again.');
      await lane.clips.load();
      await lane.clips.membersReady();
      if(lane.clips.items.length)throw Error('A new playlist is not empty. Check the tracks before recording.');
      fresh.set(track.id,lane.id);
    }
    const check=()=>{
      if(!mayStart())throw Error('Record Again cancelled. The new playlists are available.');
      this.requireStopped(session);
      if(this.problems(session)||this.armedTracks(session).length!==tracks.length||tracks.some(t=>t.recordEnabled.value!==true||t.playlistUid.value!==fresh.get(t.id)))throw Error('Armed tracks or active playlists changed. Check the new playlists before recording.');
    };
    check();
    const t=session.transport;
    const start=plan.looping?plan.from:Math.max(plan.from,Math.min(plan.start,plan.to-1));
    await t.setLoop(plan.from,plan.to);
    check();
    await t.setPlayStart(start);
    check();
    if(t.looping.value!==plan.looping)await t.looping.set(plan.looping);
    check();
    if(t.playStart.value!==start||t.loopStart.value!==plan.from||t.loopStop.value!==plan.to||t.looping.value!==plan.looping)throw Error('LUNA did not confirm the recording range.');
    await beforeRecord(start);
    check();
    await t.record();
  },
  async auditionTake(session, take, mayPlay=()=>true) {
    this.requireStopped(session);
    if(!take?.length)throw Error('Record a take first.');
    const lanes=[];
    // Validate the whole audition before switching any playlists.
    for(const ref of take){
      const track=this.editableTrack(session,ref.trackId);
      const playlist=session.playlists.byId(ref.playlistId);
      if(!playlist||playlist.trackUid.value!==track.id)throw Error('The recorded playlist is no longer available.');
      await playlist.clips.reload();
      await playlist.clips.membersReady();
      const clips=ref.clipIds.map(id=>playlist.clips.byId(id));
      if(clips.some(c=>!c||!Number.isFinite(c.start.value)||!Number.isFinite(c.stop.value)||c.stop.value<=c.start.value))throw Error('The recorded take has changed or been removed.');
      lanes.push({track,playlist,clips});
    }
    const check=()=>{if(!mayPlay())throw Error('Audition cancelled.');this.requireStopped(session);};
    check();
    for(const {track,playlist} of lanes){
      if(track.playlistUid.value!==playlist.id)await session.setActivePlaylist(track,playlist);
      check();
    }
    const clips=lanes.flatMap(lane=>lane.clips);
    const start=Math.min(...clips.map(c=>c.start.value)),end=Math.max(...clips.map(c=>c.stop.value));
    const t=session.transport;
    await t.setLoop(start,end);
    check();
    await t.setPlayStart(start);
    check();
    if(t.looping.value===true)await t.looping.set(false);
    check();
    if(t.playStart.value!==start||t.loopStart.value!==start||t.loopStop.value!==end||t.looping.value!==false)throw Error('LUNA did not confirm the audition range.');
    await t.play();
  },
  navigationTick(session, mode, value) {
    const timeline=session.musical.timeline;
    const min=session.transport.arrangementStart.value??0;
    let tick;
    if(mode==='bar'){
      const parts=value.trim().split(/\s*[|/.:]\s*|\s+/);
      if(parts.length<1||parts.length>3||!/^[-]?\d+$/.test(parts[0])||parts.slice(1).some(part=>!/^\d+$/.test(part)))throw Error('Enter bar, beat and optional ticks, for example 4 1 234 or 4/1/234.');
      const bar=Number(parts[0]),beat=Number(parts[1]??1),displayTicks=Number(parts[2]??0);
      const offset=displayTicks*Luna.TICKS_PER_DISPLAY_TICK;
      if(![bar,beat,displayTicks,offset].every(Number.isSafeInteger)||beat<1||displayTicks<0)throw Error('Enter a valid bar, beat and tick.');
      tick=timeline.tickAt({bar,beat,tick:offset});
      const pos=timeline.barBeat(tick);
      if(pos.bar!==bar||pos.beat!==beat||pos.tick!==offset)throw Error('That bar, beat or tick is outside the timeline.');
    }else if(mode==='time'){
      const match=/^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(value.trim());
      if(!match||match[1]!==undefined&&Number(match[2])>=60)throw Error('Enter seconds or minutes:seconds, for example 1:25.5.');
      tick=timeline.tickAtSeconds(Number(match[1]??0)*60+Number(match[2]));
    }else{
      const current=session.transport.playStart.value;
      if(!Number.isFinite(current))throw Error('Wait for LUNA’s position.');
      if(mode==='bar-step'){
        const bar=timeline.barBeat(current).bar+value;
        tick=timeline.tickAt({bar});
      }else if(mode==='seconds-step'){
        tick=timeline.tickAtSeconds(Math.max(timeline.seconds(min),timeline.seconds(current)+value));
      }else throw Error('Unknown location.');
    }
    if(!Number.isFinite(tick)||!Number.isSafeInteger(Math.round(tick)))throw Error('Enter a location in range.');
    return Math.max(min,Math.round(tick));
  },
  async jump(session,mode,value){
    this.requireStopped(session);
    await this.locate(session,this.navigationTick(session,mode,value));
  },
  async stop(session) {
    const t = session.transport;
    await t.stop();
    if (t.recordEnabled.value === true) await t.recordEnabled.set(false);
  },
};
globalThis.RemoteLogic = RemoteLogic;
