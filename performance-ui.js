class RemotePerformance {
  constructor(options) {
    this.options=options;
    this.$=name=>document.getElementById('performance-'+name);
    this.mode='sections';
    this.rows={sections:[],lyrics:[],chords:[]};
    this.generation=0;this.watchTicket=0;
    this.off=[];
    this.taps=[];
    this.$('toggle').addEventListener('click',()=>this.toggle());
    document.addEventListener('keydown',event=>{
      if(this.open&&event.key==='Escape'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName))this.toggle();
    });
    for(const button of document.querySelectorAll('[data-performance-mode]')){
      button.addEventListener('click',()=>{this.mode=button.dataset.performanceMode;this.schedule();});
    }
    const size=this.$('size');
    try{
      const saved=localStorage.getItem('luna-remote-performance-size');
      if(['normal','large','xl'].includes(saved))size.value=saved;
    }catch{}
    const setSize=()=>{this.$('screen').dataset.size=size.value;};
    size.addEventListener('change',()=>{
      setSize();
      try{localStorage.setItem('luna-remote-performance-size',size.value);}catch{}
    });
    setSize();
    this.$('countdown').addEventListener('change',()=>this.schedule());
    this.$('ruler-kind').addEventListener('change',()=>{this.$('ruler-entry').value='';this.loadEntry();this.schedule();});
    this.$('ruler-entry').addEventListener('change',()=>this.loadEntry());
    this.$('ruler-text').addEventListener('input',()=>{this.deletePending=false;this.schedule();});
    this.$('ruler-form').addEventListener('submit',event=>{event.preventDefault();this.writeRuler();});
    this.$('ruler-delete').addEventListener('click',()=>this.deleteEntry());
    this.$('ruler-here').addEventListener('click',()=>this.usePlayhead('ruler'));
    this.$('map-form').addEventListener('submit',event=>{event.preventDefault();this.writeMap();});
    this.$('map-kind').addEventListener('change',()=>this.mapFields());
    this.$('map-here').addEventListener('click',()=>this.usePlayhead('map'));
    this.$('tap').addEventListener('click',()=>this.tap());
    this.$('speed-form').addEventListener('input',()=>{this.speedDirty=true;});
    this.$('speed-form').addEventListener('submit',event=>{event.preventDefault();this.writeSpeed();});
    this.$('detect').addEventListener('click',()=>void this.analyze('chords'));
    this.$('transcribe').addEventListener('click',()=>void this.analyze('lyrics'));
    this.$('cancel').addEventListener('click',()=>void this.cancelAnalysis());
    this.$('edit').addEventListener('toggle',()=>{if(this.$('edit').open)void this.checkProvider();this.schedule();});
    const major=['C♭','G♭','D♭','A♭','E♭','B♭','F','C','G','D','A','E','B','F♯','C♯'];
    const minor=['A♭','E♭','B♭','F','C','G','D','A','E','B','F♯','C♯','G♯','D♯','A♯'];
    for(const [keys,type] of [[major,'major'],[minor,'minor']]){
      const group=document.createElement('optgroup');
      group.label=type==='major'?'Major':'Minor';
      keys.forEach((name,index)=>group.append(new Option(name+' '+type,`${index-7}:${type}`)));
      this.$('key').append(group);
    }
    this.$('key').value='0:major';
  }

  toggle() {
    if(!this.open&&!this.options.connected())return;
    this.open=!this.open;
    this.$('screen').hidden=!this.open;
    const button=this.$('toggle');
    button.textContent=this.open?'Exit Performance':'Performance';
    button.setAttribute('aria-pressed',String(this.open));
    document.body.classList.toggle('performance-mode',this.open);
    if(this.open){
      this.scroll=window.scrollY;
      this.watch();
      window.scrollTo(0,0);
    }else{
      this.releaseWatchers();
      requestAnimationFrame(()=>window.scrollTo(0,this.scroll??0));
    }
    this.options.modeChanged(this.open);
    this.schedule();
  }

  clear() {
    ++this.generation;
    this.releaseWatchers();
    this.session=null;this.loaded=false;this.loading=false;
    this.rows={sections:[],lyrics:[],chords:[]};
    this.job=null;this.provider=null;this.providerRequest=null;this.analysisStarting=false;this.canceling=false;this.taps=[];
    this.$('job-status').textContent='';
    this.$('map-form').reset();this.$('ruler-form').reset();this.$('speed-form').reset();
    this.$('ruler-entry').replaceChildren(new Option('New entry',''));
    this.entrySignature=null;this.speedDirty=false;
    this.loadEntry();this.mapFields();
    this.schedule();
  }

  bind(session) {
    if(this.session===session)return;
    this.clear();
    this.session=session;
    if(this.open)this.watch();
  }

  releaseWatchers(){
    ++this.watchTicket;
    this.off.splice(0).forEach(off=>off());
    this.rowOff?.splice(0).forEach(off=>off());
    this.loading=false;this.loaded=false;
  }

  watch(){
    if(!this.open||!this.session||this.loading||this.loaded)return;
    const s=this.session,ticket=++this.watchTicket;
    this.loading=true;
    this.dataError='';
    void Promise.allSettled([s.lyrics.load(),s.musical.ready(),s.markers.load()]).then(results=>{
      if(ticket!==this.watchTicket||s!==this.session)return;
      this.loading=false;this.loaded=true;
      this.dataError=results.some(result=>result.status==='rejected')?'Some LUNA rulers are unavailable.':'';
      const groups=[['lyrics',s.lyrics],['chords',s.musical.chords],['sections',s.markers]];
      const bindRows=()=>{
        this.rowOff?.splice(0).forEach(off=>off());
        this.rowOff=[];
        for(const [kind,collection] of groups){
          for(const row of collection.items){
            const props=kind==='lyrics'?[row.text,row.sourceUid,row.length]:[row.name];
            for(const prop of [row.location,...props])this.rowOff.push(prop.onChange(()=>this.scheduleRows()));
          }
        }
        this.scheduleRows();
      };
      for(const [,collection] of groups)this.off.push(collection.onChange(bindRows));
      const t=s.transport,c=s.context;
      for(const prop of [t.location,t.playStart,t.playing,t.tempoPercent,t.enableTempoPercent,c.selectionTracks,c.selectionStart,c.selectionStop].filter(Boolean)){
        this.off.push(prop.onChange(()=>this.schedule()));
      }
      this.off.push(s.musical.timeline.onChange(()=>{this.upcomingSignature=null;this.schedule();}));
      bindRows();
      if(this.$('edit').open)void this.checkProvider();
    });
    this.schedule();
  }

  scheduleRows(){
    this.rowsDirty=true;
    this.schedule();
  }

  schedule(){
    this.$('toggle').disabled=!this.open&&!this.options.connected();
    if(!this.open||this.framePending)return;
    this.framePending=requestAnimationFrame(()=>{
      this.framePending=null;
      if(this.open)this.render();
    });
  }

  punchPoints(s){
    const range=this.options.punchRange(s);
    return range?[{tick:range.start,text:'Punch in'},{tick:range.end,text:'Punch out'}]:[];
  }

  render(){
    const s=this.session,online=!!s&&this.options.connected();
    for(const button of document.querySelectorAll('[data-performance-mode]')){
      button.setAttribute('aria-pressed',String(button.dataset.performanceMode===this.mode));
    }
    if(this.rowsDirty&&online){
      this.rowsDirty=false;
      this.rows={lyrics:PerformanceLogic.rulerRows(s.lyrics,'lyrics'),
        chords:PerformanceLogic.rulerRows(s.musical.chords,'chords'),
        sections:PerformanceLogic.rulerRows(s.markers,'sections')};
    }
    let frame;
    if(online&&this.loaded)try{
      frame=PerformanceLogic.frame(s,this.rows,this.mode,this.$('countdown').value,this.punchPoints(s));
    }catch{/* A session change can briefly invalidate the playhead or musical map. */}
    this.text('position',frame?`Bar ${frame.position.bar} · Beat ${frame.position.beat}`:'');
    this.text('section',this.mode!=='sections'?frame?.section?.text??'':'');
    this.text('current',frame?.current?.text??'');
    this.$('current').hidden=!frame?.current;
    const noRow={lyrics:'No lyric at the playhead.',chords:'No chord at the playhead.',sections:'No section at the playhead.'};
    const empty={lyrics:'Add lines to LUNA’s Lyric ruler to see them here.',chords:'Add entries to LUNA’s Chord ruler to see them here.',sections:'Add LUNA markers to mark sections.'};
    this.text('empty',!online?'Open a LUNA session.':!frame?this.dataError||'Loading LUNA rulers…':
      this.rows[this.mode].length?noRow[this.mode]:empty[this.mode]);
    this.$('empty').hidden=!!frame?.current;
    const target=frame?.target, targetMode=this.$('countdown').value;
    this.text('target',target?target.text+' · '+this.location(target.tick):
      targetMode==='punch'?'No upcoming punch point':targetMode==='bars'?'Next bar':'No upcoming section');
    this.text('time',typeof frame?.seconds==='number'?Luna.formatMinSec(frame.seconds,{fraction:1}):'—');
    this.renderUpcoming(frame?.upcoming??[]);
    if(this.$('edit').open)this.renderEditor();
  }

  text(id,value){
    const element=this.$(id);
    if(element.textContent!==value)element.textContent=value;
  }

  location(tick){
    if(!this.session||!Number.isSafeInteger(tick))return '';
    try{return this.session.musical.timeline.formatBarBeat(tick);}catch{return '';}
  }

  renderUpcoming(rows){
    const enabled=this.options.idle(),signature=JSON.stringify([this.mode,enabled,rows.map(row=>[row.id,row.text,this.location(row.tick)])]);
    if(signature===this.upcomingSignature)return;
    this.upcomingSignature=signature;
    const list=this.$('upcoming'),focused=list.contains(document.activeElement)?document.activeElement.dataset.row:undefined;
    const elements=rows.map(row=>{
      const item=document.createElement('li'),button=document.createElement('button');
      button.type='button';button.disabled=!enabled;button.dataset.row=row.id;
      const label=document.createElement('span'),at=document.createElement('small');
      label.textContent=row.text;at.textContent=this.location(row.tick);
      button.append(label,at);item.append(button);
      button.addEventListener('click',()=>this.edit(s=>RemoteLogic.locate(s,row.tick),'Locate'));
      return item;
    });
    list.replaceChildren(...elements);
    if(focused)elements.map(item=>item.firstChild).find(button=>button.dataset.row===focused&&!button.disabled)?.focus({preventScroll:true});
  }

  edit(fn,label){
    this.options.action(async(s,valid)=>{
      RemoteLogic.requireStopped(s);
      if(!valid()||s!==this.session)return;
      await fn(s,valid);
    },label);
  }

  ruler(s=this.session){return this.$('ruler-kind').value==='lyrics'?s.lyrics:s.musical.chords;}

  loadEntry() {
    const id=this.$('ruler-entry').value;
    const kind=this.$('ruler-kind').value;
    const row=this.rows[kind].find(item=>item.id===id);
    this.entry=row?{...row,kind}:null;
    this.$('ruler-text').value=row?.text??'';
    this.$('ruler-location').value=row?this.location(row.tick):'';
    this.$('ruler-location').readOnly=!!row;
    this.deletePending=false;
    this.schedule();
  }

  usePlayhead(target) {
    const s=this.session;
    if(!s)return;
    const tick=target==='map'&&this.$('map-kind').value==='meter'?
      s.musical.timeline.tickAt({bar:s.musical.timeline.barBeat(s.transport.tick).bar}):s.transport.tick;
    this.$(target+'-location').value=this.location(tick);
  }

  currentEntry(s,entry) {
    const row=this.ruler(s).byId(entry.id);
    const text=(entry.kind==='lyrics'?row?.text:row?.name)?.value;
    if(!row||row.location.value!==entry.tick||text!==entry.text)throw Error('This ruler entry changed in LUNA. Select it again before editing.');
    return row;
  }

  writeRuler() {
    const kind=this.$('ruler-kind').value,text=this.$('ruler-text').value.trim(),
      at=this.$('ruler-location').value,entry=this.entry;
    if(!text||kind==='chords'&&(/[\r\n]/.test(text)||text.length>80)){
      this.options.report(kind==='lyrics'?'Enter a lyric line.':'Enter one chord label, up to 80 characters.',true);return;
    }
    this.edit(async s=>{
      if(entry){
        const row=this.currentEntry(s,entry);
        if(entry.text===text)return;
        await (kind==='lyrics'?row.setText(text):row.rename(text));
        if(s===this.session)this.entry={...entry,text};
      }else{
        const tick=RemoteLogic.navigationTick(s,'bar',at);
        if(PerformanceLogic.rulerRows(this.ruler(s),kind).some(row=>row.tick===tick))throw Error('There is already an entry there. Choose it from Entry to edit it.');
        const row=await (kind==='lyrics'?s.lyrics.add(tick,text):s.musical.addChord(tick,text));
        if(s!==this.session)return;
        this.entrySignature=null;
        this.scheduleRows();
        this.entry={id:row.id,text,tick,kind};
        this.$('ruler-location').readOnly=true;
      }
    },kind==='lyrics'?'Save Lyric':'Save Chord');
  }

  deleteEntry() {
    const entry=this.entry;
    if(!entry)return;
    if(!this.deletePending){this.deletePending=true;this.schedule();return;}
    this.deletePending=false;
    this.edit(async s=>{
      await this.currentEntry(s,entry).delete();
      if(s===this.session){this.$('ruler-entry').value='';this.loadEntry();}
    },'Delete Ruler Entry');
  }

  mapFields(){
    const kind=this.$('map-kind').value;
    for(const group of document.querySelectorAll('[data-performance-map]'))group.hidden=group.dataset.performanceMap!==kind;
  }

  tap() {
    const now=performance.now();
    if(now-(this.taps.at(-1)??0)>2000)this.taps=[];
    if(this.taps.length&&now-this.taps.at(-1)<180)return;
    this.taps=[...this.taps.slice(-4),now];
    const bpm=PerformanceLogic.tapTempo(this.taps);
    if(bpm!==undefined)this.$('bpm').value=bpm;
  }

  writeMap() {
    const kind=this.$('map-kind').value,position=this.$('map-location').value;
    const bpm=Number(this.$('bpm').value),numerator=Number(this.$('numerator').value),
      denominator=Number(this.$('denominator').value),[accidentals,mode]=this.$('key').value.split(':');
    this.edit(async s=>{
      const tick=RemoteLogic.navigationTick(s,'bar',position),musical=s.musical;
      if(kind==='tempo'){
        if(!(bpm>=1&&bpm<=999))throw Error('Enter a BPM from 1 to 999, or tap the tempo.');
        await musical.setTempo(bpm,tick);
        await Luna.settle(()=>musical.tempoEventAt(tick)?.tick.value===tick&&Math.abs(musical.tempoAt(tick)-bpm)<0.001,'Verify tempo change',{refresh:()=>musical.tempoMap.reload()});
      }else if(kind==='meter'){
        const at=musical.timeline.barBeat(tick);
        if(at.bar<1||at.beat!==1||at.tick!==0)throw Error('A time signature change starts at beat 1 of a bar.');
        if(!Number.isInteger(numerator)||numerator<1||numerator>32||![1,2,4,8,16,32].includes(denominator))throw Error('Enter a valid time signature.');
        await musical.setTimeSignature(numerator,denominator,at.bar);
        await Luna.settle(()=>musical.timeSignatures.items.some(row=>row.bar.value===at.bar&&
          row.numerator.value===numerator&&row.denominator.value===denominator),'Verify time signature',{refresh:()=>musical.timeSignatures.reload()});
      }else{
        await musical.setKeySignature(Number(accidentals),mode==='minor',tick);
      }
    },'Apply '+({tempo:'Tempo',meter:'Time Signature',key:'Key Signature'}[kind]));
  }

  writeSpeed() {
    const percent=Number(this.$('speed').value),enable=this.$('speed-on').checked;
    this.edit(async(s,valid)=>{
      const t=s.transport;
      if(typeof t.enableTempoPercent.value!=='boolean'||!Number.isFinite(t.tempoPercent.value))throw Error('Playback speed is unavailable in this LUNA build.');
      if(percent<25||percent>400||!Number.isFinite(percent))throw Error('Enter a tempo percent from 25 to 400.');
      if(t.tempoPercent.value!==percent)await t.tempoPercent.set(percent);
      if(!valid())return;
      if(t.enableTempoPercent.value!==enable)await t.enableTempoPercent.set(enable);
      await Luna.settle(()=>t.enableTempoPercent.value===enable&&t.tempoPercent.value===percent,'Verify playback speed');
      if(s===this.session)this.speedDirty=false;
    },'Apply Playback Speed');
  }

  selection(s=this.session){
    if(!s)return null;
    const c=s.context,ids=c.selectionTracks.value??[];
    if(ids.length!==1)return null;
    const track=s.tracks.byId(ids[0]),from=c.selectionStart.value,to=c.selectionStop.value;
    if(track?.trackType.value!=='audio'||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>=to)return null;
    return {track,from,to};
  }

  async checkProvider(){
    if(!this.session||this.provider!==null||this.providerRequest)return;
    const s=this.session,ticket=this.generation;
    const request=this.providerRequest=s.lyrics.providers();
    try{const result=await request;if(ticket===this.generation)this.provider=result;}
    catch{if(ticket===this.generation)this.provider={available:false};}
    finally{if(this.providerRequest===request)this.providerRequest=null;this.schedule();}
  }

  async analyze(kind) {
    const s=this.session,selection=this.selection(s),ticket=this.generation;
    if(!selection||!this.options.idle()||this.job||this.analysisStarting)return;
    this.analysisStarting=true;
    this.text('job-status','Checking the selected range…');
    this.schedule();
    let off=[];
    try{
      await s.context.refreshSelection();
      const current=this.selection(s);
      if(ticket!==this.generation||!this.options.idle()||current?.track!==selection.track||
        current.from!==selection.from||current.to!==selection.to)throw Error('The LUNA selection changed. Check the selected range and try again.');
      if(kind==='lyrics'&&!this.provider?.available)throw Error('LUNA has no available lyric transcription provider.');
      const run=kind==='chords'?s.musical.chords.detect({trackUid:current.track.id}):
        s.lyrics.transcribe({trackUid:current.track.id,addToRuler:true,provider:this.provider.defaultProvider||undefined});
      this.job=run;
      this.text('job-status',kind==='chords'?'Detecting chords…':'Transcribing lyrics…');
      off=[run.progress.onChange(()=>this.schedule()),run.snapshot.onChange(()=>this.schedule())];
      this.schedule();
      const result=await run.done();
      if(ticket===this.generation)this.text('job-status',result.empty?'Analysis found no results.':'Analysis complete. Check the ruler.');
    }catch(error){
      if(ticket===this.generation)this.text('job-status',error.code==='canceled'?'Analysis canceled.':error.message??String(error));
    }finally{
      off.forEach(stop=>stop());
      if(ticket===this.generation){this.job=null;this.analysisStarting=false;this.canceling=false;this.scheduleRows();}
    }
  }

  async cancelAnalysis(){
    const run=this.job;
    if(!run||this.canceling||!run.snapshot.value?.cancellable)return;
    this.canceling=true;this.schedule();
    try{await run.cancel();}
    catch(error){if(this.job===run){this.canceling=false;this.text('job-status',error.message??String(error));}}
    finally{this.schedule();}
  }

  renderEditor() {
    const s=this.session,kind=this.$('ruler-kind').value,rows=this.rows[kind];
    const editable=this.loaded&&this.options.idle()&&!this.analysisStarting&&!this.job;
    const signature=JSON.stringify([kind,rows,this.entry?.id]);
    if(signature!==this.entrySignature){
      this.entrySignature=signature;
      const select=this.$('ruler-entry'),id=this.entry?.id??'';
      select.replaceChildren(new Option('New entry',''),...rows.map(row=>new Option(this.location(row.tick)+' · '+row.text.slice(0,100),row.id)));
      if(rows.some(row=>row.id===id))select.value=id;
      else if(id){this.entry=null;this.$('ruler-location').readOnly=false;this.$('ruler-text').value='';this.$('ruler-location').value='';this.deletePending=false;}
    }
    for(const form of ['ruler-form','map-form','speed-form']){
      for(const element of this.$(form).elements)element.disabled=!editable;
    }
    this.$('ruler-here').disabled=!editable||!!this.entry;
    this.$('ruler-delete').disabled=!editable||!this.entry;
    this.text('ruler-delete',this.deletePending?'Confirm Delete':'Delete Entry');
    const speed=s?.transport;
    const speedAvailable=typeof speed?.enableTempoPercent.value==='boolean'&&Number.isFinite(speed.tempoPercent.value);
    this.$('speed-form').hidden=!speedAvailable;
    if(speedAvailable&&!this.speedDirty){
      this.$('speed').value=speed.tempoPercent.value;
      this.$('speed-on').checked=speed.enableTempoPercent.value;
    }
    const selected=this.selection(s);
    const provider=this.provider===null?'Checking lyric service…':this.provider.available?'':'Lyric transcription is unavailable.';
    this.text('selection',[selected?`${selected.track.name.value} · ${this.location(selected.from)} → ${this.location(selected.to)}`:'No audio range selected.',provider].filter(Boolean).join(' '));
    this.$('detect').disabled=!editable||!selected;
    this.$('transcribe').disabled=!editable||!selected||!this.provider?.available;
    this.$('job').hidden=!this.job;
    this.$('cancel').disabled=!this.job?.snapshot.value?.cancellable||this.canceling;
    const progress=this.job?.progress.value;
    if(Number.isFinite(progress))this.$('progress').value=progress;
    else this.$('progress').removeAttribute('value');
  }
}
