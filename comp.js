// A comp destination must have been created by this tool. Native playlist IDs
// survive a rename, whereas a name or version alone can refer to an original take.
globalThis.RemoteComp=(()=>{
  const field='compGroup';
  const group=(store,lane)=>store?.value(lane.id,field).value;
  const audio=(s,id)=>{
    const track=RemoteLogic.editableTrack(s,id);
    if(track.trackType.value!=='audio')throw Error('Choose an audio track.');
    return track;
  };
  function check(s,valid){
    if(!valid()||s.disposed||s.readOnly.value)throw Error('The session changed. Try again.');
    RemoteLogic.requireStopped(s);
  }
  async function load(lane,refresh=false){
    await Promise.all([lane.clips,lane.compiledClips].map(async list=>{
      await (refresh?list.reload():list.load());
      await list.membersReady();
    }));
    return lane.compiledClips.inOrder();
  }
  function pieces(lane,range){
    const items=lane.compiledClips.inOrder()
      .filter(seg=>seg.stop.value>range.start&&seg.start.value<range.end)
      .map(seg=>({seg,clip:lane.clips.byId(seg.clipUid.value),
        start:Math.max(range.start,seg.start.value),end:Math.min(range.end,seg.stop.value)}));
    let position=range.start;
    for(const item of items){
      if(item.start!==position||!item.clip||item.clip.clipType.value!=='audio'||item.clip.muted.value||
         !item.clip.sourceUid.value||item.seg.needsRender.value)throw Error('Choose a continuous, rendered audio passage on every selected take.');
      position=item.end;
    }
    if(position!==range.end)throw Error('The selection includes a gap. Shorten the passage or choose a different take.');
    return items;
  }
  async function create(s,store,ids,name,valid){
    check(s,valid);
    if(!name.trim()||!ids.length)throw Error('Choose tracks and give the comp a name.');
    const tracks=[...new Set(ids)].map(id=>audio(s,id));
    await s.groups.load();
    for(const g of s.groups.items){
      if(!g.attributes.value?.includes('edit'))continue;
      await g.membersLoaded();
      const members=g.members.value??[];
      if(members.some(id=>ids.includes(id))&&members.some(id=>!ids.includes(id)))throw Error('Include all edit-grouped tracks before creating a comp.');
    }
    const before=new Set(s.playlists.items.map(p=>p.id));
    check(s,valid);
    await RemoteLogic.newPlaylists(s,tracks.map(t=>t.id));
    const lanes=tracks.map(track=>s.playlists.byId(track.playlistUid.value));
    if(lanes.some((lane,i)=>!lane||before.has(lane.id)||lane.trackUid.value!==tracks[i].id))throw Error('LUNA did not confirm the new playlists.');
    const id=crypto.randomUUID();
    for(const lane of lanes){
      check(s,valid);
      await load(lane,true);
      if(lane.clips.items.length)throw Error('The new playlist is not empty.');
      await RemoteLogic.renamePlaylist(s,lane.id,name.trim());
      await store.add(lane.id,field,id);
    }
    return lanes;
  }
  function pairs(s,store,ids,sourceId,destinationId){
    const source=s.playlists.byId(sourceId),destination=s.playlists.byId(destinationId);
    const key=destination&&group(store,destination);
    if(!source||!destination||!key||source.trackUid.value!==ids[0]||destination.trackUid.value!==ids[0])throw Error('Choose a take and a comp on this track.');
    return ids.map(id=>{
      const track=audio(s,id),lanes=RemoteLogic.playlistsFor(s,track);
      const from=lanes.filter(p=>p.version.value===source.version.value&&!group(store,p));
      const to=lanes.filter(p=>group(store,p)===key);
      if(from.length!==1||to.length!==1||from[0].frozen.value||to[0].frozen.value)throw Error('Each track needs a matching take version and a comp created together.');
      return {track,from:from[0],to:to[0]};
    });
  }
  async function promote(s,store,ids,sourceId,destinationId,range,valid){
    check(s,valid);
    const targets=pairs(s,store,ids,sourceId,destinationId),plan=[];
    if(!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||range.start<0||range.end<=range.start)throw Error('Enter a valid passage.');
    for(const pair of targets){
      await Promise.all([load(pair.from,true),load(pair.to,true)]);
      for(const part of pieces(pair.from,range)){
        const {clip,seg,start,end}=part;
        const source=await clip.sourceRangeAt(start,end);
        if(source.sourceStartNs<0||source.sourceStopNs<=source.sourceStartNs)throw Error('Invalid audio source bounds.');
        const complex=clip.warps.markers.length>0||(await clip.fadeRows()).length>0||!!seg.fadeIn.value||!!seg.fadeOut.value||
          clip.start.value!==seg.start.value||clip.stop.value!==seg.stop.value;
        plan.push({...part,...source,pair,complex,uid:clip.sourceUid.value,gain:clip.gain.value});
      }
    }
    check(s,valid);
    if(plan.length>1&&plan.some(p=>p.complex))throw Error('For fades, warps or layered clips, promote one visible piece at a time.');
    const made=[];
    if(plan.length===1&&plan[0].complex){
      const item=plan[0];
      made.push(await item.seg.copyRange(item.start,item.end,{playlistUid:item.pair.to.id,toTick:item.start}));
    }else{
      // copyRange waits for published markers, so never nest it inside a batch.
      await s.transaction('Promote to Comp',async()=>{
        for(const item of plan){
          check(s,valid);
          const {pair,clip,start,end,sourceStartNs,sourceStopNs}=item;
          made.push(await s.insertClip({playlistUid:pair.to.id,copyOf:clip,startTick:start,stopTick:end,sourceStartNs,sourceStopNs}));
        }
      });
    }
    for(const pair of targets)await load(pair.to,true);
    for(const [i,item] of plan.entries()){
      const copy=item.pair.to.clips.byId(made[i].id);
      const visible=item.pair.to.compiledClips.ofClip(made[i].id);
      if(!copy||copy.sourceUid.value!==item.uid||copy.sourceStart.value!==item.sourceStartNs||
        copy.sourceStop.value!==item.sourceStopNs||copy.gain.value!==item.gain||
        !visible.some(seg=>seg.start.value===item.start&&seg.stop.value===item.end)){
        throw Error('LUNA could not verify the copied passage. Check the comp before continuing.');
      }
    }
    return made;
  }

  class Audition {
    constructor(s,changed,report){this.s=s;this.changed=changed;this.report=report;}
    async play(track,lane,range,valid,linked=[],allowGaps=false){
      const s=this.s,t=s.transport;
      check(s,valid);
      if(this.active||this.restoring)throw Error('Finish the current audition first.');
      const lanes=[{track,lane},...linked];
      for(const item of lanes){
        audio(s,item.track.id);
        if(item.lane.trackUid.value!==item.track.id||item.lane.frozen.value)throw Error('The selected take is unavailable.');
        const segments=await load(item.lane,true);
        if(!allowGaps)pieces(item.lane,range);
        else if(!segments.some(seg=>seg.start.value<range.end&&seg.stop.value>range.start))throw Error('This comp is empty in the selected range.');
        item.prior=item.track.playlistUid.value;
      }
      check(s,valid);
      const state=this.active={lanes,loop:t.looping.value,playStart:t.playStart.value,range};
      this.changed();
      try{
        for(const item of lanes){
          check(s,valid);
          if(item.prior!==item.lane.id)await s.setActivePlaylist(item.track,item.lane);
        }
        check(s,valid);
        if(state.loop)await t.looping.set(false);
        check(s,valid);
        await t.setPlayStart(range.start);
        check(s,valid);
        if(t.playStart.value!==range.start||t.looping.value!==false)throw Error('LUNA did not confirm the audition start.');
        const finish=()=>void this.stop().catch(this.report);
        const location=t.location.onChange(()=>{
          if(this.active===state&&t.playing.value&&t.location.value?.tick>=range.end)finish();
        });
        const playing=t.playing.onChange(()=>{if(this.active===state&&t.playing.value===false)finish();});
        state.release=()=>{location();playing();};
        await t.play();
      }catch(error){await this.stop();throw error;}
    }
    async stop(){
      if(this.restoring)return this.restoring;
      const state=this.active;
      if(!state)return;
      this.active=null;state.release?.();
      const s=this.s,t=s.transport;
      this.restoring=(async()=>{
        if(s.disposed||t.recordEnabled.value||t.punchedIn.value||t.countingIn.value)return;
        if(t.playing.value)await t.stop();
        if(s.disposed||t.playing.value||t.recordEnabled.value||t.punchedIn.value||t.countingIn.value)return;
        for(const item of state.lanes){
          if(s.disposed||t.playing.value||t.recordEnabled.value||t.punchedIn.value||t.countingIn.value)return;
          if(item.track.playlistUid.value===item.lane.id&&item.prior!==item.lane.id&&s.playlists.byId(item.prior))await s.setActivePlaylist(item.track,item.prior);
        }
        if(state.loop&&t.looping.value===false)await t.looping.set(true);
        if(t.playStart.value===state.range.start&&Number.isSafeInteger(state.playStart))await t.setPlayStart(state.playStart);
      })();
      try{await this.restoring;}finally{this.restoring=null;this.changed();}
    }
  }
  return {group,load,pieces,create,pairs,promote,Audition};
})();
