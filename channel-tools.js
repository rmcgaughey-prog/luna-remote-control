class RemoteChannelTools {
  constructor(mixer){
    this.mixer=mixer;
    this.$=key=>document.getElementById('channel-'+key);
    this.generation=0;
    this.params=new Luna.Bindings();
    this.scope=new Luna.Bindings();
    this.actions={
      favorite:()=>this.mixer.toggleFavorite(this.channel),'new-group':()=>this.createGroup(),
      rename:()=>this.rename(),paint:()=>this.paint(),safe:()=>this.edit('Solo Safe',ch=>ch.soloSafe.toggle()),
      move:()=>this.moveFolder(),'new-bus':()=>this.create(false),'new-folder':()=>this.create(true),
      assign:()=>this.route('assign'),retarget:()=>this.route('retarget'),unassign:()=>this.route('unassign'),
      'set-mode':()=>this.automation(),'read-points':()=>this.points(),'point-save':()=>this.setPoint(),
      find:()=>this.search(false),'find-presets':()=>this.search(true),load:()=>this.loadPlugin(),
      clear:()=>this.removePlugin(),copy:()=>this.transfer(true),transfer:()=>this.transfer(false),
      'preset-load':()=>this.preset(false),star:()=>this.preset(true),
      'group-add':()=>this.group(true),'group-remove':()=>this.group(false)
    };
    for(const [key,fn] of Object.entries(this.actions))this.$(key).addEventListener('click',fn);
    for(const key of ['tools','plugins']){
      this.$(key).addEventListener('toggle',()=>{if(this.$(key).open)this.refresh();});
      this.$(key).addEventListener('input',()=>{this.confirmation=null;this.refreshAvailability();});
    }
    this.$('output').addEventListener('change',()=>this.routes());
    this.$('slot').addEventListener('change',()=>this.selectSlot());
    this.$('destination').addEventListener('change',()=>this.destinations());
    this.$('param-search').addEventListener('input',()=>this.drawParams());
    this.$('points').addEventListener('change',()=>{
      const point=this.channel?.gain.automation.breakpoints.find(p=>String(p.tick)===this.$('points').value);
      if(point){
        this.$('point-time').value=this.session.musical.timeline.formatBarBeat(point.tick);
        this.$('point-value').value=point.value;
      }
    });
  }

  close(){
    ++this.generation;
    this.scope.clear();this.params.clear();this.slotOff?.();this.slotOff=null;
    this.channel=this.session=this.client=this.confirmation=null;
    this.$('params').replaceChildren();
    this.$('status').textContent='';
    this.$('tools').open=this.$('plugins').open=false;
    for(const key of ['slot','destination','dest-slot','results','preset','output','bus','remove-route','folder','group','points'])this.$(key).replaceChildren();
    for(const key of ['name','new-name','search','category','tag','preset-search','param-search','point-time','point-value'])this.$(key).value='';
    this.presets=[];this.catalog=[];this.slotKey=null;
  }

  bind(channel){
    this.close();
    this.channel=channel;this.session=this.mixer.session;this.client=this.mixer.client;
    this.$('name').value=channel.name.value??'';
    this.$('color').value='#'+((channel.color.value??0)&0xffffff).toString(16).padStart(6,'0');
    this.$('automation').value=channel.automationMode.value??'read';
    this.scope.on(channel.folderUid,()=>{this.$('folder').value=channel.folderUid.value??'';});
    this.scope.on(channel.automationMode,()=>{this.$('automation').value=channel.automationMode.value;});
    if(channel.soloSafe)this.scope.on(channel.soloSafe.real,()=>this.refreshAvailability());
    for(const list of [this.session.tracks,this.session.buses,this.session.groups])this.scope.on(list,()=>this.refresh());
    const ticket=this.generation;
    void this.session.groups.load().then(()=>{if(ticket===this.generation)this.refresh();}).catch(()=>{});
    this.refresh();
  }

  message(text,error=false){
    this.$('status').textContent=text;this.$('status').classList.toggle('error',error);
  }

  choices(key,items,placeholder){
    const select=this.$(key),previous=select.value;
    const options=items.map(([id,name])=>new Option(name,id));
    if(placeholder)options.unshift(new Option(placeholder,''));
    select.replaceChildren(...options);
    if(options.some(item=>item.value===previous))select.value=previous;
  }

  refresh(){
    const ch=this.channel,s=this.session;
    if(!ch)return;
    const names=items=>items.map(item=>[item.id,item.name.value||item.id]);
    const channels=s.channelsInOrder.filter(item=>item.folderMode?.value!=='container');
    this.choices('folder',names(s.folders.filter(item=>item!==ch)),'Top level');
    if(!this.$('tools').open)this.$('folder').value=ch.folderUid.value??'';
    this.choices('group',names(s.groups.sorted),'Choose group');
    this.choices('destination',names(channels));
    this.choices('output',ch.outputs.items.filter(out=>out.isSend||out.id==='main').map(out=>[out.id,
      out.isSend?'Send '+(out.index+1)+(out.assigned?' · Assigned':' · Empty'):'Main output']));
    this.choices('bus',names(s.buses.items.filter(bus=>bus!==ch&&bus.busType.value==='aux'&&!bus.isFolder)),'Choose aux bus');
    this.choices('slot',ch.effectSlots.map((slot,i)=>[slot.id,(i+1)+' · '+(slot.pluginName.value||slot.pluginId.value||'Empty')]));
    this.routes();
    if(this.$('plugins').open){this.selectSlot();void this.destinations();}
    this.refreshAvailability();
  }

  get slot(){return this.channel?.effects.byId(this.$('slot').value);}
  get output(){return this.channel?.outputs.byId(this.$('output').value);}
  get destination(){return this.session?.channelsInOrder.find(ch=>ch.id===this.$('destination').value);}
  get groupRow(){return this.session?.groups.byId(this.$('group').value);}

  canEdit(){
    return !!this.channel&&this.mixer.options.idle()&&!this.session.readOnly.value&&
      this.channel.enabled.value!==false&&!this.channel.frozen.value&&!this.mixer.bindings?.busy&&!this.mixer.detailBindings?.busy&&!this.params.busy;
  }

  refreshAvailability(){
    const ch=this.channel;
    if(!ch)return;
    const enabled=this.canEdit(),slot=this.slot,active=slot&&!slot.isEmpty&&!slot.frozen.value;
    const output=this.output,route=!!output&&!!this.$('bus').value;
    const preset=this.presets.find(p=>p.uid===this.$('preset').value);
    const available={
      safe:!!ch.soloSafe&&ch.soloSafe.real.value!==undefined,move:!ch.isMaster,
      'group-add':!!this.groupRow&&!this.groupRow.members.value?.includes(ch.id),
      'group-remove':!!this.groupRow&&this.groupRow.members.value?.includes(ch.id),
      assign:route&&output.isSend,retarget:route&&!ch.isMaster,unassign:!!output?.isSend&&!!this.$('remove-route').value,
      find:!!slot,load:!!slot&&!slot.frozen.value&&!!this.$('results').value,clear:active,
      copy:active&&!!this.$('dest-slot').value,transfer:active&&!!this.$('dest-slot').value,
      'find-presets':active,'preset-load':active&&!!preset,star:active&&!!preset,
      'read-points':!!ch.gain,'point-save':!!ch.gain&&!!this.$('point-value').value
    };
    for(const key of Object.keys(this.actions))this.$(key).disabled=!enabled||(key in available&&!available[key]);
    this.$('favorite').setAttribute('aria-pressed',String(this.mixer.favorites.has(ch.id)));
    this.$('safe').setAttribute('aria-pressed',String(ch.soloSafe?.on===true));
    this.$('star').textContent=preset?.favorite?'Unfavorite':'Favorite';
    for(const input of this.$('params').querySelectorAll('button,input,select'))input.disabled=(!enabled&&!this.params.busy)||!active;
  }

  edit(label,fn){
    const ticket=this.generation;
    this.mixer.options.action(async(s,valid)=>{
      if(ticket!==this.generation||s!==this.session||!valid()||s.readOnly.value)return;
      RemoteLogic.requireStopped(s);
      const ch=this.channel;
      if(!ch||ch.frozen.value||ch.enabled.value===false)throw Error('This channel is unavailable.');
      try{
        await fn(ch,s);
        if(ticket===this.generation){this.message(label+' complete');this.refresh();}
      }catch(error){if(ticket===this.generation)this.message(error.message,true);throw error;}
    },label);
  }

  confirm(key,message){
    if(this.confirmation===key){this.confirmation=null;return true;}
    this.confirmation=key;this.message(message+' Tap again to confirm.');
    return false;
  }

  rename(){
    const name=this.$('name').value.trim();
    if(!name)return this.message('Enter a channel name.',true);
    this.edit('Rename',ch=>ch.name.set(name));
  }

  paint(){
    const color=(0xff000000|parseInt(this.$('color').value.slice(1),16))>>>0;
    this.edit('Apply Color',ch=>ch.color.set(color));
  }

  moveFolder(){
    const id=this.$('folder').value;
    this.edit('Move to Folder',(ch,s)=>s.moveToFolder([ch],id||null));
  }

  create(folder){
    const name=this.$('new-name').value.trim();
    if(!name)return this.message('Enter a bus or folder name.',true);
    this.edit(folder?'Create Folder':'Create Aux',async(ch,s)=>{
      await (folder?s.newFolder({name,mode:'container'}):s.newBus({name}));
      if(s===this.session)this.$('new-name').value='';
    });
  }

  createGroup(){
    const name=this.$('new-name').value.trim();
    if(!name)return this.message('Enter a name for the mix group.',true);
    this.edit('Create Mix Group',async(ch,s)=>{
      const group=await s.groups.add({name,attributes:['mix'],members:[ch]});
      if(s===this.session&&ch===this.channel){this.refresh();this.$('group').value=group.id;this.$('new-name').value='';}
    });
  }

  group(add){
    const group=this.groupRow;
    if(group)this.edit(add?'Add to Group':'Remove from Group',ch=>add?group.addMembers([ch]):group.removeMembers([ch]));
  }

  routes(){
    const out=this.output,rows=out?.destinations.value??[];
    this.$('route').textContent=rows.map(d=>d.name+(d.error?' · '+d.error:'')).join(' + ')||'Unassigned';
    this.choices('remove-route',rows.map(d=>[d.uid,d.name]),'Choose assignment');
    this.refreshAvailability();
  }

  route(action){
    const output=this.output,bus=this.$('bus').value,uid=this.$('remove-route').value;
    if(!output)return;
    const routes=output.destinations.value??[];
    if(action==='retarget'&&routes.length&&!this.confirm('replace:'+output.id+':'+bus+':'+routes.map(d=>d.uid),'Replace all destinations on '+output.id+'?'))return;
    this.edit('Update Routing',async(ch,s)=>{
      if(action==='unassign'){
        if(!output.isSend||!uid||!routes.some(d=>d.uid===uid))throw Error('Choose one assigned send.');
        await output.unassign(uid);
      }else{
        const target=s.buses.byId(bus);
        if(!target||target===ch||target.busType.value!=='aux')throw Error('Choose a different aux bus.');
        if(action==='assign'&&(!output.isSend||routes.some(d=>d.busUid===bus)))throw Error('Choose an unused send destination.');
        if(action==='retarget'&&ch.isMaster)throw Error('Main routing is managed in LUNA.');
        await output[action](target);
      }
      await output.loadDestinations();
    });
  }

  automation(){
    const mode=this.$('automation').value;
    this.edit('Automation Mode',async ch=>{
      await ch.setAutomationMode(mode);
      await Luna.settle(()=>ch.automationMode.value===mode,'Confirm mode');
    });
  }

  async points(){
    const ticket=this.generation,lane=this.channel.gain.automation;
    try{
      await lane.reload();
      if(ticket!==this.generation)return;
      this.choices('points',lane.breakpoints.map(p=>[String(p.tick),this.session.musical.timeline.formatBarBeat(p.tick)+' · '+p.value]),'Choose breakpoint');
    }catch(error){if(ticket===this.generation)this.message(error.message,true);}
  }

  setPoint(){
    const value=Number(this.$('point-value').value),position=this.$('point-time').value;
    this.edit('Set Breakpoint',async(ch,s)=>{
      const tick=RemoteLogic.navigationTick(s,'bar',position),lane=ch.gain.automation;
      if(!Number.isFinite(value))throw Error('Enter a finite native value.');
      await lane.reload();
      RemoteLogic.requireStopped(s);
      if(lane.breakpoints.some(p=>p.tick===tick))await lane.setValue(tick,value);
      else await lane.insert([{tick,value}]);
      if(s===this.session&&ch===this.channel)await this.points();
    });
  }

  async destinations(){
    const dest=this.destination,ticket=this.generation;
    this.$('dest-slot').replaceChildren();
    if(!dest)return;
    try{
      await dest.effects.load();
      if(ticket!==this.generation||dest!==this.destination)return;
      this.choices('dest-slot',dest.effectSlots.flatMap((slot,i)=>slot.isEmpty&&!slot.frozen.value?[[slot.id,'Slot '+(i+1)]]:[]),'Choose empty slot');
      this.refreshAvailability();
    }catch(error){if(ticket===this.generation)this.message(error.message,true);}
  }

  selectSlot(){
    const slot=this.slot,key=slot&&[slot.id,slot.pluginId.value,slot.instanceId.value].join(':');
    if(this.slotKey===key)return;
    this.slotKey=key;this.catalog=[];this.presets=[];
    this.slotOff?.();this.slotOff=slot?.controls.onChange(()=>this.drawParams());
    this.$('results').replaceChildren();this.$('preset').replaceChildren();
    this.drawParams();this.refreshAvailability();
  }

  drawParams(){
    const slot=this.slot,group=this.params;
    if(group.busy){void group.whenIdle(()=>this.drawParams());return;}
    group.clear();
    const area=this.$('params');area.replaceChildren();
    if(!slot||slot.isEmpty)return;
    const query=this.$('param-search').value.toLowerCase();
    const controls=slot.params.filter(control=>String(control.name.value??control.id).toLowerCase().includes(query));
    for(const control of controls.slice(0,100)){
      const name=control.name.value||control.id;
      const row=this.mixer.node('div','channel-param'),display=this.mixer.node('output');
      const paint=()=>{display.textContent=control.displayOrValue.value??'—';};
      group.on(control.displayOrValue,paint,{now:true});
      let input;
      if(control.isSwitch&&typeof control.real.value==='boolean'){
        input=this.mixer.toggle(control,group,name,'','On');
      }else if(control.discrete.value&&control.realValues.value?.length){
        input=document.createElement('select');input.setAttribute('aria-label',name);
        const values=control.realValues.value;
        values.forEach((value,i)=>input.add(new Option(control.displayValues.value?.[i]??String(value),String(i))));
        group.on(control.real,()=>{input.selectedIndex=values.indexOf(control.real.value);},{now:true});
        input.addEventListener('change',()=>{const value=values[input.selectedIndex];this.edit(name,()=>control.real.set(value));});
      }else if(Number.isFinite(control.normalized.value)){
        input=this.mixer.range(control,group,name,'',this.channel,display);
      }else continue;
      row.append(this.mixer.node('span','',name),input,display);area.append(row);
    }
    if(controls.length>100)area.append(this.mixer.node('p','hint','Showing 100 parameters. Search to narrow the list.'));
    this.refreshAvailability();
  }

  async search(presets){
    const ticket=this.generation,slot=this.slot,pluginId=slot?.pluginId.value;
    if(!slot)return;
    const query=this.$(presets?'preset-search':'search').value.trim();
    const list=presets?'preset':'results';
    this.message('Searching…');
    try{
      const tag=this.$('tag').value.trim(),category=this.$('category').value.trim();
      const rows=presets?await this.client.presets.query({pluginId,search:query,withTags:true,
        favorite:this.$('preset-favorites').checked||undefined,tags:tag||undefined,limit:200}):
        await slot.validPlugins({search:query,categories:category?[category]:undefined,favoritesOnly:this.$('favorites').checked,limit:200});
      if(ticket!==this.generation||slot!==this.slot||pluginId!==slot.pluginId.value)return;
      if(presets)this.presets=rows;else this.catalog=rows;
      this.choices(list,rows.map(row=>[presets?row.uid:row.pluginId,(row.favorite?'★ ':'')+row.name+
        (presets&&row.tags?.length?' · '+row.tags.join(', '):'')]),rows.length?'Choose result':'No matches');
      this.$(list).value='';
      this.message(rows.length+' results');this.refreshAvailability();
    }catch(error){if(ticket===this.generation)this.message(error.message,true);}
  }

  loadPlugin(){
    const slot=this.slot,plugin=this.catalog.find(item=>item.pluginId===this.$('results').value);
    if(!slot||!plugin)return;
    if(!slot.isEmpty&&!this.confirm('load:'+this.slotKey+':'+plugin.pluginId,'Replace this plug-in and its settings?'))return;
    this.edit('Load Plug-in',async()=>{
      await slot.setPlugin(plugin.pluginId,{pluginName:plugin.name});
      await slot.controls.reload();
      if(slot===this.slot)this.drawParams();
      this.mixer.watchDetail();
    });
  }

  removePlugin(){
    const slot=this.slot;
    if(!slot||slot.isEmpty||!this.confirm('clear:'+this.slotKey,'Remove this plug-in?'))return;
    this.edit('Remove Plug-in',async()=>{
      await slot.clear();await Luna.settle(()=>slot.isEmpty,'Confirm removal');
    });
  }

  transfer(copy){
    const slot=this.slot,dest=this.destination,target=dest?.effects.byId(this.$('dest-slot').value);
    if(!slot||slot.isEmpty||!target||!target.isEmpty||dest.frozen.value||target.frozen.value)return;
    this.edit(copy?'Copy Plug-in':'Move Plug-in',()=>copy?slot.copyTo(target):slot.moveTo(target));
  }

  preset(favorite){
    const slot=this.slot,row=this.presets.find(item=>item.uid===this.$('preset').value);
    if(!slot||slot.isEmpty||!row)return;
    this.edit(favorite?'Update Favorite':'Recall Preset',async()=>{
      if(favorite){
        await this.client.presets.setFavorite(row,!row.favorite,{pluginId:slot.pluginId.value});
        await this.search(true);
      }else{
        await slot.loadPreset(row.uid);
        await Luna.settle(()=>slot.presetUid.value===row.uid,'Confirm plug-in preset',{refresh:()=>slot.reload()});
      }
    });
  }
}
