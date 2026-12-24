// Shared live mixer controls for the main and cue consoles.
class RemoteMixControls {
  constructor(options) {
    this.options=options;
    this.guards=new Map();
    this.$=id=>document.getElementById(id);
  }

  node(tag,className,text) {
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(text!==undefined)node.textContent=text;
    return node;
  }

  guard(el,group,predicate) {
    this.guards.set(el,predicate);
    group.add(()=>this.guards.delete(el));
    el.disabled=!predicate();
  }

  rangeAvailable(channel,control) {
    return this.options.connected()&&channel.enabled.value!==false&&Number.isFinite(control.normalized.value);
  }

  range(control,group,label,className,channel,display) {
    const input=this.node('input',className);
    input.type='range';input.min='0';input.max='1000';input.step='1';input.setAttribute('aria-label',label);
    const paint=()=>{
      const text=control.display.value??'—';
      if(display)display.textContent=text;
      input.setAttribute('aria-valuetext',text);
      input.disabled=!this.rangeAvailable(channel,control);
    };
    Luna.bindRange(input,control,{bindings:group,onError:e=>this.report(e),onBegin:()=>this.refreshAvailability(),onEnd:()=>queueMicrotask(()=>this.refreshAvailability())});
    group.on(control.display,paint,{now:true});group.on(control.normalized,paint);
    group.on(channel.enabled,paint);
    this.guard(input,group,()=>this.rangeAvailable(channel,control));
    return input;
  }

  toggle(control,group,label,className,channel,shortLabel) {
    const button=this.node('button',className,shortLabel);
    button.setAttribute('aria-label',label);button.title=label;
    const paint=()=>{button.setAttribute('aria-pressed',String(control.on===true));this.refreshAvailability();};
    group.on(control.real,paint,{now:true});
    this.guard(button,group,()=>this.options.canChange()&&channel.enabled.value!==false&&control.real.value!==undefined);
    button.addEventListener('click',()=>this.options.action(()=>control.toggle(),label));
    return button;
  }

  meter(channel,group) {
    const meter=this.node('div','mix-meter');
    meter.setAttribute('aria-label','Level meter');
    const clip=this.node('div','mix-clip','—');
    let streams=[];
    const fraction=value=>Math.max(0,Math.min(1,Number.isFinite(value)?value:0));
    const draw=()=>{
      const levels=channel.meter.level.value??[],peaks=channel.meter.peak.value??[];
      const count=Math.max(1,Math.min(8,channel.meter.numStreams.value??(levels.length||1)));
      if(count!==streams.length){
        streams=Array.from({length:count},()=>{
          const s=this.node('div','mix-meter-stream');
          const cover=this.node('i','mix-meter-cover'),peak=this.node('b','mix-meter-peak');
          s.append(cover,peak);return {s,cover,peak};
        });
        meter.replaceChildren(...streams.map(stream=>stream.s));
      }
      streams.forEach(({cover,peak},i)=>{
        cover.style.transform='scaleY('+(1-fraction(levels[i]))+')';
        peak.style.transform='translateY('+((1-fraction(peaks[i]??levels[i]))*100)+'%)';
      });
      const overloaded=(channel.meter.clip.value??[]).some(value=>value>0);
      meter.classList.toggle('clip',overloaded);clip.classList.toggle('on',overloaded);
      clip.textContent=overloaded?'CLIP':'—';
    };
    for(const prop of [channel.meter.level,channel.meter.peak,channel.meter.clip,channel.meter.numStreams])group.on(prop,draw);
    draw();
    return {meter,clip};
  }

}

// Allow ordinary scrolling inside a bank. An additional outward swipe at
// either edge changes banks; swiping the bank label goes directly to a bank.
function bindBankSwipe(label,scroller,onBank) {
  for(const element of [label,scroller]){
    let start=null;
    element.addEventListener('touchstart',event=>{
      start=null;
      if(event.touches.length!==1||event.target.closest('input,button,select,textarea'))return;
      const touch=event.touches[0];
      start={id:touch.identifier,x:touch.clientX,y:touch.clientY,
        left:element===label||scroller.scrollLeft<=4,
        right:element===label||scroller.scrollLeft+scroller.clientWidth>=scroller.scrollWidth-4};
    },{passive:true});
    element.addEventListener('touchcancel',()=>{start=null;},{passive:true});
    element.addEventListener('touchend',event=>{
      const touch=start&&Array.from(event.changedTouches).find(t=>t.identifier===start.id);
      if(!touch)return;
      const dx=touch.clientX-start.x,dy=touch.clientY-start.y;
      if(Math.abs(dx)>=60&&Math.abs(dx)>Math.abs(dy)*1.5){
        if(dx<0&&start.right)onBank(1);
        if(dx>0&&start.left)onBank(-1);
      }
      start=null;
    },{passive:true});
  }
}

// Remote mixer. Uses LUNA's own continuous control bindings so fader gestures
// have native taper, automation and undo behavior.
class RemoteMixer extends RemoteMixControls {
  constructor(options) {
    super(options);
    this.tools=new RemoteChannelTools(this);
    this.favorites=new Set();
    this.bankSize=8;
    this.bank=0;
    this.collapsed=new Set();
    this.detailGeneration=0;
    this.presetGeneration=0;
    this.presetRows=[];
    this.session=null;
    this.client=null;
    this.mixerSessionId=null;
    this.detailChannel=null;
    this.bindings=null;
    this.treeBindings=null;
    this.detailBindings=null;
    this.$('mix-search').addEventListener('input',()=>{this.bank=0;this.revealedChannel=null;this.queueRender();});
    this.$('mix-filter').addEventListener('change',()=>{this.bank=0;this.revealedChannel=null;this.queueRender();});
    this.$('mix-prev').addEventListener('click',()=>{this.bank=Math.max(0,this.bank-1);this.queueRender(true);});
    this.$('mix-next').addEventListener('click',()=>{this.bank++;this.queueRender(true);});
    bindBankSwipe(this.$('mix-bank-label'),this.$('mix-strips'),direction=>{
      if(this.bindings?.busy)return;
      if(this.$(direction<0?'mix-prev':'mix-next').disabled)return;
      this.bank+=direction;this.queueRender(direction<0?'end':true);
    });
    this.$('mix-detail-close').addEventListener('click',()=>this.closeDetail());
    this.$('mix-preset-search-form').addEventListener('submit',event=>{event.preventDefault();void this.searchPresets();});
    this.$('mix-presets').addEventListener('change',()=>this.refreshAvailability());
    this.$('mix-apply-preset').addEventListener('click',()=>this.applyPreset());
  }

  report(error) {
    const message=error?.message||String(error);
    this.options.report(message,true);
    this.$('mix-status').textContent=message;
  }

  activate(session,client) {
    if(!session||!client||!this.options.connected())return;
    if(this.session===session)return;
    this.deactivate();
    if(this.mixerSessionId!==session.uid){
      this.bank=0;
      this.collapsed.clear();
      this.$('mix-search').value='';
      this.$('mix-filter').value='all';
      this.mixerSessionId=session.uid;
      this.favoriteKey='luna-remote.mixer-favorites.'+session.uid;
      try{
        const ids=JSON.parse(localStorage.getItem(this.favoriteKey)??'[]');
        this.favorites=new Set(Array.isArray(ids)?ids:[]);
      }catch{this.favorites=new Set();}
    }
    this.session=session;
    this.client=client;
    this.bindings=new Luna.Bindings();
    this.scope=new Luna.Bindings();
    this.scope.on(session.tracks,()=>this.watchTree());
    this.scope.on(session.buses,()=>this.watchTree());
    this.watchTree();
  }

  deactivate(reset=false) {
    this.closeDetail();
    this.revealedChannel=null;
    for(const group of [this.scope,this.treeBindings,this.bindings])group?.dispose();
    this.scope=this.treeBindings=this.bindings=null;
    this.session=null;
    this.client=null;
    this.guards.clear();
    this.$('mix-strips').replaceChildren();
    this.$('mix-bank-label').textContent='—';
    this.$('mix-status').textContent='';
    if(reset)this.mixerSessionId=null;
  }

  watchTree() {
    if(!this.session)return;
    this.treeBindings?.dispose();
    const group=this.treeBindings=new Luna.Bindings();
    for(const ch of this.session.channelsInOrder){
      for(const prop of [ch.order,ch.folderUid,ch.folderMode].filter(Boolean))group.on(prop,()=>this.queueRender());
      group.on(ch.name,()=>{if(this.$('mix-search').value.trim())this.queueRender();});
      if(ch instanceof Luna.Track){group.on(ch.recordEnabled,()=>{if(this.$('mix-filter').value==='armed')this.queueRender();});group.on(ch.comments,()=>this.queueRender());}
    }
    if(this.detailChannel&&!this.session.channelsInOrder.includes(this.detailChannel))this.closeDetail();
    this.queueRender();
  }

  focusChanged() {
    if (!this.session) return;
    this.bank=0;this.revealedChannel=null;
    if(this.detailChannel&&!this.options.trackAllowed(this.detailChannel))this.closeDetail();
    this.queueRender(true);
  }

  rows(session) {
    const mode=this.$('mix-filter').value;
    const search=this.$('mix-search').value.trim().toLowerCase();
    const tree=Luna.folderTree(session);
    return tree.visibleRows({
      collapsed:mode==='all'&&!search&&!this.options.trackViewFocused()?this.collapsed:[],
      filter:row=>{
        const ch=row.channel;
        if(ch.id===this.revealedChannel)return true;
        const system=ch instanceof Luna.Bus?!['aux','master'].includes(ch.busType.value): ['click','count_in'].includes(ch.trackType.value);
        if(search&&!String(ch.name.value??'').toLowerCase().includes(search))return false;
        if(mode==='system')return system;
        if(system)return false;
        if(!this.options.trackAllowed(ch,mode==='armed'))return false;
        if(mode==='favorites')return this.favorites.has(ch.id);
        if(mode==='tracks')return ch instanceof Luna.Track||row.isFolder;
        if(mode==='buses')return ch instanceof Luna.Bus;
        if(mode==='armed')return ch instanceof Luna.Track&&ch.recordEnabled.value===true;
        return true;
      }
    });
  }

  toggleFavorite(channel){
    if(this.favorites.has(channel.id))this.favorites.delete(channel.id);
    else this.favorites.add(channel.id);
    try{localStorage.setItem(this.favoriteKey,JSON.stringify([...this.favorites]));}catch{}
    if(this.$('mix-filter').value==='favorites')this.queueRender();
    this.tools.refreshAvailability();
  }

  revealChannel(channel) {
    if(!this.session)return;
    this.$('mix-search').value='';
    this.$('mix-filter').value='all';
    this.collapsed.clear();
    this.revealedChannel=channel.id;
    const index=this.rows(this.session).findIndex(row=>row.channel.id===channel.id);
    if(index<0)return;
    this.bank=Math.floor(index/this.bankSize);
    this.queueRender({channel:channel.id});
  }

  queueRender(scroll=false) {
    const group=this.bindings,session=this.session;
    if(!group||!session)return;
    void group.whenIdle(async()=>{
      if(group!==this.bindings||session!==this.session)return;
      const rows=this.rows(session);
      this.bank=Math.min(this.bank,Math.max(0,Math.ceil(rows.length/this.bankSize)-1));
      const from=this.bank*this.bankSize,bank=rows.slice(from,from+this.bankSize);
      const channels=bank.map(row=>row.channel).filter(ch=>ch.folderMode?.value!=='container');
      this.$('mix-status').textContent='Loading channels…';
      const loads=await Promise.allSettled(channels.map(ch=>ch.loadStrip()));
      if(group!==this.bindings||session!==this.session)return;
      if(group.busy){this.queueRender(scroll);return;}
      group.clear();
      const failed=new Set(channels.filter((_,i)=>loads[i].status==='rejected'));
      this.$('mixer-panel').querySelector('.mix-console').classList.toggle('has-folder',bank.some(row=>row.isFolder));
      this.$('mix-strips').replaceChildren(...bank.map(row=>this.strip(row.channel,row,group,failed.has(row.channel))));
      if(scroll){
        const strips=this.$('mix-strips');
        if(scroll.channel){
          const strip=Array.from(strips.children).find(el=>el.dataset.channel===scroll.channel);
          strip?.scrollIntoView({block:'nearest',inline:'nearest'});
        }else strips.scrollLeft=scroll==='end'?strips.scrollWidth:0;
      }
      this.$('mix-bank-label').textContent=rows.length?`${from+1}–${from+bank.length} of ${rows.length}`:'No matching channels';
      this.$('mix-prev').disabled=this.bank===0;
      this.$('mix-next').disabled=from+bank.length>=rows.length;
      this.$('mix-status').textContent=failed.size?`${failed.size} channel(s) could not load.`:'';
      this.refreshAvailability();
    }).catch(error=>{if(group===this.bindings)this.report(error);});
  }

  refreshAvailability() {
    if(!this.session)return;
    for(const [el,predicate] of this.guards)el.disabled=!predicate();
    const row=this.presetRows.find(p=>p.uid===this.$('mix-presets').value);
    const channel=this.detailChannel;
    const editable=!!channel&&this.options.idle()&&channel.frozen.value!==true&&channel.enabled.value!==false&&!this.bindings?.busy&&!this.detailBindings?.busy;
    this.$('mix-apply-preset').disabled=!editable||!row;
    this.tools.refreshAvailability();
  }

  kind(channel) {
    if(channel instanceof Luna.Bus)return channel.isMaster?'Master':channel.folderMode.value==='summing'?'Summing folder':channel.folderMode.value==='container'?'Folder':channel.busType.value==='aux'?'Aux bus':channel.busType.value??'Bus';
    return channel.trackType.value==='instrument'?'Instrument':channel.trackType.value==='audio'?(channel.stemFormat.value==='stereo'?'Stereo audio':'Mono audio'):channel.trackType.value??'Track';
  }

  recordButton(channel, group, key, letter, className, label) {
    const button = this.node('button', className, letter);
    const available = () => this.options.idle() && RemoteLogic.recordControlAvailable(channel, key);
    const paint = () => {
      button.setAttribute('aria-pressed', String(channel[key].value === true));
      const name = channel.name.value ?? channel.id;
      button.setAttribute('aria-label', `${label} ${name}`);
      button.title = `${label} ${name}`;
      if (key === 'inputMonitor') {
        button.classList.toggle('monitoring', channel.inputMonitoring.value === true);
        if (channel.inputMonitoring.value === true && channel.inputMonitor.value !== true) button.title += ' · Auto input monitoring active';
      }
      this.refreshAvailability();
    };
    for (const prop of [channel[key], channel.name, channel.frozen, channel.enabled]) group.on(prop, paint);
    if (key === 'inputMonitor') group.on(channel.inputMonitoring, paint);
    this.guard(button, group, available);
    paint();
    button.addEventListener('click', () => {
      if (!available()) return;
      this.options.action((session, valid) => RemoteLogic.toggleRecordControl(channel, key, () => valid() && this.options.transportStopped()), label);
    });
    return button;
  }

  strip(channel,row,group,failed) {
    const strip=this.node('section','mix-strip'+(channel.isMaster?' master':''));
    strip.dataset.channel=channel.id;
    const name=this.node('div','mix-name'),kind=this.node('div','mix-kind');
    const paintName=()=>{
      name.textContent=channel.name.value??channel.id;name.title=name.textContent;
      kind.textContent=this.kind(channel);
      strip.setAttribute('aria-label',name.textContent+' mixer strip');
    };
    group.on(channel.name,paintName,{now:true});
    group.on(channel.enabled,()=>this.refreshAvailability());
    group.on(channel.stemFormat,paintName);
    group.on(channel.color,()=>{if(Number.isFinite(channel.color.value)&&!channel.isMaster)strip.style.setProperty('--strip-color','#'+(channel.color.value&0xffffff).toString(16).padStart(6,'0'));},{now:true});
    strip.append(name,kind);
    if(row?.isFolder){
      const folder=this.node('button','mix-folder');
      const paint=()=>{folder.textContent=(this.collapsed.has(channel.id)?'▸ ':'▾ ')+row.childIds.length+' items';folder.setAttribute('aria-expanded',String(!this.collapsed.has(channel.id)));};
      paint();
      folder.setAttribute('aria-label','Expand or collapse '+name.textContent);
      folder.disabled=this.$('mix-filter').value!=='all'||!!this.$('mix-search').value.trim();
      folder.addEventListener('click',()=>{
        if(this.collapsed.has(channel.id))this.collapsed.delete(channel.id);else this.collapsed.add(channel.id);
        this.queueRender();
      });
      strip.append(folder);
    }else strip.append(this.node('div','mix-folder-placeholder'));
    if(row?.depth)strip.title='Folder depth '+row.depth;
    if(failed||channel.folderMode?.value==='container'){
      strip.append(this.node('div','mix-container-info',failed?'Controls unavailable':'Container folder'));
      return strip;
    }

    const pans=this.node('div','mix-pan-block');
    const panControls=['pan','pan_left','pan_right'].map(id=>channel.main.controls.byId(id)).filter(Boolean);
    for(const control of panControls){
      const label=control.id==='pan_left'?'L':control.id==='pan_right'?'R':'P';
      const value=this.node('span','mix-pan-value');
      const panRow=this.node('div','mix-pan-row');
      panRow.append(this.node('span','',label),this.range(control,group,name.textContent+' '+(label==='L'?'left pan':label==='R'?'right pan':'pan'),'mix-pan',channel,value),value);
      pans.append(panRow);
    }
    strip.append(pans);
    const faderRow=this.node('div','mix-faderrow');
    const db=this.node('div','mix-db','—');
    const gain=channel.main.controls.byId('gain');
    if(gain)faderRow.append(this.range(gain,group,name.textContent+' gain','mix-fader',channel,db));
    const {meter,clip}=this.meter(channel,group);
    faderRow.append(meter);
    strip.append(faderRow,db,clip);
    const recordControls=this.node('div','mix-record-controls');
    if(channel instanceof Luna.Track&&RemoteLogic.isRecordTrack(channel)){
      recordControls.append(this.recordButton(channel,group,'recordEnabled','R','mix-record-arm','Record enable'),this.recordButton(channel,group,'inputMonitor','I','mix-input-monitor','Input monitor'));
    }else recordControls.setAttribute('aria-hidden','true');
    strip.append(recordControls);
    const buttons=this.node('div','mix-buttons');
    const mute=channel.main.controls.byId('mute'),solo=channel.controls.byId('solo');
    if(mute)buttons.append(this.toggle(mute,group,name.textContent+' mute','mix-mute',channel,'MUTE'));
    if(solo)buttons.append(this.toggle(solo,group,name.textContent+' solo','mix-solo',channel,'SOLO'));
    strip.append(buttons);
    const detail=this.node('button','mix-details-button','FX / Sends');
    detail.title='Inserts, aux sends and track presets';
    detail.addEventListener('click',()=>void this.openDetail(channel));
    strip.append(detail);
    strip.classList.toggle('selected',channel===this.detailChannel);
    group.on(channel.main.controls,()=>this.queueRender());
    return strip;
  }

  closeDetail() {
    this.tools.close();
    this.detailGeneration++;
    this.presetGeneration++;
    this.detailBindings?.dispose();
    this.detailScope?.dispose();
    this.detailBindings=this.detailScope=null;
    this.detailChannel=null;
    this.presetRows=[];
    this.$('mix-detail').hidden=true;
    this.$('mix-inserts').replaceChildren();
    this.$('mix-insert-status').textContent='';
    this.$('mix-insert-status').classList.remove('error');
    this.$('mix-sends').replaceChildren();
    this.$('mix-presets').replaceChildren();
    for(const strip of this.$('mixer-panel').querySelectorAll('.mix-strip.selected'))strip.classList.remove('selected');
  }

  async openDetail(channel) {
    if(!this.session||!this.options.connected())return;
    this.closeDetail();
    this.detailChannel=channel;
    const token=this.detailGeneration,scope=this.detailScope=new Luna.Bindings();
    this.detailBindings=new Luna.Bindings();
    this.$('mix-detail').hidden=false;
    this.$('mix-detail-title').textContent=channel.name.value??channel.id;
    for(const strip of this.$('mixer-panel').querySelectorAll('.mix-strip'))strip.classList.toggle('selected',strip.dataset.channel===channel.id);
    this.$('mix-inserts').textContent='Loading inserts…';
    this.$('mix-sends').textContent='Loading sends…';
    this.$('mix-preset-search').value='';
    const category=this.presetCategory(channel);
    this.$('mix-preset-panel').hidden=!category;
    const state=()=>{this.$('mix-detail-title').textContent=channel.name.value??channel.id;this.$('mix-current-preset').textContent=channel.presetName.value?'Current · '+channel.presetName.value:'No track preset selected';this.refreshAvailability();};
    for(const prop of [channel.name,channel.presetName,channel.presetUid,channel.frozen,channel.enabled])scope.on(prop,state);
    state();
    try{
      await Promise.all([channel.effects.load(),channel.outputs.load()]);
      if(token!==this.detailGeneration)return;
      scope.on(channel.effects,()=>this.watchDetail());
      scope.on(channel.outputs,()=>this.watchDetail());
      this.tools.bind(channel);
      this.watchDetail();
      if(category)void this.searchPresets();
      if(this.$('mix-detail').getBoundingClientRect().top>innerHeight-100)this.$('mix-detail').scrollIntoView({block:'nearest',behavior:'auto'});
    }catch(error){if(token===this.detailGeneration)this.report(error);}
  }

  watchDetail() {
    const channel=this.detailChannel,group=this.detailBindings,token=this.detailGeneration;
    if(!channel||!group)return;
    void group.whenIdle(async()=>{
      if(token!==this.detailGeneration)return;
      const slots=channel.effects.items;
      const loaded=slots.filter(slot=>!slot.isEmpty&&!Luna.isInsertAliasPluginId(slot.pluginId.value??''));
      const sendSlots=channel.outputs.items.filter(output=>output.isSend);
      const sends=sendSlots.filter(output=>output.assigned);
      await Promise.allSettled([...loaded.filter(slot=>slot.id!=='tape').map(slot=>slot.controls.load()),...sends.map(send=>Promise.all([send.controls.load(),send.loadDestinations()]))]);
      if(token!==this.detailGeneration)return;
      if(group.busy){this.watchDetail();return;}
      group.clear();
      // Changes to the slot or routing list rebuild the detail, after any gesture.
      for(const slot of slots){group.on(slot.pluginId,()=>this.watchDetail());if(slot.id!=='tape')group.on(slot.bypassControl,()=>this.watchDetail());}
      for(const send of sendSlots)group.on(send.assignments,()=>this.watchDetail());
      this.$('mix-inserts').replaceChildren(...(loaded.length?loaded.map(slot=>this.insertRow(slot,channel,group)):[this.node('p','hint','No loaded inserts.')]));
      this.$('mix-sends').replaceChildren(...(sends.length?sends.map(send=>this.sendRow(send,channel,group)):[this.node('p','hint','No assigned aux sends.')]));
      this.tools.refresh();
      this.refreshAvailability();
    }).catch(error=>{if(token===this.detailGeneration)this.report(error);});
  }

  insertRow(slot,channel,group) {
    const row=this.node('div','mix-insert-row'),name=this.node('span'),bypass=this.node('button','mix-bypass');
    const slotName=slot.id==='tape'?'Tape':slot.isEffectSlot?'Insert '+(Number(slot.id.split('_').at(-1))+1):slot.id.startsWith('record_fx_')?'Rec FX '+(Number(slot.id.split('_').at(-1))+1):slot.id.replaceAll('_',' ');
    const paint=()=>{
      name.textContent=slotName+' · '+(slot.pluginName.value||this.client?.plugins.byId(slot.pluginId.value??'')?.name.value||slot.pluginId.value||'');
      if(slot.pluginError.value)name.textContent+=' · '+slot.pluginError.value;
      const state=RemoteLogic.insertBypassState(slot);
      bypass.textContent=state===true?'Bypassed':state===false?'Active':'Loading…';
      bypass.setAttribute('aria-pressed',String(state===true));
    };
    const controlId=slot.id==='tape'?null:slot.bypassControl.value;
    const controlValue=controlId?slot.controls.get(controlId).value:undefined;
    for(const prop of [slot.pluginName,slot.enabled,slot.bypassed,slot.pluginPower,slot.bypassControlActiveLow,slot.pluginError,slot.frozen,controlValue].filter(Boolean))
      group.on(prop,()=>{paint();this.refreshAvailability();});
    paint();
    bypass.setAttribute('aria-label','Toggle bypass '+slotName+' '+channel.name.value);
    this.guard(bypass,group,()=>this.options.canChange()&&channel.frozen.value!==true&&channel.enabled.value!==false&&slot.frozen.value!==true&&(!slot.id.startsWith('record_fx_')||this.options.idle())&&typeof RemoteLogic.insertBypassState(slot)==='boolean');
    bypass.addEventListener('click',()=>{
      const target=RemoteLogic.insertBypassState(slot)!==true,client=this.client,token=this.detailGeneration;
      this.options.action(async(s,mayContinue)=>{
        const status=this.$('mix-insert-status');
        const show=(text,error=false)=>{
          if(token!==this.detailGeneration)return;
          status.textContent=text;status.classList.toggle('error',error);
        };
        show(target?'Bypassing '+slotName+'…':'Activating '+slotName+'…');
        try{
          await RemoteLogic.setInsertBypass(slot,target,client,Luna.settle,mayContinue);
          paint();this.refreshAvailability();
          show(slotName+(target?' bypassed.':' active.'));
        }catch(error){show(error.message,true);throw error;}
      },target?'Bypass insert':'Activate insert');
    });
    row.append(name,bypass);return row;
  }

  sendRow(send,channel,group) {
    const row=this.node('div','mix-send-row'),label=this.node('span','mix-send-label'),readout=this.node('span','mix-send-readout');
    const paint=()=>{label.textContent='Send '+((send.index??0)+1)+' · '+(send.destinations.value??[]).map(d=>d.name+(d.error?' ('+d.error+')':'')).join(' + ');};
    group.on(send.destinations,paint,{now:true});
    row.append(label);
    const gain=send.controls.byId('gain');
    if(gain)row.append(this.range(gain,group,label.textContent+' gain','mix-send-gain',channel,readout),readout);
    for(const [id,labelText] of [['mute','Mute'],['pre_fader','Pre'],['enabled','On']]){
      const control=send.controls.byId(id);
      if(control)row.append(this.toggle(control,group,label.textContent+' '+labelText,'mix-send-toggle',channel,labelText));
    }
    for(const control of ['pan','pan_left','pan_right'].map(id=>send.controls.byId(id)).filter(Boolean)){
      const pan=this.node('div','mix-send-pan');
      const title=control.id==='pan_left'?'Pan L':control.id==='pan_right'?'Pan R':'Pan';
      const value=this.node('span','mix-send-readout');
      pan.append(this.node('span','',title),this.range(control,group,label.textContent+' '+title,'mix-send-pan-slider',channel,value),value);
      row.append(pan);
    }
    return row;
  }

  presetCategory(channel) {
    if(channel instanceof Luna.Bus)return channel.busType.value==='aux'||channel.isMaster?'Bus':null;
    return channel.trackType.value==='audio'?'Audio':channel.trackType.value==='instrument'?'Instrument':null;
  }

  async searchPresets() {
    const channel=this.detailChannel,client=this.client,category=channel&&this.presetCategory(channel);
    if(!category||!client)return;
    const token=++this.presetGeneration,select=this.$('mix-presets');
    this.presetRows=[];select.replaceChildren(new Option('Searching…',''));this.refreshAvailability();
    try{
      const results=await client.presets.query({deviceTypeId:'track',tags:[category],withTags:true,search:this.$('mix-preset-search').value.trim(),limit:200});
      if(token!==this.presetGeneration||channel!==this.detailChannel)return;
      // Multi-track and instrument-plugin presets are separate workflows.
      this.presetRows=results.filter(row=>!row.tags?.includes('Multi-Track')&&!row.isInstrumentPreset);
      select.replaceChildren(new Option(this.presetRows.length?'Choose a preset':'No matching presets',''));
      for(const row of this.presetRows)select.append(new Option(row.name+(row.favorite?' ★':'')+(row.factory?'':' (user)'),row.uid));
      this.$('mix-preset-status').textContent='Applying a preset replaces this channel’s mixer settings, plug-ins and sends.';
      this.refreshAvailability();
    }catch(error){if(token===this.presetGeneration){select.replaceChildren(new Option('Preset library unavailable',''));this.report(error);}}
  }

  applyPreset() {
    const channel=this.detailChannel,preset=this.presetRows.find(row=>row.uid===this.$('mix-presets').value);
    if(!channel||!preset||!this.options.idle()||this.bindings?.busy||this.detailBindings?.busy)return;
    this.options.action(async s=>{
      RemoteLogic.requireStopped(s);
      if(channel.frozen.value===true||!s.channelsInOrder.includes(channel))throw Error('Choose an available, unfrozen channel.');
      await channel.loadPreset(preset);
      if(channel===this.detailChannel){await channel.effects.reload();await channel.outputs.reload();this.watchDetail();}
      this.queueRender();
    },'Apply track preset');
  }
}
globalThis.RemoteMixer=RemoteMixer;
