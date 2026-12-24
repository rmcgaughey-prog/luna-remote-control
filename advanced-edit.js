// Native edits are restricted to the active, fully visible playlist pieces.
globalThis.AdvancedEdit=(()=>{
  const validTick=Number.isSafeInteger;
  const intersects=(clip,start,stop)=>clip.start.value<stop&&clip.stop.value>start;
  const check=(s,valid)=>{
    if(s.disposed||s.readOnly.value||!valid())throw Error('The session or edit target changed.');
    RemoteLogic.requireStopped(s);
  };
  async function load(lane){
    await Promise.all([lane.clips,lane.compiledClips].map(async list=>{
      await list.reload();await list.membersReady();
    }));
  }
  async function rangeEdit(s,ids,start,stop,operation,valid,fadeMs=10){
    check(s,valid);
    if(!ids.length||!validTick(start)||!validTick(stop)||start<0||stop<=start)throw Error('Choose tracks and a positive range.');
    if(!['duplicate','clear','fades','consolidate'].includes(operation))throw Error('Unknown range edit.');
    const tracks=[...new Set(ids)].map(id=>RemoteLogic.editableTrack(s,id));
    await s.groups.load();
    for(const g of s.groups.items){
      if(!g.attributes.value?.includes('edit'))continue;
      await g.membersLoaded();
      const members=g.members.value??[];
      if(members.some(id=>ids.includes(id))&&members.some(id=>!ids.includes(id)))throw Error('Include all tracks in the edit group.');
    }
    const plans=[];
    for(const track of tracks){
      const lane=s.playlistFor(track);
      if(!lane||lane.frozen.value||track.trackType.value!=='audio')throw Error('Choose editable audio playlists.');
      await load(lane);
      const clips=lane.clips.items.filter(clip=>intersects(clip,start,stop));
      if(!clips.length)throw Error('The range contains no audio on '+track.name.value+'.');
      if(operation==='duplicate'&&lane.clips.items.some(clip=>intersects(clip,stop,stop+(stop-start))))throw Error('The repeat would overlap existing audio. Choose an empty destination.');
      for(const clip of clips){
        const parts=lane.compiledClips.ofClip(clip.id);
        if(clip.clipType.value!=='audio'||parts.length!==1||parts[0].start.value!==clip.start.value||parts[0].stop.value!==clip.stop.value||
          clip.start.value<start||clip.stop.value>stop||lane.clips.items.some(other=>other!==clip&&intersects(other,clip.start.value,clip.stop.value))){
          throw Error('Select whole, unobscured audio clips. A hidden layer or partial clip is in the range.');
        }
        if(operation==='fades'&&(parts[0].reportsFades.value===false||parts[0].fadeIn.value||parts[0].fadeOut.value||
          !Number.isFinite(fadeMs)||fadeMs<=0||fadeMs>1000||2*fadeMs/1000>s.musical.timeline.seconds(clip.stop.value)-s.musical.timeline.seconds(clip.start.value)))throw Error('Choose shorter fades on clips without existing fades.');
      }
      plans.push({track,lane,clips:clips.map(clip=>({id:clip.id,start:clip.start.value,stop:clip.stop.value,uid:clip.sourceUid.value,offset:clip.sourceStart.value}))});
    }
    check(s,valid);
    const ctx=s.context;
    await ctx.refreshSelection();
    const saved=ctx.snapshot();
    try{
      if(operation==='fades'){
        await s.transaction('Batch Fades',async()=>{
          for(const {lane,track} of plans){
            check(s,valid);
            if(track.playlistUid.value!==lane.id)throw Error('The active playlist changed.');
            await lane.addFades({startTick:start,stopTick:stop,lengthNs:Math.round(fadeMs*1e6),shape:'equal_power'});
          }
        });
      }else{
        await s.selectTimeline({tracks,startTick:start,stopTick:stop});
        await ctx.refreshSelection();
        check(s,valid);
        const actual=ctx.selectionTracks.value??[];
        if(actual.length!==tracks.length||!tracks.every(t=>actual.includes(t.id))||ctx.selectionStart.value!==start||ctx.selectionStop.value!==stop||
          plans.some(p=>p.track.playlistUid.value!==p.lane.id))throw Error('LUNA selected a different range or track set.');
        await ctx[operation]();
      }
    }finally{if(!s.disposed)await ctx.restore(saved);}
    const verify=()=>plans.every(({lane,clips})=>{
      const items=lane.compiledClips.inOrder();
      if(operation==='clear')return !items.some(seg=>intersects(seg,start,stop));
      if(operation==='consolidate')return items.some(seg=>seg.start.value===start&&seg.stop.value===stop&&!clips.some(c=>c.id===seg.clipUid.value));
      if(operation==='fades')return clips.every(c=>items.some(seg=>seg.clipUid.value===c.id&&seg.fadeIn.value&&seg.fadeOut.value));
      return clips.every(c=>items.some(seg=>seg.start.value===c.start+(stop-start)&&seg.stop.value===c.stop+(stop-start)&&
        lane.clips.byId(seg.clipUid.value)?.sourceUid.value===c.uid&&lane.clips.byId(seg.clipUid.value)?.sourceStart.value===c.offset));
    });
    await Promise.all(plans.map(p=>load(p.lane)));
    await Luna.settle(verify,'Verify '+operation,{timeoutMs:operation==='consolidate'?30000:3000,refresh:()=>Promise.all(plans.map(p=>load(p.lane)))});
    return plans.reduce((count,p)=>count+p.clips.length,0);
  }

  function target(item){
    return {trackId:item.track.id,laneId:item.lane.id,clipId:item.clip.id,start:item.seg.start.value,stop:item.seg.stop.value};
  }
  const capture=(s,item)=>Quantize.host.capture(s,{target:target(item),fresh:true});
  async function noteEdit(s,item,snapshot,id,draft,operation,valid){
    check(s,valid);
    const fresh=await capture(s,item);
    if(snapshot.fingerprint!==fresh.fingerprint)throw Error('The notes changed. Reload the piano roll.');
    const clip=item.clip,old=operation==='add'?undefined:fresh.notes.find(row=>row.id===id);
    if(operation!=='add'&&(!old||!old.eligible))throw Error('Select a complete visible note.');
    const {pitch,start,stop,velocity}=draft;
    const channel=old?.channel??0;
    if(operation==='add'||operation==='apply'){
      if(![pitch,start,stop,velocity].every(validTick)||pitch<0||pitch>127||velocity<1||velocity>127||
        start<fresh.target.start||stop>fresh.target.stop||stop<=start)throw Error('Keep the note inside the visible clip, with pitch 0–127 and velocity 1–127.');
      if(clip.midi.notes.items.some(n=>n.rowid!==old?.id&&n.channel===channel&&n.pitch===pitch&&
        n.startTick+clip.start.value<stop&&(n.stopTick===undefined||n.stopTick+clip.start.value>start)))throw Error('This would overlap a note of the same pitch and channel.');
    }
    check(s,valid);
    if(operation==='delete')await clip.midi.deleteNotes([id]);
    else if(operation==='mute')await clip.midi.setMuted([id],!old.muted);
    else if(old&&old.start===start&&old.stop===stop&&old.pitch===pitch){
      if(old.velocity!==velocity)await clip.midi.setVelocity(id,velocity);
    }else{
      if(old?.muted)throw Error('Unmute the note before changing pitch or timing.');
      const ctx=s.context;
      await ctx.refreshSelection();
      const saved=ctx.snapshot(),previous=ctx.notes;
      check(s,valid);
      await s.transaction(old?'Edit MIDI Note':'Add MIDI Note',async()=>{
        try{
          if(old)await clip.midi.deleteNotes([id]);
          check(s,valid);
          const offset=clip.start.value;
          await clip.addMidi([{tick:start-offset,status:0x90|channel,data1:pitch,data2:velocity},
            {tick:stop-offset,status:old?.offStatus??(0x80|channel),data1:pitch,data2:old?.release??0}]);
        }finally{await ctx.restore(saved);}
      });
      await clip.midi.refresh();
      const note=clip.midi.notes.items.find(n=>n.pitch===pitch&&n.channel===channel&&n.startTick+clip.start.value===start&&n.stopTick+clip.start.value===stop&&n.velocity===velocity);
      if(!note)throw Error('LUNA did not confirm the edited note. Check Undo.');
      if(old&&previous.some(g=>g.playlist_uid===item.lane.id&&g.notes.some(n=>n[3]===id))){
        const selection=previous.map(g=>({playlist_uid:g.playlist_uid,notes:g.notes.map(n=>g.playlist_uid===item.lane.id&&n[3]===id?[pitch,start,stop,note.rowid]:n)}));
        const rows=selection.flatMap(g=>g.notes);
        await ctx.restore({selection_notes:selection,selection_start:Math.min(...rows.map(n=>n[1])),selection_stop:Math.max(...rows.map(n=>n[2]))});
      }
      return note.rowid;
    }
    await clip.midi.refresh();
    return operation==='delete'?null:id;
  }

  function sourceTick(timeline,clip,ns){
    const start=clip.start.value;
    const points=[[start,clip.sourceStart.value],...clip.warps.markers.map(w=>[start+w.start,w.sourceStart]),[clip.stop.value,clip.sourceStop.value]];
    for(let i=1;i<points.length;i++){
      const [left,from]=points[i-1],[right,to]=points[i];
      if(ns>=from&&ns<=to&&to>from){
        const a=timeline.seconds(left),b=timeline.seconds(right);
        return Math.round(timeline.tickAtSeconds(a+(b-a)*(ns-from)/(to-from)));
      }
    }
  }

  async function warp(s,item,at,to,marker,valid){
    check(s,valid);
    const clip=item.clip,warps=clip.warps,start=clip.start.value;
    await warps.reload();
    if(!validTick(at)||!validTick(to)||at<=start||at>=clip.stop.value||to<=start||to>=clip.stop.value)throw Error('Keep both positions inside the clip.');
    const previous=marker&&warps.markers.find(w=>w.rowid===marker.rowid&&w.start===marker.start&&w.sourceStart===marker.sourceStart);
    if(marker&&!previous)throw Error('The marker changed. Reload it.');
    const ns=previous?.sourceStart??(await clip.sourceRangeAt(at,at)).sourceStartNs;
    if(ns<=clip.sourceStart.value||ns>=clip.sourceStop.value||warps.markers.some(w=>w.rowid!==previous?.rowid&&
      (Math.abs(w.sourceStart-ns)<=Luna.WARP_TRANSIENT_ZONE_NS||(w.sourceStart-ns)*(start+w.start-to)<=0)))throw Error('This would cross or collide with a warp marker.');
    check(s,valid);
    const result=await warps.set({start:to-start,sourceStart:ns,...(previous?{rowid:previous.rowid}:{})});
    if(result.start!==to-start||result.sourceStart!==ns)throw Error('LUNA placed a different warp marker. Check the clip.');
    return result;
  }
  return {rangeEdit,capture,noteEdit,sourceTick,warp,check};
})();
