// Click controls are nested in Studio Setup. The paired device controls the
// desktop owner; only the desktop owns the audio-generating Shape track.
class RemoteSubdivision {
  constructor(options) {
    this.options=options;this.$=id=>document.getElementById(id);
    this.remote=Luna.addOnTarget()==='remote';this.generation=0;this.closing=Promise.resolve();
    this.$('subdivision-panel').addEventListener('toggle',()=>{if(this.$('subdivision-panel').open)void this.connectPanel();});
    this.$('subdivision-connect').addEventListener('click',()=>void this.connectPanel());
    this.$('subdivision-enable').addEventListener('click',()=>{
      const s=this.state();if(s)this.edit('setClick',[!(s.nativeMuted===false&&s.clickForTransport)],'Toggle click');
    });
    for(const button of document.querySelectorAll('[data-click-mode]'))button.addEventListener('click',()=>{
      if(this.state()?.mode!==button.dataset.clickMode)this.edit('setMode',[button.dataset.clickMode],'Set click source');
    });
    for(const button of document.querySelectorAll('[data-click-rate]'))button.addEventListener('click',()=>this.edit('setRate',[button.dataset.clickRate],'Set subdivision'));
    const palette=this.$('subdivision-palette');
    for(const name of Object.keys(ShapeClick.palettes))palette.add(new Option(name,name));
    const custom=new Option('Custom','custom');custom.disabled=true;palette.add(custom);
    palette.addEventListener('change',()=>this.edit('setPalette',[palette.value],'Set click palette'));
    this.$('subdivision-mixdown').addEventListener('click',()=>this.edit('selectMixdownRange',[],'Select mixdown range'));
    this.rows=ShapeClick.roles.map((name,index)=>{
      const row=document.createElement('div');row.className='subdivision-voice';
      const label=document.createElement('label');label.textContent=name;
      const sound=document.createElement('select');sound.setAttribute('aria-label',`${name} sound`);
      sound.append(new Option('Choose a sound',''));
      for(const choice of ShapeClick.voiceOptions[index])sound.append(new Option(choice.label,choice.id));
      sound.addEventListener('change',()=>this.edit('setVoiceSound',[index,sound.value],`Set ${name} sound`));
      const fader=document.createElement('input');fader.type='range';fader.min='0';fader.max='1';fader.step='0.001';fader.setAttribute('aria-label',`${name} level`);
      fader.addEventListener('pointerdown',()=>{fader.dataset.dragging='true';});
      for(const event of ['pointerup','pointercancel','blur'])fader.addEventListener(event,()=>delete fader.dataset.dragging);
      fader.addEventListener('change',()=>this.edit('setRoleLevel',[index,Number(fader.value)],`Set ${name} level`));
      const output=document.createElement('output');output.className='hint subdivision-level';
      const mute=document.createElement('button');mute.type='button';mute.textContent='M';mute.setAttribute('aria-label',`Mute ${name}`);
      mute.addEventListener('click',()=>this.edit('setRoleMuted',[index,!this.state()?.mutedRoles[index]],`Mute ${name}`));
      label.append(sound);row.append(label,fader,output,mute);this.$('subdivision-voices').append(row);
      return {row,sound,fader,output,mute};
    });
    this.render();
  }
  state(){return this.remote?this.client?.state():this.owner?.state();}
  fullShape(){return Array.isArray(this.stock?.value)||this.state()?.mode==='shape';}
  message(text,error=false){this.error=error?text:'';this.notice=text;this.render();}
  async clear(){
    ++this.generation;this.session=null;this.luna=null;this.connecting=false;this.error='';this.notice='';
    this.stockOff?.();this.stockOff=null;this.stock=null;
    const client=this.client,owner=this.owner,release=this.release;this.client=this.owner=this.release=null;
    this.closing=this.closing.then(async()=>{
      try{await client?.close();}finally{try{await release?.();}finally{await owner?.close();}}
    }).catch(error=>console.warn('Click controller close:',error));
    this.render();await this.closing;
  }
  async bind(session,luna){
    if(this.session===session&&this.luna===luna)return;
    const previous=this.clear();const ticket=this.generation;this.session=session;this.luna=luna;
    await previous;if(ticket!==this.generation)return;
    // Read the original native flags stored by either subdivision controller.
    const store=session.storage.context('com.rmcg.subdivision-click');
    void store.reload({levels:2,commands:false,flatvalue:true}).then(()=>{
      if(ticket!==this.generation)return;
      this.stock=store.value('shape_click','stock');
      this.stockOff=this.stock.onChange(()=>this.options.changed());
      this.options.changed();
    }).catch(()=>{});
    if(!this.remote){
      const owner=new RemoteSubdivisionController.DesktopOwner(luna,session,()=>{if(ticket===this.generation)this.changed();},error=>{if(ticket===this.generation)this.message(error.message??String(error),true);});
      try{
        await owner.start();if(ticket!==this.generation){await owner.close();return;}
        this.owner=owner;
        const release=await RemoteSubdivisionController.serve(session,owner,error=>{if(ticket===this.generation)this.message(error.message??String(error),true);});
        if(ticket===this.generation)this.release=release;else{await release();await owner.close();return;}
      }catch(error){await owner.close().catch(()=>{});if(ticket===this.generation){this.owner=null;this.message(error.message??String(error),true);}}
    }
    if(ticket===this.generation){this.render();if(this.$('subdivision-panel').open)void this.connectPanel();}
  }
  changed(){this.render();this.options.changed();}
  async connectPanel(){
    if(!this.session||!this.options.connected()||this.connecting)return;
    const ticket=this.generation;this.connecting=true;this.error='';this.notice='Connecting to desktop click controller…';this.render();
    try{
      if(this.remote){
        if(!this.client?.state()){
          await this.client?.close();this.client=null;
          const client=await RemoteSubdivisionController.connect(this.luna,this.session,()=>{if(ticket===this.generation)this.changed();});
          if(ticket!==this.generation){await client.close();return;}
          this.client=client;
        }
        await this.client.invoke('initialize',[]);
      }else{
        if(!this.owner)throw Error('Desktop click controller is starting. Retry Connect.');
        await this.owner.invoke('initialize',[]);
      }
      if(ticket===this.generation)this.notice='';
    }catch(error){if(ticket===this.generation){this.error=error.message??String(error);this.notice=this.error;}}
    finally{if(ticket===this.generation){this.connecting=false;this.changed();}}
  }
  edit(method,args,label){
    const transportOwner=this.remote?this.client:this.owner;
    if(!transportOwner||!this.options.canChange()||this.connecting)return;
    if(['setMode','selectMixdownRange'].includes(method)&&!this.options.idle())return;
    const ticket=this.generation;this.error='';this.notice='';
    this.options.action(async(session,valid)=>{
      if(!valid()||ticket!==this.generation)return;
      try{await transportOwner.invoke(method,args);}
      catch(error){if(ticket===this.generation)this.message(error.message??String(error),true);throw error;}
      if(ticket===this.generation)this.changed();
    },label);
  }
  renderAvailability(){
    const state=this.state(),online=!!this.session&&this.options.connected();
    const enabled=online&&!!state&&!this.connecting&&this.options.canChange();
    const idle=enabled&&this.options.idle();
    const shape=state?.mode!==undefined&&state.mode!=='luna';
    this.$('subdivision-connect').disabled=!online||this.connecting||!this.options.canChange();
    this.$('subdivision-connect').textContent=state?'Reconnect':'Connect / Retry';
    this.$('subdivision-enable').disabled=!enabled||(!state?.initialized&&!idle);
    for(const button of document.querySelectorAll('[data-click-mode]'))button.disabled=!idle;
    for(const button of document.querySelectorAll('[data-click-rate]'))button.disabled=!enabled||!shape;
    this.$('subdivision-palette').disabled=!enabled||!shape;
    this.$('subdivision-mixdown').disabled=!idle||!shape||!state?.hasMusic;
    for(const [index,row] of this.rows.entries()){
      const part=state?.parts?.[index];
      row.sound.disabled=row.fader.disabled=row.mute.disabled=!enabled||!shape||!part;
    }
  }
  render(){
    const state=this.state(),source=state?.mode??'luna';
    const shape=source!=='luna';const active=state?.nativeMuted===false&&state?.clickForTransport===true;
    const label=source==='hybrid'?'LUNA + Shape':source==='shape'?'All Shape':'LUNA Click';
    this.$('subdivision-summary').textContent=state?`${label}${shape?' · '+state.rate:''}`:'Click';
    this.$('subdivision-enable').textContent=active?'Click On':'Click Off';
    this.$('subdivision-enable').setAttribute('aria-pressed',String(active));
    for(const b of document.querySelectorAll('[data-click-mode]'))b.setAttribute('aria-pressed',String(b.dataset.clickMode===source));
    for(const b of document.querySelectorAll('[data-click-rate]'))b.setAttribute('aria-pressed',String(b.dataset.clickRate===state?.rate));
    this.$('subdivision-shape-panel').hidden=!shape;
    if(state){
      this.$('subdivision-palette').value=state.palette??'Studio Claves';
      this.rows.forEach((row,index)=>{
        const part=state.parts?.[index];
        row.row.hidden=(source==='hybrid'&&index<2)||(index===3&&state.rate==='1/8');
        row.sound.value=state.sounds?.[index]??'';
        row.output.textContent=part?.volume.display.value??'—';
        if(part&&!row.fader.dataset.dragging)row.fader.value=part.volume.normalized.value;
        row.mute.setAttribute('aria-pressed',String(state.mutedRoles?.[index]===true));
      });
    }
    let line=this.notice||(!this.session?'Open a LUNA session.':!state?'Connect to the desktop click controller.':state.owner);
    if(!this.notice&&state){
      if(state.countingIn)line+=' · Native count-in';
      else if(shape&&state.pastArrangement)line+=' · Beyond arrangement end';
      else if(shape&&!state.usingShape)line+=' · Stop to prepare Shape';
      else if(shape&&!state.hasMusic)line+=' · Practice click';
      else if(!active)line+=' · Click off';
    }
    this.$('subdivision-status').textContent=line;
    this.$('subdivision-status').classList.toggle('setup-error',!!this.error);
    this.renderAvailability();
  }
}
