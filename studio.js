// All paths and workspace actions refer to the computer running LUNA.
class RemoteStudio {
  constructor(options){
    this.options=options;
    this.$=key=>document.getElementById('studio-'+key);
    this.panel=document.getElementById('studio');
    this.generation=0;
    this.off=[];
    this.panel.addEventListener('toggle',()=>{if(this.panel.open)void this.refresh();});
    const actions={
      open:()=>this.openSession(),new:()=>this.createSession(),
      'track-create':()=>this.createTrack(),'midi-import':()=>this.importMidi(),
      'tag-save':()=>this.addTag(),upload:()=>this.upload(),refresh:()=>this.refresh(),
      unused:()=>this.previewMedia(),bounce:()=>this.bounce(),abort:()=>this.abort()
    };
    for(const [key,fn] of Object.entries(actions))this.$(key).addEventListener('click',fn);
    for(const key of ['mode','range','sources','recent','template','file','channels','track-preset'])this.$(key).addEventListener('change',()=>this.render());
    this.panel.addEventListener('input',()=>this.render());
  }

  bind(session,luna){
    this.clear();
    this.session=session;this.luna=luna;
    for(const collection of [session.tracks,session.buses,session.markers]){
      this.off.push(collection.onChange(()=>this.updateChoices()));
    }
    if(this.panel.open)void this.refresh();
  }

  clear(){
    this.generation++;
    this.off.splice(0).forEach(stop=>stop());
    this.session=this.luna=this.renderJob=null;
    this.recent=[];this.templates=[];this.trackPresets=[];this.loading=false;
    for(const key of ['recent','template','channels','from','to','sources','track-preset'])this.$(key).replaceChildren();
    for(const key of ['name','tag','file','start','end','midi'])this.$(key).value='';
    for(const key of ['status','media','tags','source-info'])this.$(key).textContent='';
    this.$('progress').hidden=true;
    this.render();
  }

  message(text,error=false){
    this.$('status').textContent=text;
    this.$('status').classList.toggle('error',error);
  }

  choices(key,rows,label,placeholder){
    const select=this.$(key),selected=Array.from(select.selectedOptions,option=>option.value);
    const items=rows.map(row=>new Option(label(row),row.id??row.uid));
    if(placeholder)items.unshift(new Option(placeholder,''));
    select.replaceChildren(...items);
    for(const item of items)if(selected.includes(item.value))item.selected=true;
  }

  updateChoices(){
    const s=this.session;
    if(!s||!this.panel.open)return;
    const markers=s.markers.items.filter(m=>Number.isSafeInteger(m.location.value)).sort((a,b)=>a.location.value-b.location.value);
    const label=m=>s.musical.timeline.formatBarBeat(m.location.value)+' · '+(m.name.value||'Marker');
    for(const key of ['from','to'])this.choices(key,markers,label,'Choose marker');
    this.choices('channels',s.channelsInOrder.filter(ch=>ch.folderMode?.value!=='container'&&
      (ch instanceof Luna.Track?['audio','instrument'].includes(ch.trackType.value):ch.busType.value==='aux')),
      ch=>ch.name.value||ch.id);
    this.render();
  }

  async refresh(){
    const s=this.session;
    if(!s||this.loading||!this.options.connected())return;
    const ticket=this.generation,workspace=this.luna.workspace;
    this.loading=true;this.message('Reading LUNA workspace…');this.updateChoices();
    const results=await Promise.allSettled([workspace.recent(30),workspace.templates(),s.sources?.reload(),this.luna.presets.query({deviceTypeId:'track',favorite:true,withTags:true,limit:200})]);
    if(ticket!==this.generation)return;
    this.loading=false;
    this.recent=results[0].value??[];this.templates=results[1].value??[];
    for(const key of ['recent','template']){
      const rows=key==='recent'?this.recent:this.templates;
      this.choices(key,rows,row=>row.name+(row.online===false?' · Offline':'')+(row.favorite?' ★':''),'Choose '+(key==='recent'?'session':'template'));
      for(const option of this.$(key).options)option.disabled=rows.some(row=>row.uid===option.value&&row.online===false);
    }
    this.trackPresets=(results[3].value??[]).filter(row=>!row.isInstrumentPreset&&!row.tags?.includes('Multi-Track')&&
      (row.tags?.includes('Audio')||row.tags?.includes('Instrument')));
    this.choices('track-preset',this.trackPresets,row=>row.name,'Choose favorite');
    const tags=this.recent.find(row=>row.uid===s.sessionPackageUid.value)?.tags;
    this.$('tags').textContent=tags?.length?'Tags · '+tags.join(', '):'';
    this.showSources();
    this.message(results.some(row=>row.status==='rejected')?'Some workspace lists are unavailable.':'');
    this.render();
  }

  showSources(){
    this.choices('sources',this.session?.sources?.items??[],src=>src.displayName.value||src.name.value||src.id,'Choose source');
  }

  render(){
    const s=this.session,editable=!!s&&this.options.idle()&&!s.readOnly.value&&!this.loading&&!this.renderJob;
    const stems=this.$('mode').value==='stems',range=this.$('range').value;
    this.$('channel-label').hidden=!stems;
    this.$('markers').hidden=range!=='markers';
    this.$('bars').hidden=range!=='custom';
    this.$('open').disabled=!editable||!this.$('recent').value;
    this.$('new').disabled=!editable||!this.$('template').value||!this.$('name').value.trim();
    this.$('track-create').disabled=!editable||!this.$('track-preset').value;
    this.$('midi-import').disabled=!editable||!this.$('midi').value.trim();
    this.$('tag-save').disabled=!editable||!s?.sessionPackageUid.value||!this.$('tag').value.trim();
    this.$('upload').disabled=!editable||!this.$('file').files.length;
    this.$('unused').disabled=!editable||!s?.sessionPackageUid.value;
    this.$('refresh').disabled=!editable;
    this.$('bounce').disabled=!editable||!this.$('folder').value.trim()||!this.$('prefix').value.trim()||
      (stems&&!this.$('channels').selectedOptions.length);
    this.$('abort').hidden=!this.renderJob;
    const src=s?.sources?.byId(this.$('sources').value);
    this.$('source-info').textContent=src?[src.format.value,src.stemFormat.value,src.sampleRate.value&&src.sampleRate.value+' Hz',
      Number.isFinite(src.length.value)?Luna.formatMinSec(src.length.value/1e9,{fraction:2}):''].filter(Boolean).join(' · '):'';
  }

  action(label,fn){
    const ticket=this.generation;
    this.options.action(async(s,valid)=>{
      if(ticket!==this.generation||!valid()||s!==this.session||s.readOnly.value)return;
      RemoteLogic.requireStopped(s);
      try{await fn(s,valid);}
      catch(error){if(ticket===this.generation)this.message(error.message,true);throw error;}
      finally{if(ticket===this.generation){this.$('progress').hidden=true;this.render();}}
    },label);
  }

  openSession(){
    const row=this.recent.find(item=>item.uid===this.$('recent').value&&item.online!==false);
    if(row)this.action('Open Session',()=>this.luna.sessions.openOrFocus(row.uid));
  }

  createSession(){
    const row=this.templates.find(item=>item.uid===this.$('template').value&&item.online!==false);
    const name=this.$('name').value.trim();
    if(row&&name)this.action('Create Session',()=>this.luna.sessions.createFromTemplate({templatePackageUid:row.uid,name}));
  }

  createTrack(){
    const preset=this.trackPresets.find(row=>row.uid===this.$('track-preset').value);
    if(preset)this.action('Create Track',s=>s.newTrackFromPreset(preset));
  }

  importMidi(){
    const path=this.$('midi').value.trim();
    this.action('Copy MIDI',async s=>{
      if(!path.startsWith('/')||!/\.midi?$/i.test(path)||path.split('/').includes('..'))throw Error('Enter an absolute .mid or .midi file path on the LUNA computer.');
      const file=await s.importPath(path,{type:'midi'});
      if(s===this.session){this.message('Copied '+file.name+' into the session MIDI folder.');this.$('midi').value='';}
    });
  }

  addTag(){
    const tag=this.$('tag').value.trim();
    if(tag)this.action('Add Tag',async s=>{
      await this.luna.workspace.addTag(s.sessionPackageUid.value,tag);
      if(s===this.session){this.$('tag').value='';await this.refresh();}
    });
  }

  async previewMedia(){
    this.action('Check Unused Media',async s=>{
      const result=await this.luna.workspace.unusedMedia(s.sessionPackageUid.value);
      if(s===this.session)this.$('media').textContent=result.unusedCount+' unused of '+result.totalFiles+
        ' files. '+result.onlyInBackupsCount+' used only by backups. Preview only.';
    });
  }

  upload(){
    const file=this.$('file').files[0];
    if(!file)return;
    this.action('Import Audio',async(s,valid)=>{
      if(!/\.(wav|aiff?|flac|mp3|m4a)$/i.test(file.name)||!file.size)throw Error('Choose a non-empty audio file.');
      const progress=this.$('progress');progress.hidden=false;progress.value=0;
      this.message('Uploading '+file.name+'…');
      const source=await s.uploadFile({bytes:file,onProgress:(sent,total)=>{
        if(!valid()||s!==this.session)throw Error('Upload canceled.');
        progress.value=sent/total;
      }});
      if(s===this.session){
        this.showSources();this.$('sources').value=source.id;
        this.message('Imported into Sources · '+file.name);this.$('file').value='';
      }
    });
  }

  range(s){
    let startTick,stopTick;
    switch(this.$('range').value){
      case 'markers':{
        const range=RemoteLogic.markerRange(s,this.$('from').value,this.$('to').value);
        startTick=range.start;stopTick=range.end;
        break;
      }
      case 'selection':
        startTick=s.context.selectionStart.value;stopTick=s.context.selectionStop.value;
        break;
      default:
        startTick=RemoteLogic.navigationTick(s,'bar',this.$('start').value);
        stopTick=RemoteLogic.navigationTick(s,'bar',this.$('end').value);
    }
    if(!Number.isSafeInteger(startTick)||!Number.isSafeInteger(stopTick)||startTick<0||stopTick<=startTick)throw Error('Choose a non-empty range in timeline order.');
    return {startTick,stopTick};
  }

  exportPlan(s){
    const selected=Array.from(this.$('channels').selectedOptions,option=>option.value);
    const channels=this.$('mode').value==='main'?[s.master]:selected.map(id=>s.tracks.byId(id)??s.buses.byId(id));
    if(!channels.length||channels.some(ch=>!ch))throw Error('Choose available channels.');
    const folder=this.$('folder').value.trim().replace(/\/+$/,'');
    if(!folder.startsWith('/')||folder.split('/').some(part=>part==='..'||part==='.')||/[\x00-\x1f]/.test(folder))throw Error('Use an absolute folder path on the LUNA computer.');
    const safe=text=>text.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,64);
    const prefix=safe(this.$('prefix').value);
    if(!prefix||prefix.startsWith('.'))throw Error('Enter a visible file prefix.');
    const suffix=crypto.randomUUID().slice(0,8);
    const outputPaths=channels.map((ch,i)=>folder+'/'+prefix+'-'+(i+1)+'-'+safe(ch.name.value||'Main')+'-'+suffix+'.wav');
    return {channelUids:channels.map(ch=>ch.id),outputPaths,range:this.range(s),realTime:this.$('realtime').checked,recordPoint:'post_pan'};
  }

  bounce(){
    this.action('Export WAV',async(s,valid)=>{
      if(this.$('range').value==='selection')await s.context.refreshSelection();
      if(!valid()||s!==this.session)return;
      RemoteLogic.requireStopped(s);
      const plan=this.exportPlan(s);
      this.message('Starting export…');
      const {render}=await s.bounce(plan);
      if(s!==this.session)return;
      this.renderJob=render;
      const progress=this.$('progress');
      progress.hidden=false;
      const update=()=>{progress.value=render.progress.value??0;};
      const stop=render.progress.onChange(update);
      update();this.render();
      try{
        const timeline=s.musical.timeline;
        const duration=timeline.seconds(plan.range.stopTick)-timeline.seconds(plan.range.startTick);
        await render.done(Math.max(600000,Math.ceil(duration*2000)+120000));
        if(s===this.session)this.message('Export complete on the LUNA computer\n'+plan.outputPaths.join('\n'));
      }catch(error){
        if(render.state.value==='aborted'||error.code==='aborted')throw Error('Export canceled.');
        throw error;
      }finally{
        stop();if(this.renderJob===render)this.renderJob=null;
      }
    });
  }

  async abort(){
    const render=this.renderJob;
    if(!render||render.isTerminal)return;
    this.$('abort').disabled=true;
    try{await render.abort();}
    catch(error){if(render===this.renderJob)this.message(error.message,true);}
    finally{this.$('abort').disabled=false;}
  }
}
