class RemoteCompView {
  constructor(options){
    this.options=options;
    this.$=id=>document.getElementById('comp-'+id);
    this.panel=this.$('panel');
    this.off=[];this.generation=0;this.lanes=[];this.linked=[];
    this.panel.addEventListener('toggle',()=>{if(this.panel.open)void this.refresh();else this.release();});
    document.getElementById('take-track').addEventListener('change',()=>this.trackChanged());
    document.getElementById('take-version').addEventListener('change',()=>{
      const id=document.getElementById('take-version').value;
      if(this.lanes.some(p=>p.id===id&&!this.group(p)))this.sourceId=id;
      this.draw();
    });
    this.$('range').addEventListener('click',()=>this.setRange(false));
    for(const id of ['start','end'])this.$(id).addEventListener('input',()=>{
      this.dirty=true;this.status('Tap Set Range to use these positions.');this.availability();
    });
    this.$('selection').addEventListener('click',()=>this.setRange(true));
    this.$('target').addEventListener('change',()=>{this.targetId=this.$('target').value;this.draw();});
    this.$('name').addEventListener('input',()=>this.availability());
    this.$('create').addEventListener('click',()=>this.create());
    this.$('promote').addEventListener('click',()=>this.promote());
    this.$('audition').addEventListener('click',()=>this.play(false));
    this.$('recall').addEventListener('click',()=>this.play(true));
    this.$('stop').addEventListener('click',()=>void this.audition?.stop().catch(e=>this.error(e)));
  }

  group(lane){return RemoteComp.group(this.store,lane);}
  active(){return !!(this.audition?.active||this.audition?.restoring);}
  get trackId(){return document.getElementById('take-track').value;}
  get ids(){return [this.trackId,...this.linked];}

  bind(s){
    this.session=s;this.store=RemoteLogic.takeStore(s);
    this.audition=new RemoteComp.Audition(s,()=>this.options.changed(),error=>this.error(error));
    if(this.panel.open)void this.refresh();
  }

  release(){
    ++this.generation;
    this.off.splice(0).forEach(stop=>stop());
    this.loading=false;
  }

  clear(){
    this.release();
    void this.audition?.stop().catch(()=>{});
    this.session=this.store=this.audition=this.range=null;
    this.lanes=[];this.linked=[];this.dirty=false;this.sourceId=this.targetId=this.currentTrack='';
    this.$('lanes').replaceChildren();this.$('tracks').replaceChildren();this.$('target').replaceChildren();
    this.$('start').value=this.$('end').value=this.$('status').textContent='';
    this.$('span').textContent='';
  }

  error(error){this.status(error.message??String(error),true);}
  status(text,error=false){
    this.$('status').textContent=text;this.$('status').classList.toggle('error',error);
  }

  trackChanged(){
    if(this.currentTrack===this.trackId)return;
    this.currentTrack=this.trackId;this.sourceId=this.targetId='';this.linked=[];this.range=null;this.dirty=false;
    this.$('start').value=this.$('end').value=this.$('span').textContent='';
    if(this.panel.open)void this.refresh();
  }

  async refresh(){
    this.release();
    const ticket=this.generation,s=this.session;
    if(!this.panel.open||!s||!this.options.connected())return;
    this.currentTrack=this.trackId;
    const track=s.tracks.byId(this.trackId);
    this.lanes=[];this.loading=true;
    this.availability();
    if(!track||track.trackType.value!=='audio'){
      this.loading=false;this.status('Choose an audio track above.');this.draw();return;
    }
    this.status('Loading playlists…');
    try{
      await this.store.load();
      const lanes=RemoteLogic.playlistsFor(s,track);
      await Promise.all(lanes.map(lane=>RemoteComp.load(lane)));
      if(ticket!==this.generation)return;
      this.lanes=lanes;
      const takes=lanes.filter(lane=>!this.group(lane)),comps=lanes.filter(lane=>this.group(lane));
      const selected=document.getElementById('take-version').value;
      if(!takes.some(p=>p.id===this.sourceId))this.sourceId=takes.find(p=>p.id===selected)?.id??takes.at(-1)?.id;
      if(!comps.some(p=>p.id===this.targetId))this.targetId=comps.find(p=>p.id===track.playlistUid.value)?.id??comps.at(-1)?.id;
      this.off.push(track.playlistUid.onChange(()=>this.draw()),s.playlists.onChange(()=>void this.refresh()));
      for(const lane of lanes){
        this.off.push(lane.name.onChange(()=>this.draw()),lane.compiledClips.onChange(()=>void this.refresh()));
        for(const seg of lane.compiledClips.items){
          for(const prop of [seg.start,seg.stop,seg.clipUid,seg.fadeIn,seg.fadeOut])this.off.push(prop.onChange(()=>this.draw()));
        }
        for(const field of ['rating','notes','compGroup'])this.off.push(this.store.value(lane.id,field).onChange(()=>this.draw()));
      }
      if(!this.range){
        const start=s.context.selectionStart.value,end=s.context.selectionStop.value;
        const clips=takes.flatMap(p=>p.compiledClips.inOrder());
        if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>start)this.setTicks(start,end);
        else if(clips.length)this.setTicks(Math.min(...clips.map(seg=>seg.start.value)),Math.max(...clips.map(seg=>seg.stop.value)));
      }
      this.drawLinked();
      this.status(takes.length?'Choose a take and passage.':'No audio takes available.');
    }catch(error){if(ticket===this.generation)this.error(error);}
    finally{if(ticket===this.generation){this.loading=false;this.draw();}}
  }

  drawLinked(){
    const s=this.session;
    const tracks=RemoteLogic.recordTracks(s).filter(t=>t.trackType.value==='audio'&&t.id!==this.trackId);
    this.linked=this.linked.filter(id=>tracks.some(t=>t.id===id));
    this.$('tracks').replaceChildren(...tracks.map(track=>{
      const label=document.createElement('label'),input=document.createElement('input');
      label.className='inline-check';input.type='checkbox';input.checked=this.linked.includes(track.id);
      input.addEventListener('change',()=>{
        this.linked=input.checked?[...this.linked,track.id]:this.linked.filter(id=>id!==track.id);
        this.draw();
      });
      label.append(input,track.name.value||track.id);return label;
    }));
  }

  setTicks(start,end){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start)throw Error('Choose a positive time range.');
    const timeline=this.session.musical.timeline;
    this.range={start,end};this.dirty=false;
    this.$('start').value=timeline.formatBarBeat(start);this.$('end').value=timeline.formatBarBeat(end);
    this.$('span').textContent=timeline.formatBarBeat(start)+' → '+timeline.formatBarBeat(end)+' · '+(timeline.seconds(end)-timeline.seconds(start)).toFixed(2)+' sec';
  }

  setRange(selection){
    const s=this.session;
    if(!s)return;
    try{
      const tick=id=>RemoteLogic.navigationTick(s,'bar',this.$(id).value);
      this.setTicks(selection?s.context.selectionStart.value:tick('start'),selection?s.context.selectionStop.value:tick('end'));
      this.status('Range set.');this.draw();
    }catch(error){this.error(error);}
  }

  draw(){
    const s=this.session;
    if(!s||!this.panel.open)return;
    const target=this.$('target'),comps=this.lanes.filter(p=>this.group(p));
    target.replaceChildren(new Option('Choose comp',''),...comps.map(p=>new Option(p.name.value||p.id,p.id)));
    target.value=this.targetId??'';
    const source=this.lanes.find(p=>p.id===this.sourceId);
    const rows=this.lanes.map(lane=>{
      const button=document.createElement('button'),label=document.createElement('span'),bar=document.createElement('span');
      const isComp=!!this.group(lane),active=lane.id===s.tracks.byId(this.trackId)?.playlistUid.value;
      const rating=this.store.value(lane.id,'rating').value;
      button.className='comp-lane';button.type='button';button.dataset.lane=lane.id;
      button.setAttribute('aria-pressed',String(isComp?lane.id===this.targetId:lane.id===this.sourceId));
      const version='V'+lane.version.value;
      const name=lane.name.value||version;
      label.textContent=(isComp?'Comp · '+name:name===version?version:version+' · '+name)+
        (active?' · Active':'')+(rating>0?' · '+'★'.repeat(Math.min(5,rating)):'');
      bar.className='comp-strip';
      const range=this.range;
      if(range)for(const seg of lane.compiledClips.inOrder()){
        const start=Math.max(range.start,seg.start.value),end=Math.min(range.end,seg.stop.value);
        if(end<=start)continue;
        const block=document.createElement('span');
        block.style.left=100*(start-range.start)/(range.end-range.start)+'%';
        block.style.width=100*(end-start)/(range.end-range.start)+'%';
        block.className=isComp?'comp-copy':'comp-take';
        block.textContent=lane.clips.byId(seg.clipUid.value)?.name.value??'';
        bar.append(block);
      }
      button.append(label,bar);
      const notes=this.store.value(lane.id,'notes').value;
      if(notes){const note=document.createElement('small');note.textContent=notes;button.append(note);}
      button.addEventListener('click',()=>{
        if(isComp)this.targetId=lane.id;
        else{
          this.sourceId=lane.id;
          const select=document.getElementById('take-version');
          select.value=lane.id;select.dispatchEvent(new Event('change'));
        }
        this.draw();
      });
      return button;
    });
    this.$('lanes').replaceChildren(...rows);
    if(this.linked.length&&source){
      const names=this.linked.map(id=>s.tracks.byId(id)?.name.value??id);
      this.status('V'+source.version.value+' on '+names.join(', ')+' and the primary track.');
    }
    this.availability();
  }

  availability(){
    if(!this.panel.open)return;
    const s=this.session,enabled=!!s&&this.options.idle()&&!this.loading&&!this.active()&&!s.readOnly.value&&!!this.lanes.length;
    const source=!!this.sourceId&&!!this.range&&!this.dirty,target=!!this.targetId;
    for(const id of ['range','selection','target','start','end','name'])this.$(id).disabled=!enabled;
    this.$('create').disabled=!enabled||!this.$('name').value.trim();
    this.$('audition').disabled=!enabled||!source;
    this.$('recall').disabled=!enabled||!target||!this.range||this.dirty;
    this.$('promote').disabled=!enabled||!source||!target;
    this.$('stop').disabled=!this.audition?.active;
    for(const el of this.panel.querySelectorAll('.comp-lane,#comp-tracks input'))el.disabled=!enabled;
  }

  action(label,fn){
    this.options.action(async(s,valid)=>{
      if(s!==this.session||!valid())return;
      try{await fn(s,valid);}
      catch(error){if(s===this.session)this.error(error);throw error;}
    },label);
  }

  create(){
    const ids=this.ids,name=this.$('name').value;
    this.action('New Comp',async(s,valid)=>{
      const lanes=await RemoteComp.create(s,this.store,ids,name,valid);
      if(s!==this.session)return;
      this.targetId=lanes[0].id;
      await this.refresh();
      this.status('Created '+name+' on '+ids.length+' track'+(ids.length===1?'':'s')+'.');
    });
  }

  promote(){
    const ids=this.ids,source=this.sourceId,target=this.targetId,range=this.range;
    this.action('Promote to Comp',async(s,valid)=>{
      const clips=await RemoteComp.promote(s,this.store,ids,source,target,range,valid);
      if(s!==this.session)return;
      await this.refresh();
      this.status('Promoted '+clips.length+' audio piece'+(clips.length===1?'':'s')+' to the comp.');
    });
  }

  play(comp){
    const id=comp?this.targetId:this.sourceId,range=this.range;
    const track=this.session.tracks.byId(this.trackId),lane=this.session.playlists.byId(id);
    if(!track||!lane||!range)return;
    this.action('Audition Range',async(s,valid)=>{
      const linked=this.linked.map(id=>{
        const companion=RemoteLogic.editableTrack(s,id);
        const takes=RemoteLogic.playlistsFor(s,companion).filter(p=>comp?this.group(p)===this.group(lane):
          !this.group(p)&&p.version.value===lane.version.value);
        if(takes.length!==1)throw Error('Choose a matching take or comp on every linked track.');
        return {track:companion,lane:takes[0]};
      });
      await this.audition.play(track,lane,range,valid,linked,comp);
      if(s===this.session)this.status('Auditioning '+(lane.name.value||'take')+' on '+(linked.length?linked.length+1+' tracks':track.name.value)+'.');
    });
  }
}
