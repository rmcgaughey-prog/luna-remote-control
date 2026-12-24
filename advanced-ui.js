class RemoteAdvanced {
  constructor(timeline){
    this.timeline=timeline;
    this.$=id=>timeline.$('advanced-'+id);
    this.generation=0;
    this.off=[];
    this.$('range').addEventListener('toggle',()=>this.renderRange());
    for(const id of ['timeline-snap','timeline-modifier'])timeline.$(id).addEventListener('change',()=>this.drawRoll());
    this.$('use').addEventListener('click',()=>this.useRange(false));
    this.$('piece').addEventListener('click',()=>this.useRange(true));
    this.$('snap').addEventListener('click',()=>this.snapRange());
    for(const key of ['select','duplicate','clear','consolidate','fades'])this.$(key).addEventListener('click',()=>this.rangeAction(key));
    this.$('range').addEventListener('input',()=>{this.confirm=null;});
    for(const key of ['audio','midi'])this.$(key).addEventListener('toggle',()=>this.refresh());
    this.$('lane').addEventListener('change',()=>this.refresh());
    this.$('points').addEventListener('change',()=>this.pickPoint());
    for(const key of ['set','move','remove'])this.$(key).addEventListener('click',()=>this.pointAction(key));
    this.$('warps').addEventListener('change',()=>this.pickWarp());
    this.$('scan').addEventListener('click',()=>void this.scan());
    this.$('transients').addEventListener('change',()=>this.pickTransient());
    this.$('jump').addEventListener('click',()=>{
      const tick=Number(this.$('transients').value);
      if(!this.$('transients').value)return;
      this.timeline.cursor=tick;this.timeline.start=Math.max(0,tick-this.timeline.span()/4);
      this.timeline.$('timeline-follow').setAttribute('aria-pressed','false');this.timeline.schedule();
    });
    this.$('align').addEventListener('click',()=>this.warp(false));
    this.$('delete-warp').addEventListener('click',()=>this.warp(true));
    this.$('notes').addEventListener('change',()=>this.pickNote(this.$('notes').value));
    for(const key of ['add','apply','mute','delete'])this.$(key).addEventListener('click',()=>this.noteAction(key));
    for(const [key,delta] of [['up',1],['down',-1]]){
      this.$(key).addEventListener('click',()=>{this.$('pitch').value=Number(this.$('pitch').value)+delta;this.noteAction('apply');});
    }
    for(const key of ['base','zoom'])this.$(key).addEventListener('change',()=>this.drawRoll());
    for(const [key,delta] of [['next',1],['prev',-1]])this.$(key).addEventListener('click',()=>{
      this.page+=delta;this.drawRoll();
    });
    const roll=this.$('roll');
    roll.addEventListener('pointerdown',event=>this.startDrag(event));
    roll.addEventListener('pointerup',event=>this.finishDrag(event));
    roll.addEventListener('pointercancel',()=>{this.drag=null;});
  }

  get session(){return this.timeline.session;}
  get item(){return this.timeline.selected();}
  tick(key){return RemoteLogic.navigationTick(this.session,'bar',this.$(key).value);}
  display(tick){return this.timeline.map().formatBarBeat(tick);}
  status(text,error=false){
    this.$('status').textContent=text;this.$('status').classList.toggle('error',error);
  }

  clear(){
    ++this.generation;
    this.off.splice(0).forEach(stop=>stop());
    this.snapshot=this.automation=this.marker=this.drag=this.confirm=null;
    this.key=this.trackKey=this.noteId=null;this.page=0;
    this.$('roll').replaceChildren();
    for(const id of ['notes','transients','warps','points','tracks'])this.$(id).replaceChildren();
    for(const id of ['start','end','on','off','pitch','velocity','from','to','value','point-time'])this.$(id).value='';
    this.status('');
  }

  render(item,idle){
    const audio=item?.clip.clipType.value==='audio',midi=item?.clip.clipType.value==='midi';
    this.$('audio').hidden=!audio;this.$('midi').hidden=!midi;
    const key=item?JSON.stringify([item.lane.id,item.clip.id,item.seg.start.value,item.seg.stop.value]):null;
    if(key!==this.key){
      this.key=key;this.page=0;this.noteId=null;this.marker=null;
      this.$('transients').replaceChildren(new Option('Read source analysis',''));
      this.refresh();
    }
    if(this.$('range').open)this.renderRange();
    const enabled=idle&&!this.session.readOnly.value;
    for(const key of ['select','duplicate','clear','consolidate','fades','snap','use'])this.$(key).disabled=!enabled;
    this.$('piece').disabled=!enabled||!audio;
    const available=enabled&&this.timeline.editablePiece(item)&&this.timeline.isolatedPiece(item);
    for(const id of ['set','move','remove','align','delete-warp'])this.$(id).disabled=!available||!audio;
    this.$('scan').disabled=!audio;
    this.$('jump').disabled=!audio||!this.$('transients').value;
    const editable=available&&midi&&!!this.snapshot&&item.track.comments.value!=='Managed Shape click by com.rmcg.subdivision-click';
    this.$('add').disabled=!editable;
    for(const key of ['apply','mute','delete','down','up'])this.$(key).disabled=!editable||this.noteId===null;
  }

  renderRange(){
    const tracks=this.timeline.availableTracks().filter(t=>t.trackType.value==='audio');
    const key=JSON.stringify(tracks.map(t=>[t.id,t.name.value]));
    if(key===this.trackKey)return;
    this.trackKey=key;
    const select=this.$('tracks'),selected=Array.from(select.selectedOptions,item=>item.value);
    select.replaceChildren(...tracks.map(t=>new Option(t.name.value||t.id,t.id)));
    for(const option of select.options)option.selected=selected.includes(option.value);
  }

  useRange(piece){
    const item=this.item,ctx=this.session.context;
    const start=piece?item?.seg.start.value:ctx.selectionStart.value,stop=piece?item?.seg.stop.value:ctx.selectionStop.value;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(stop)||stop<=start)return this.status('Choose a non-empty range.',true);
    const ids=piece?[item.track.id]:ctx.selectionTracks.value??[];
    this.$('start').value=this.display(start);this.$('end').value=this.display(stop);
    for(const option of this.$('tracks').options)option.selected=ids.includes(option.value);
    this.confirm=null;
  }

  snapRange(){
    try{
      const start=this.timeline.snap(this.tick('start')),stop=this.timeline.snap(this.tick('end'));
      if(stop<=start)throw Error('Use a finer grid to keep the range open.');
      this.$('start').value=this.display(start);this.$('end').value=this.display(stop);this.confirm=null;
    }catch(error){this.status(error.message,true);}
  }

  rangeAction(operation){
    const ids=Array.from(this.$('tracks').selectedOptions,item=>item.value);
    let start,stop;
    try{start=this.tick('start');stop=this.tick('end');if(!ids.length||stop<=start)throw Error('Choose tracks and a positive range.');}
    catch(error){return this.status(error.message,true);}
    const key=JSON.stringify([ids,start,stop,operation]);
    if(['clear','consolidate'].includes(operation)&&this.confirm!==key){
      this.confirm=key;return this.status('Tap '+operation+' again to confirm on '+ids.length+' track(s).');
    }
    this.confirm=null;
    this.run('Range '+operation,async(s,valid)=>{
      if(operation==='select'){
        await s.selectTimeline({tracks:ids.map(id=>RemoteLogic.editableTrack(s,id)),startTick:start,stopTick:stop});
        await s.context.refreshSelection();
        if(s.context.selectionStart.value!==start||s.context.selectionStop.value!==stop)throw Error('LUNA did not confirm the range.');
      }else await AdvancedEdit.rangeEdit(s,ids,start,stop,operation,valid,Number(this.$('fade').value));
    });
  }

  run(label,fn){
    const s=this.session,key=this.key;
    this.timeline.edit(label,async valid=>{
      const current=()=>valid()&&s===this.session&&key===this.key;
      try{
        AdvancedEdit.check(s,current);
        await fn(s,current);
        if(s===this.session)this.status(label+' complete.');
      }catch(error){if(s===this.session)this.status(error.message,true);throw error;}
      finally{if(s===this.session)this.refresh();}
    });
  }

  async refresh(){
    const ticket=++this.generation,item=this.item,s=this.session;
    this.off.splice(0).forEach(stop=>stop());
    this.snapshot=this.automation=null;
    if(!item||!s)return;
    const current=()=>ticket===this.generation&&this.session===s;
    try{
      if(item.clip.clipType.value==='midi'&&this.$('midi').open){
        const snapshot=await AdvancedEdit.capture(s,item);
        if(!current())return;
        this.snapshot=snapshot;
        const rows=snapshot.notes.filter(row=>row.eligible);
        const select=this.$('notes');
        select.replaceChildren(new Option('New note',''),...rows.map(n=>new Option(this.pitchName(n.pitch)+' · '+this.display(n.start)+' · '+n.velocity,n.id)));
        const selected=rows.find(n=>n.id===this.noteId);
        if(!selected&&rows.length){
          this.$('base').value=Math.min(116,Math.max(0,rows[0].pitch-4));
          this.page=0;
        }
        this.pickNote(selected?.id??rows[0]?.id??'');
        this.off.push(item.clip.midi.notes.onChange(()=>{if(!this.timeline.editing)void this.refresh();}));
      }else if(item.clip.clipType.value==='audio'&&this.$('audio').open){
        const kind=this.$('lane').value;
        const control=kind==='clip'?item.clip.gainControl:kind==='gain'?item.track.gain:item.track.pan;
        await Promise.all([item.clip.warps.load(),control.load()]);
        await control.automation.reload();
        if(!current())return;
        this.automation=control.automation;
        this.offset=kind==='clip'?item.clip.start.value:0;
        this.drawPoints();this.drawWarps();
        this.off.push(this.automation.onChange(()=>this.drawPoints()),item.clip.warps.onChange(()=>this.drawWarps()));
      }
      if(current())this.render(item,this.timeline.options.idle()&&!this.timeline.editing);
    }catch(error){if(current())this.status(error.message,true);}
  }

  drawPoints(){
    const list=this.$('points'),selected=list.value;
    list.replaceChildren(new Option('New breakpoint',''),...this.automation.breakpoints.map(p=>new Option(this.display(p.tick+this.offset)+' · '+p.value,p.tick)));
    if(Array.from(list.options).some(o=>o.value===selected))list.value=selected;
  }

  pickPoint(){
    const key=this.$('points').value;
    const point=this.automation?.breakpoints.find(p=>String(p.tick)===key);
    if(point){this.$('point-time').value=this.display(point.tick+this.offset);this.$('value').value=point.value;}
  }

  pointAction(action){
    const lane=this.automation,item=this.item,offset=this.offset;
    const key=this.$('points').value,value=Number(this.$('value').value);
    this.run('Automation '+action,async()=>{
      if(!lane)throw Error('Load a control lane first.');
      const at=action==='remove'?Number(key):this.tick('point-time')-offset;
      if(!Number.isSafeInteger(at)||at<0||at+offset<item.seg.start.value||at+offset>item.seg.stop.value)throw Error('Choose a position inside the selected clip.');
      if(action!=='set'&&(!key||!lane.breakpoints.some(p=>p.tick===Number(key))))throw Error('Choose an existing point.');
      if(action==='remove')await lane.clear(at);
      else if(action==='move'){
        if(lane.breakpoints.some(p=>p.tick===at))throw Error('Choose an empty position.');
        await lane.move(Number(key),at);
      }else{
        if(!this.$('value').value||!Number.isFinite(value)||this.$('lane').value==='clip'&&(value< -144||value>48))throw Error('Enter a valid control value.');
        if(lane.breakpoints.some(p=>p.tick===at))await lane.setValue(at,value);
        else await lane.insert([{tick:at,value}]);
      }
    });
  }

  drawWarps(){
    const item=this.item;
    if(!item)return;
    const list=this.$('warps'),selected=list.value;
    list.replaceChildren(new Option('New marker',''),...item.clip.warps.markers.map(w=>new Option(this.display(item.clip.start.value+w.start),w.rowid)));
    if(Array.from(list.options).some(o=>o.value===selected))list.value=selected;
    this.marker=item.clip.warps.markers.find(w=>String(w.rowid)===list.value);
  }

  pickWarp(){
    this.marker=this.item.clip.warps.markers.find(w=>String(w.rowid)===this.$('warps').value);
    if(this.marker)this.$('from').value=this.display(this.item.clip.start.value+this.marker.start);
    this.$('to').value=this.$('from').value;
  }

  async scan(){
    const item=this.item,source=this.session.sources?.byId(item.clip.sourceUid.value),ticket=this.generation;
    if(!source)return this.status('The original source is unavailable.',true);
    try{
      const result=await source.analysis.transients.read({index:0,count:4096});
      if(ticket!==this.generation)return;
      const ticks=(result?.locations??[]).map(value=>AdvancedEdit.sourceTick(this.timeline.map(),item.clip,
        result.timeUnitS===undefined?value:Math.round(value*result.timeUnitS*1e9))).filter(tick=>tick>item.seg.start.value&&tick<item.seg.stop.value);
      this.$('transients').replaceChildren(new Option('Choose transient',''),...[...new Set(ticks)].map(tick=>new Option(this.display(tick),tick)));
      this.status(ticks.length?ticks.length+' source transients in this clip'+(result.count===4096?' (first page).':'.'):'No source transients available.');
    }catch(error){if(ticket===this.generation)this.status(error.message,true);}
  }

  pickTransient(){
    const value=this.$('transients').value;
    if(value){
      this.$('warps').value='';this.marker=null;
      this.$('from').value=this.display(Number(value));this.$('to').value=this.display(this.timeline.snap(Number(value)));
    }
    this.$('jump').disabled=!value;
  }

  warp(remove){
    const item=this.item,marker=this.marker;
    this.run(remove?'Delete Warp':'Align Warp',async(s,valid)=>{
      if(remove){
        if(!marker||!item.clip.warps.markers.some(w=>w.rowid===marker.rowid&&w.start===marker.start))throw Error('Select a current warp marker.');
        await item.clip.warps.delete(marker.start);
      }else await AdvancedEdit.warp(s,item,this.tick('from'),this.tick('to'),marker,valid);
    });
  }

  pitchName(pitch){return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][pitch%12]+(Math.floor(pitch/12)-1);}

  pickNote(id){
    const note=this.snapshot?.notes.find(row=>String(row.id)===String(id));
    this.noteId=note?.id??null;
    this.$('notes').value=note?String(note.id):'';
    if(note){
      this.$('pitch').value=note.pitch;this.$('velocity').value=note.velocity;
      this.$('on').value=this.display(note.start);this.$('off').value=this.display(note.stop);
      this.$('mute').textContent=note.muted?'Unmute':'Mute';
    }
    this.drawRoll();
    this.render(this.item,this.timeline.options.idle()&&!this.timeline.editing);
  }

  drawRoll(){
    const snap=this.snapshot;
    if(!snap)return;
    const base=Math.max(0,Math.min(116,Math.round(Number(this.$('base').value))));
    this.$('base').value=base;
    const span=Number(this.$('zoom').value)*Luna.QUARTER_NOTE;
    const pages=Math.ceil((snap.target.stop-snap.target.start)/span);
    this.page=Math.min(pages-1,Math.max(0,this.page));
    this.view={base,span,start:snap.target.start+this.page*span};
    this.$('prev').disabled=this.page===0;this.$('next').disabled=this.page>=pages-1;
    const roll=this.$('roll');roll.replaceChildren();
    for(let i=0;i<12;i++){
      const label=document.createElement('span');label.className='roll-key';label.textContent=this.pitchName(base+11-i);
      label.style.top=i*100/12+'%';roll.append(label);
    }
    const {start}=this.view;
    const grid=this.timeline.$('timeline-snap').value;
    const lines=this.timeline.map().gridTicks(start,start+span,grid==='off'?'beat':grid,this.timeline.$('timeline-modifier').value);
    const step=Math.max(1,Math.ceil(lines.length/64));
    for(const [index,tick] of lines.entries()){
      if(index%step)continue;
      const line=document.createElement('span');line.className='roll-gridline';
      line.style.left=(tick-start)/span*100+'%';roll.append(line);
    }
    this.$('position').textContent=this.display(start)+' → '+this.display(Math.min(start+span,snap.target.stop));
    for(const note of snap.notes){
      if(!note.eligible||note.pitch<base||note.pitch>=base+12||note.stop<=start||note.start>=start+span)continue;
      const button=document.createElement('button');
      button.dataset.note=note.id;button.type='button';button.className='roll-note';button.setAttribute('aria-pressed',String(note.id===this.noteId));
      button.setAttribute('aria-label',this.pitchName(note.pitch)+' '+this.display(note.start));
      button.style.top=(base+11-note.pitch)*100/12+'%';
      button.style.left=Math.max(0,(note.start-start)/span)*100+'%';
      button.style.width=(Math.min(start+span,note.stop)-Math.max(start,note.start))/span*100+'%';
      button.textContent=String(note.velocity);button.classList.toggle('muted',note.muted);
      button.addEventListener('click',event=>{if(event.detail===0)this.pickNote(note.id);});
      roll.append(button);
    }
  }

  startDrag(event){
    if(!this.snapshot||this.$('add').disabled)return;
    const note=event.target.closest('[data-note]');
    this.drag={id:event.pointerId,x:event.clientX,y:event.clientY,note:note?.dataset.note};
    this.$('roll').setPointerCapture(event.pointerId);
  }

  finishDrag(event){
    const drag=this.drag;this.drag=null;
    if(!drag||drag.id!==event.pointerId||!this.snapshot)return;
    const note=this.snapshot.notes.find(n=>String(n.id)===drag.note);
    const box=this.$('roll').getBoundingClientRect(),{base,span,start}=this.view;
    if(note)this.pickNote(note.id);
    if(note&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
    const offset=event.clientX-drag.x;
    const tick=note?note.start+offset/box.width*span:start+(event.clientX-box.left)/box.width*span;
    const at=Math.max(this.snapshot.target.start,this.timeline.snap(tick));
    const length=note?note.stop-note.start:Math.min(Luna.QUARTER_NOTE/4,this.snapshot.target.stop-at);
    if(length<=0||at+length>this.snapshot.target.stop)return this.status('Keep the note inside the visible clip.',true);
    const pitch=note?Math.max(0,Math.min(127,note.pitch-Math.round((event.clientY-drag.y)*12/box.height))):
      base+11-Math.max(0,Math.min(11,Math.floor((event.clientY-box.top)*12/box.height)));
    if(!note)this.pickNote('');
    this.$('pitch').value=pitch;this.$('on').value=this.display(at);this.$('off').value=this.display(at+length);
    if(!note)this.$('velocity').value=100;
    this.status(note?'Draft ready. Tap Apply Changes.':'Draft ready. Tap Add Note.');
  }

  noteAction(op){
    const item=this.item,snapshot=this.snapshot,id=this.noteId;
    this.run('MIDI '+op,async(s,valid)=>{
      const draft=op==='delete'||op==='mute'?{}:{pitch:Number(this.$('pitch').value),velocity:Number(this.$('velocity').value),
        start:this.tick('on'),stop:this.tick('off')};
      if(op==='add'&&!this.$('pitch').value)throw Error('Enter a pitch.');
      this.noteId=await AdvancedEdit.noteEdit(s,item,snapshot,id,draft,op,valid);
    });
  }
}
