// Quantize uses Edit's selected compiled MIDI piece or an explicit LUNA selection.
class RemoteQuantize {
  constructor(timeline) {
    this.timeline=timeline;this.$=timeline.$;this.ticket=0;this.entries=[];
    this.$('quantize-panel').addEventListener('toggle',()=>{if(this.$('quantize-panel').open&&this.library)void this.refreshLibrary();});
    this.$('quantize-target').addEventListener('change',()=>{this.invalidate();this.render();});
    for(const id of ['mode','division','modifier','swing','timing','velocity','safe','max','anchor','groove']){
      this.$('quantize-'+id).addEventListener('change',()=>{this.replan();this.render();});
    }
    this.$('quantize-preview').addEventListener('click',()=>void this.readPreview());
    this.$('quantize-apply').addEventListener('click',()=>this.apply());
    this.$('quantize-refresh').addEventListener('click',()=>void this.refreshLibrary());
    this.$('quantize-import').addEventListener('change',event=>{const files=[...event.target.files];event.target.value='';this.import(files);});
    this.$('quantize-export').addEventListener('click',()=>this.export());
    this.$('quantize-capture').addEventListener('submit',event=>{event.preventDefault();this.capture();});
    this.clear();
  }
  clear() {
    ++this.ticket;this.bindings?.dispose();this.bindings=null;this.session=this.library=this.snapshot=this.plan=null;
    this.entries=[];this.libraryReady=false;this.reading=this.applying=this.loadingLibrary=false;
    this.targetKey='';this.$('quantize-panel').open=false;
    this.message('Select an audible MIDI clip in Edit.');this.libraryMessage('');this.renderGrooves();this.render();
  }
  bind(session,luna) {
    this.session=session;this.library=Quantize.library.open(luna);this.bindings=new Luna.Bindings();
    const context=session.context;
    for(const prop of [context.selectionStart,context.selectionStop,context.selectionTracks,context.selectionPlaylists,context.selectionNotes]){
      this.bindings.on(prop,()=>{
        if(!this.applying&&this.$('quantize-target').value==='luna')this.invalidate();
      });
    }
    this.render();
  }
  message(text,error=false) {const node=this.$('quantize-status');node.textContent=text;node.classList.toggle('setup-error',error);}
  libraryMessage(text,error=false) {const node=this.$('quantize-library-status');node.textContent=text;node.classList.toggle('setup-error',error);}
  target() {
    if(this.$('quantize-target').value==='luna')return null;
    const item=this.timeline.selected();
    if(!this.timeline.editablePiece(item)||item.clip.clipType.value!=='midi'||item.track.comments.value==='Managed Shape click by com.rmcg.subdivision-click')return undefined;
    return {trackId:item.track.id,laneId:item.lane.id,clipId:item.clip.id,start:item.seg.start.value,stop:item.seg.stop.value};
  }
  invalidate() {
    this.snapshot=this.plan=null;this.$('quantize-rows').replaceChildren();
    this.message('Tap Preview to review the changes.');
    this.$('quantize-apply').disabled=true;
  }
  groove() {return this.entries.find(([id])=>id===this.$('quantize-groove').value)?.[1];}
  settings() {
    const get=id=>this.$('quantize-'+id).value;
    const mode=get('mode'),groove=mode==='Groove'?this.groove():undefined;
    if(mode==='Groove'&&!groove)throw Error('Choose a saved groove first.');
    const number=(id,min=0,max=100)=>{const text=get(id),value=Number(text);if(!text||!Number.isFinite(value)||value<min||value>max)throw Error(`Enter ${id} between ${min} and ${max}%.`);return value;};
    return {mode,groove,division:Number(get('division')),modifier:mode==='Swing'?'straight':get('modifier'),
      swing:number('swing',50,75),timing:number('timing'),velocity:number('velocity'),safe:number('safe'),maxMove:number('max'),anchor:get('anchor')};
  }
  render() {
    const target=this.target(),key=JSON.stringify(target);
    if(key!==this.targetKey&&!this.applying){this.targetKey=key;this.invalidate();}
    const idle=!!this.session&&this.session.readOnly.value!==true&&this.timeline.options.idle()&&!this.timeline.editing&&!this.reading&&!this.applying;
    const mode=this.$('quantize-mode').value,grooveMode=mode==='Groove';
    this.$('quantize-groove-field').hidden=!grooveMode;
    this.$('quantize-swing-field').hidden=mode!=='Swing';
    this.$('quantize-velocity-field').hidden=!grooveMode;
    this.$('quantize-modifier').disabled=grooveMode||mode==='Swing'||!idle;
    this.$('quantize-division').disabled=!idle;
    for(const id of ['target','mode','groove','swing','timing','velocity','safe','max','anchor'])this.$('quantize-'+id).disabled=!idle;
    this.$('quantize-preview').disabled=!idle||target===undefined||(grooveMode&&!this.groove());
    this.$('quantize-apply').disabled=!idle||!this.plan?.edits.length;
    this.$('quantize-save').disabled=!idle||!this.libraryReady||!this.snapshot?.notes.length;
    this.$('quantize-import').disabled=!idle||!this.libraryReady;
    this.$('quantize-refresh').disabled=!this.library||this.loadingLibrary||this.applying;
    this.$('quantize-export').disabled=!this.groove();
    const item=this.timeline.selected();
    this.$('quantize-target-note').textContent=target===null?'Uses selected notes or a MIDI range in LUNA.':target?`MIDI · ${item.clip.name.value??'Selected clip'}`:
      item?.clip.clipType.value==='audio'?'Use standalone Quantize for audio warping. Select a MIDI clip here.':'Select an editable MIDI clip in Edit.';
  }
  async readPreview() {
    const session=this.session,target=this.target(),ticket=this.ticket;
    if(this.$('quantize-preview').disabled||target===undefined||!session)return;
    this.invalidate();this.reading=true;this.message('Reading MIDI…');this.render();
    try{
      const snapshot=await Quantize.host.capture(session,{fresh:true,target});
      if(ticket!==this.ticket||JSON.stringify(target)!==JSON.stringify(this.target()))return;
      this.snapshot=snapshot;this.replan();
    }catch(error){if(ticket===this.ticket)this.message(error.message??String(error),true);}
    finally{if(ticket===this.ticket){this.reading=false;this.render();}}
  }
  replan() {
    if(!this.snapshot)return;
    try{
      this.plan=Quantize.plan(this.snapshot,this.settings());
      const {notes,missing,timeline}=this.snapshot,{moved,revoiced,skipped,edits,rows}=this.plan;
      const summary=notes.length?`${notes.length} notes · ${moved} timing moves · ${revoiced} velocity changes · ${skipped+missing} skipped`:'No audible MIDI notes in this target.';
      this.message(summary);
      const preview=[...edits,...rows.filter(row=>row.reason&&!edits.includes(row))].slice(0,8);
      this.$('quantize-rows').replaceChildren(...preview.map(row=>{
        const li=document.createElement('li');
        const value=row.delta?`${timeline.formatBarBeat(row.start)} → ${timeline.formatBarBeat(row.nextStart)}`:timeline.formatBarBeat(row.start);
        const velocity=row.newVelocity!==row.velocity?` · velocity ${row.velocity} → ${row.newVelocity}`:'';
        li.textContent=`MIDI ${row.pitch} · ${value}${velocity}${row.reason?' · '+row.reason:''}`;
        return li;
      }));
    }catch(error){this.plan=null;this.$('quantize-rows').replaceChildren();this.message(error.message??String(error),true);}
  }
  apply() {
    if(this.$('quantize-apply').disabled||!this.snapshot||!this.plan)return;
    const session=this.session,snapshot=this.snapshot,plan=this.plan,ticket=this.ticket;
    this.timeline.edit('Quantize MIDI',async valid=>{
      this.applying=true;this.message('Applying Quantize MIDI…');this.render();
      try{
        const count=await Quantize.host.apply(session,snapshot,plan,()=>valid()&&this.session===session&&JSON.stringify(this.target())===JSON.stringify(snapshot.target));
        if(ticket===this.ticket){this.invalidate();this.message(`Verified ${count} edited note${count===1?'':'s'} · one LUNA Undo step.`);}
      }catch(error){if(ticket===this.ticket){this.invalidate();this.message(error.message??String(error),true);}throw error;}
      finally{if(ticket===this.ticket){this.applying=false;this.render();}}
    });
  }
  renderGrooves(selected=this.$('quantize-groove').value) {
    const select=this.$('quantize-groove');
    select.replaceChildren(new Option('Choose a saved groove',''),...this.entries.map(([id,groove])=>new Option(groove.name,id)));
    select.value=this.entries.some(([id])=>id===selected)?selected:'';
  }
  async refreshLibrary() {
    if(!this.library||this.loadingLibrary)return;
    const ticket=this.ticket;
    this.loadingLibrary=true;this.render();
    try{
      const entries=await this.library.read();
      if(ticket!==this.ticket)return;
      this.entries=entries;this.libraryReady=true;this.renderGrooves();this.replan();
      this.libraryMessage(`${entries.length} saved groove${entries.length===1?'':'s'}`);
    }catch(error){if(ticket===this.ticket){this.libraryReady=false;this.libraryMessage(error.message??String(error),true);}}
    finally{if(ticket===this.ticket){this.loadingLibrary=false;this.render();}}
  }
  save(makeGrooves,label) {
    if(!this.libraryReady||!this.timeline.options.idle())return;
    const library=this.library,ticket=this.ticket;
    this.timeline.options.action(async(session,valid)=>{
      try{
        const values=await makeGrooves();
        const result=await library.add(values,()=>valid()&&ticket===this.ticket);
        if(ticket!==this.ticket)return;
        this.entries=result.entries;this.renderGrooves(result.selected);this.$('quantize-mode').value='Groove';this.replan();this.render();
        this.libraryMessage(result.added?`Saved ${result.added} groove${result.added===1?'':'s'}.`:'This groove is already saved.');
      }catch(error){if(ticket===this.ticket)this.libraryMessage(error.message??String(error),true);throw error;}
    },label);
  }
  capture() {
    if(this.$('quantize-save').disabled||!this.snapshot)return;
    const snapshot=this.snapshot,name=this.$('quantize-name').value.trim(),step=Quantize.gridStep(Number(this.$('quantize-division').value),'straight');
    if(!name){this.libraryMessage('Name the groove first.',true);return;}
    this.save(async()=>{
      const fresh=await Quantize.host.capture(this.session,{fresh:true,target:snapshot.target});
      if(fresh.fingerprint!==snapshot.fingerprint)throw Error('MIDI changed. Preview again before capturing.');
      const groove=Quantize.host.captureGroove(fresh,name,step);
      this.$('quantize-name').value='';
      return [groove];
    },'Capture MIDI groove');
  }
  import(files) {
    if(!files.length)return;
    this.save(async()=>{
      if(files.length>12||files.some(file=>file.size>500000))throw Error('Choose up to 12 Quantize JSON files under 500 KB each.');
      const models=await Promise.all(files.map(async file=>Quantize.library.readImport(JSON.parse(await file.text()))));
      return models.flat();
    },'Import Quantize grooves');
  }
  export() {
    const groove=this.groove();if(!groove)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(groove,null,2)+'\n'],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download=`${groove.name.replace(/[^a-z0-9_-]+/gi,'-')||'quantize'}.groove.json`;
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
}
