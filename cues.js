// Session-specific headphone cue mixing. Each strip edits the selected
// native cue output; main mix faders are independent.
class RemoteCues extends RemoteMixControls {
  constructor(options) {
    super(options);
    this.bank=0;
    this.bankSize=8;
    this.session=null;
    this.cueId='';
    this.sessionId='';
    this.presets=[];
    this.$('cue-select').addEventListener('change',()=>{
      this.cueId=this.$('cue-select').value;
      this.bank=0;
      this.$('cue-preset-status').textContent='Save and recall mixes in this session while stopped.';
      this.queueRender(true);
      this.renderPresets();
    });
    this.$('cue-search').addEventListener('input',()=>{this.bank=0;this.queueRender(true);});
    for(const [id,step] of [['cue-prev',-1],['cue-next',1]]){
      this.$(id).addEventListener('click',()=>this.step(step,true));
    }
    bindBankSwipe(this.$('cue-bank-label'),this.$('cue-strips'),direction=>this.step(direction,direction<0?'end':true));
    this.$('cue-mix-name').addEventListener('input',()=>this.refreshAvailability());
    this.$('cue-presets').addEventListener('change',()=>this.refreshAvailability());
    this.$('cue-save-form').addEventListener('submit',event=>{
      event.preventDefault();
      if(!this.$('cue-save').disabled)this.options.action(()=>this.save(),'Save cue mix');
    });
    this.$('cue-recall').addEventListener('click',()=>this.options.action(()=>this.recall(),'Recall cue mix'));
  }

  report(error) {
    const message=error?.message||String(error);
    this.options.report(message,true);
    this.$('cue-status').textContent=message;
  }

  activate(session) {
    if(!session||!this.options.connected()||this.session===session)return;
    this.deactivate();
    if(this.sessionId!==session.uid){
      this.sessionId=session.uid;this.bank=0;this.cueId='';
      this.$('cue-search').value='';this.$('cue-mix-name').value='';
    }
    this.session=session;
    this.scope=new Luna.Bindings();
    this.bindings=new Luna.Bindings();
    this.scope.on(session.tracks,()=>this.watchTree());
    this.scope.on(session.buses,()=>this.watchTree());
    this.watchTree();
    const store=session.storage.context('com.rmcg.luna_remote.cues');
    store.load().then(()=>{
      if(this.session!==session)return;
      this.store=store;
      this.scope.on(store.records,()=>this.watchPresets());
      this.watchPresets();
    }).catch(error=>{if(this.session===session)this.report(error);});
  }

  deactivate(reset=false) {
    for(const group of [this.scope,this.treeBindings,this.bindings,this.presetBindings])group?.dispose();
    this.scope=this.treeBindings=this.bindings=this.presetBindings=null;
    this.session=this.store=null;
    this.presets=[];
    this.guards.clear();
    for(const id of ['cue-strips','cue-master','cue-metronome','cue-select','cue-presets'])this.$(id).replaceChildren();
    for(const id of ['cue-status','cue-route','cue-preset-status'])this.$(id).textContent='';
    this.$('cue-bank-label').textContent='—';
    if(reset)this.sessionId='';
    this.refreshAvailability();
  }

  buses(session=this.session) {
    return (session?.buses.items??[]).filter(bus=>/^cue_\d+$/.test(bus.busType.value??''))
      .sort((a,b)=>Number(a.busType.value.slice(4))-Number(b.busType.value.slice(4)));
  }

  bus() {return this.buses().find(bus=>bus.id===this.cueId);}

  channels(session=this.session) {
    return (session?.channelsInOrder??[]).filter(ch=>ch instanceof Luna.Track?
      !['click','count_in'].includes(ch.trackType.value):ch.busType.value==='aux'&&ch.folderMode.value!=='container');
  }

  systemTracks(session=this.session) {
    return [session?.clickTrack,session?.countInTrack].filter(Boolean);
  }

  watchTree() {
    if(!this.session)return;
    this.treeBindings?.dispose();
    const group=this.treeBindings=new Luna.Bindings();
    const buses=this.buses(),select=this.$('cue-select');
    if(!buses.some(bus=>bus.id===this.cueId)){this.cueId=buses[0]?.id??'';this.bank=0;}
    select.replaceChildren(...buses.map(bus=>new Option(bus.name.value??bus.busType.value,bus.id)));
    select.value=this.cueId;
    for(const bus of buses)group.on(bus.name,()=>{
      const option=Array.from(select.options).find(o=>o.value===bus.id);
      if(option)option.textContent=bus.name.value??bus.busType.value;
    });
    for(const channel of this.channels()){
      group.on(channel.order,()=>this.queueRender());
      group.on(channel.name,()=>{if(this.$('cue-search').value.trim())this.queueRender();});
    }
    this.queueRender();
    this.renderPresets();
  }

  step(direction,scroll) {
    if(!this.session||this.bindings?.busy||this.$(direction<0?'cue-prev':'cue-next').disabled)return;
    this.bank+=direction;
    this.queueRender(scroll);
  }

  output(channel,bus) {
    const output=channel.outputs.byId(bus.busType.value);
    const assignments=output?.assignments.value??[];
    return output?.isCue&&assignments.some(a=>a.value===bus.id&&!a.connection_error)?output:null;
  }

  queueRender(scroll=false) {
    const session=this.session,group=this.bindings;
    if(!session||!group)return;
    void group.whenIdle(async()=>{
      if(group!==this.bindings)return;
      const bus=this.bus(),search=this.$('cue-search').value.trim().toLowerCase();
      const channels=this.channels().filter(ch=>String(ch.name.value??'').toLowerCase().includes(search));
      this.bank=Math.min(this.bank,Math.max(0,Math.ceil(channels.length/this.bankSize)-1));
      const from=this.bank*this.bankSize,bank=channels.slice(from,from+this.bankSize);
      const system=this.systemTracks(),load=bus?[bus,...system,...bank]:[];
      this.$('cue-status').textContent=bus?'Loading cue controls…':'No cue buses in this session.';
      const results=await Promise.allSettled(load.map(ch=>ch.loadStrip()));
      if(group!==this.bindings||bus!==this.bus())return;
      if(group.busy){this.queueRender(scroll);return;}
      group.clear();
      const failed=new Set(load.filter((_,index)=>results[index].status==='rejected'));
      const strips=this.$('cue-strips');
      strips.replaceChildren(...(bus?bank.map(ch=>this.strip(ch,bus,group,failed.has(ch))):[]));
      this.$('cue-master').replaceChildren();
      this.$('cue-metronome').replaceChildren();
      this.$('cue-route').textContent='';
      if(bus&&!failed.has(bus)){
        this.$('cue-master').append(this.levelRow(bus,bus.main,group,'Cue output',true));
        const route=()=>{
          const assignments=bus.main.assignments.value??[];
          const active=assignments.filter(a=>a.value&&!a.connection_error);
          this.$('cue-route').textContent=active.length?'Output · '+active.map(a=>a.name).join(', '):'No hardware output assigned. Assign cue outputs in LUNA.';
        };
        group.on(bus.main.assignments,route,{now:true});
      }
      for(const ch of system){
        if(failed.has(ch))continue;
        const title=ch===session.clickTrack?'Metronome':'Count-in';
        const output=bus&&this.output(ch,bus);
        if(output)this.$('cue-metronome').append(this.levelRow(ch,output,group,title+' · Cue',true));
        if(ch===session.clickTrack)this.$('cue-metronome').append(this.levelRow(ch,ch.main,group,'Metronome · Main',false));
      }
      if(scroll)strips.scrollLeft=scroll==='end'?strips.scrollWidth:0;
      this.$('cue-bank-label').textContent=channels.length&&bus?from+1+'–'+(from+bank.length)+' of '+channels.length:'No matching channels';
      this.$('cue-prev').disabled=!bus||this.bank===0;
      this.$('cue-next').disabled=!bus||from+bank.length>=channels.length;
      this.$('cue-status').textContent=!bus?'No cue buses in this session.':failed.size?failed.size+' channel(s) could not load.':'';
      this.refreshAvailability();
    }).catch(error=>{if(group===this.bindings)this.report(error);});
  }

  levelRow(channel,output,group,label,mute) {
    const row=this.node('div','cue-level-row'),value=this.node('span','mix-db','—');
    row.append(this.node('span','cue-level-label',label));
    const gain=output.controls.byId('gain');
    if(gain)row.append(this.range(gain,group,label+' level','cue-level',channel,value),value);
    const muteControl=output.controls.byId('mute');
    if(mute&&muteControl)row.append(this.toggle(muteControl,group,label+' mute','mix-mute',channel,'M'));
    return row;
  }

  strip(channel,bus,group,failed) {
    const strip=this.node('section','mix-strip cue-strip');
    strip.dataset.channel=channel.id;
    const name=this.node('div','mix-name');
    group.on(channel.name,()=>{name.textContent=channel.name.value??channel.id;name.title=name.textContent;strip.setAttribute('aria-label',name.textContent+' cue send');},{now:true});
    group.on(channel.color,()=>{if(Number.isFinite(channel.color.value))strip.style.setProperty('--strip-color','#'+(channel.color.value&0xffffff).toString(16).padStart(6,'0'));},{now:true});
    strip.append(name);
    const output=this.output(channel,bus);
    const candidate=channel.outputs.byId(bus.busType.value);
    if(candidate)group.on(candidate.assignments,()=>this.queueRender());
    if(failed||!output){
      strip.append(this.node('div','mix-container-info',failed?'Controls unavailable':'No cue route'));
      return strip;
    }
    const pans=this.node('div','mix-pan-block');
    for(const id of ['pan','pan_left','pan_right']){
      const control=output.controls.byId(id);
      if(!control)continue;
      const short=id==='pan_left'?'L':id==='pan_right'?'R':'P';
      const row=this.node('div','mix-pan-row'),value=this.node('span','mix-pan-value');
      row.append(this.node('span','',short),this.range(control,group,name.textContent+' cue '+id.replaceAll('_',' '),'mix-pan',channel,value),value);
      pans.append(row);
    }
    strip.append(pans);
    const faderRow=this.node('div','mix-faderrow'),db=this.node('div','mix-db','—'),gain=output.controls.byId('gain');
    if(gain)faderRow.append(this.range(gain,group,name.textContent+' cue level','mix-fader',channel,db));
    const {meter,clip}=this.meter(output,group);
    faderRow.append(meter);
    strip.append(faderRow,db,clip);
    const buttons=this.node('div','mix-buttons');
    for(const [id,label,short,style] of [['mute','mute','MUTE','mix-mute'],['pre_fader','pre-fader','PRE',''],['enabled','send enabled','ON','cue-on']]){
      const control=output.controls.byId(id);
      if(control)buttons.append(this.toggle(control,group,name.textContent+' cue '+label,style,channel,short));
    }
    strip.append(buttons);
    group.on(output.controls,()=>this.queueRender());
    return strip;
  }

  rangeAvailable(channel,control) {
    return this.options.canChange()&&super.rangeAvailable(channel,control);
  }

  refreshAvailability() {
    for(const [element,predicate] of this.guards)element.disabled=!predicate();
    const editable=!!this.bus()&&this.options.idle()&&!this.bindings?.busy&&!!this.store;
    this.$('cue-select').disabled=!this.options.canChange()||!this.buses().length;
    this.$('cue-save').disabled=!editable||!this.$('cue-mix-name').value.trim();
    this.$('cue-recall').disabled=!editable||!this.presets.some(p=>p.id===this.$('cue-presets').value);
  }

  watchPresets() {
    this.presetBindings?.dispose();
    this.presetBindings=new Luna.Bindings();
    for(const id of this.store?.records.value??[]){
      this.presetBindings.on(this.store.value(id,'mix'),()=>this.renderPresets());
    }
    this.renderPresets();
  }

  renderPresets() {
    const selected=this.$('cue-presets').value;
    this.presets=(this.store?.records.value??[]).map(id=>({id,...this.store.value(id,'mix').value}))
      .filter(p=>p.cue===this.cueId&&typeof p.name==='string'&&Array.isArray(p.rows));
    this.$('cue-presets').replaceChildren(new Option('Choose saved mix',''),...this.presets.map(p=>new Option(p.name,p.id)));
    this.$('cue-presets').value=this.presets.some(p=>p.id===selected)?selected:'';
    this.refreshAvailability();
  }

  async mixOutputs(session,bus) {
    const channels=[...this.channels(session),...this.systemTracks(session)];
    await Promise.all([bus,...channels].map(ch=>ch.loadStrip()));
    return [{channel:bus,output:bus.main},...channels.map(channel=>({channel,output:this.output(channel,bus)})).filter(row=>row.output)];
  }

  async save() {
    const session=this.session,bus=this.bus(),store=this.store,name=this.$('cue-mix-name').value.trim();
    if(!session||!bus||!store||!name)throw Error('Choose a cue and enter a mix name.');
    const outputs=await this.mixOutputs(session,bus);
    if(this.session!==session||this.bus()!==bus)throw Error('Cue selection changed. Try again.');
    const rows=outputs.map(({channel,output})=>({
      channel:channel.id,output:output.id,
      controls:Object.fromEntries(['gain','pan','pan_left','pan_right','mute','pre_fader','enabled'].flatMap(id=>{
        const control=output.controls.byId(id),value=control?.real.value;
        return typeof value==='boolean'?[[id,value]]:Number.isFinite(control?.normalized.value)?[[id,control.normalized.value]]:[];
      }))
    }));
    const id=crypto.randomUUID();
    await store.add(id,'mix',{name,cue:bus.id,rows,version:1});
    if(this.session!==session)return;
    this.$('cue-mix-name').value='';
    this.renderPresets();
    if(this.bus()===bus)this.$('cue-presets').value=id;
    this.$('cue-preset-status').textContent='Saved '+name+' in this session.';
    this.refreshAvailability();
  }

  async recall() {
    const session=this.session,bus=this.bus(),preset=this.presets.find(p=>p.id===this.$('cue-presets').value);
    if(!session||!bus||!preset||preset.version!==1)throw Error('Choose a saved cue mix.');
    const outputs=await this.mixOutputs(session,bus);
    if(this.session!==session||this.bus()!==bus)throw Error('Cue selection changed. Try again.');
    // Only recall matching native channel and output IDs. Deleted channels,
    // changed routing and unsupported controls are left alone.
    const available=new Map(outputs.map(row=>[row.channel.id,row]));
    const edits=[];
    let skipped=0;
    for(const row of preset.rows){
      const target=available.get(row.channel);
      if(!target||target.output.id!==row.output||target.channel.enabled.value===false){skipped++;continue;}
      for(const id of ['gain','pan','pan_left','pan_right','mute','pre_fader','enabled']){
        const control=target.output.controls.byId(id),value=row.controls?.[id];
        if(!control)continue;
        if(typeof value==='boolean'&&typeof control.real.value==='boolean'&&value!==control.real.value)edits.push(()=>control.real.set(value));
        else if(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1&&typeof control.real.value==='number'&&Math.abs(value-control.normalized.value)>1e-6)edits.push(()=>control.normalized.set(value));
      }
    }
    if(edits.length)await session.transaction('Recall Cue Mix',async()=>{for(const edit of edits)await edit();});
    if(this.session===session)this.$('cue-preset-status').textContent='Recalled '+preset.name+(skipped?' · '+skipped+' unavailable channel(s) skipped.':'.');
  }
}
