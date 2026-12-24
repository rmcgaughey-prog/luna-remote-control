class RemoteClipTrace {
  constructor(options) {
    this.options=options;
    this.$=id=>document.getElementById('cliptrace-'+id);
    this.remote=Luna.addOnTarget()==='remote';
    this.generation=0;
    this.closing=Promise.resolve();
    this.$('panel').addEventListener('toggle',()=>{
      if(this.$('panel').open){void this.connect();this.render();}
    });
    this.$('connect').addEventListener('click',()=>void this.connect());
    this.$('monitor').addEventListener('click',()=>void this.invoke('monitor',[!this.state()?.monitoring]));
    for(const id of ['filter','search'])this.$(id).addEventListener('input',()=>this.render());
    this.$('locate').addEventListener('click',()=>void this.invoke('locate',[this.selected]));
    this.$('show').addEventListener('click',()=>{
      const channel=this.channel(this.selectedRow());
      if(channel)this.options.showChannel(channel);
    });
    for(const [id,loop] of [['once',false],['loop',true]])this.$(id).addEventListener('click',()=>{
      void this.invoke('audition',[this.selected,Number(this.$('pre').value),Number(this.$('post').value),loop]);
    });
    this.$('stop').addEventListener('click',()=>void this.invoke('stop'));
    this.$('ignore').addEventListener('click',()=>void this.invoke('ignore',[this.selected,this.selectedRow()?.state==='open']));
    for(const id of ['pre','post']){
      for(const seconds of [0,1,2,5,10,15,30])this.$(id).add(new Option(seconds+' sec',seconds));
      this.$(id).value='5';
    }
    this.render();
  }

  state(){return this.remote?this.client?.state():this.owner?.state();}
  findings(){return this.remote?this.rows??[]:this.owner?.list?.rows??[];}
  selectedRow(){return this.findings().find(row=>RemoteClipTraceController.key(row)===this.selected);}
  channel(row){return row&&this.session?RemoteClipTraceController.channelFor(this.session,row):undefined;}

  clear(){
    ++this.generation;
    this.session=this.luna=this.field=this.rows=this.selected=null;
    this.connecting=this.busy=false;
    this.error='';this.revision=undefined;this.refreshToken=null;
    this.off?.();this.off=null;
    const {client,owner,release}=this;
    this.client=this.owner=this.release=null;
    this.closing=this.closing.then(async()=>{
      try{await client?.close();}
      finally{try{await release?.();}finally{await owner?.close();}}
    }).catch(error=>console.warn('ClipTrace close:',error));
    this.render();
    return this.closing;
  }

  async bind(session,luna){
    if(this.session===session&&this.luna===luna)return;
    const previous=this.clear(),ticket=this.generation;
    this.session=session;this.luna=luna;
    await previous;
    if(ticket!==this.generation)return;
    if(!this.remote){await this.connect();return;}
    if(this.$('panel').open)await this.connect();
    else this.render();
  }

  fail(error){
    this.error=error.message??String(error);
    this.render();
  }

  async connect(){
    if(!this.session||!this.options.connected()||this.connecting||this.state())return;
    const {context,bridge,loadOptions,Owner}=RemoteClipTraceController;
    const ticket=this.generation,{session,luna}=this;
    const current=()=>ticket===this.generation;
    const changed=()=>{if(current())this.changed();};
    const report=error=>{if(current())this.fail(error);};
    this.connecting=true;this.error='';this.render();
    try{
      if(this.remote){
        await this.client?.close();
        this.client=null;
        const store=session.storage.context(context);
        await store.reload(loadOptions);
        if(!current())return;
        this.field=store.value('log','findings');
        this.off?.();
        this.off=this.field.onChange(()=>{
          if(!current())return;
          this.rows=RemoteClipTraceController.availableRows(this.field.value);
          this.render();
        });
        this.rows=RemoteClipTraceController.availableRows(this.field.value);
        const client=await RemoteSubdivisionController.connect(luna,session,changed,bridge,'ClipTrace');
        if(!current()){await client.close();return;}
        this.client=client;this.revision=undefined;
      }else{
        const owner=new Owner(luna,session,changed,report);
        try{
          await owner.start();
          if(!current()){await owner.close();return;}
          const release=await RemoteSubdivisionController.serve(session,owner,report,bridge);
          if(!current()){await release();await owner.close();return;}
          this.owner=owner;this.release=release;
        }catch(error){await owner.close().catch(()=>{});throw error;}
      }
    }catch(error){report(error);}
    finally{if(current()){this.connecting=false;this.changed();}}
  }

  changed(){
    const revision=this.state()?.revision;
    if(this.remote&&this.client&&revision!==undefined&&revision!==this.revision&&!this.refreshToken){
      const ticket=this.generation,token=this.refreshToken={};
      const {context,loadOptions,availableRows}=RemoteClipTraceController;
      void this.session.storage.context(context).reload(loadOptions).then(()=>{
        if(ticket!==this.generation)return;
        this.rows=availableRows(this.field?.value);this.revision=revision;
      }).catch(error=>{if(ticket===this.generation)this.fail(error);}).finally(()=>{
        if(this.refreshToken===token){this.refreshToken=null;this.render();
          if(this.revision===revision&&this.state()&&this.state()?.revision!==revision)this.changed();
        }
      });
    }
    this.render();
    this.options.changed();
  }

  async invoke(method,args=[]){
    const client=this.remote?this.client:this.owner;
    if(!client||this.busy||!this.options.canChange())return;
    const ticket=this.generation;
    this.error='';this.busy=true;this.renderAvailability();
    try{await client.invoke(method,args);}
    catch(error){if(ticket===this.generation)this.fail(error);}
    finally{if(ticket===this.generation){this.busy=false;this.changed();}}
  }

  renderAvailability(){
    const state=this.state(),transport=this.session?.transport,row=this.selectedRow();
    const enabled=!!state&&!this.connecting&&!this.busy&&this.options.canChange();
    const idle=enabled&&this.options.idle()&&!state.audition&&!transport?.recordEnabled.value;
    this.$('connect').hidden=!!state||this.connecting||!this.session;
    this.$('connect').disabled=!this.options.connected();
    this.$('monitor').disabled=!enabled||!!state?.starting||!!state?.audition;
    this.$('monitor').textContent=state?.monitoring?'Pause Monitoring':'Start Monitoring';
    for(const id of ['locate','once','loop','pre','post'])this.$(id).disabled=!idle||!row;
    this.$('stop').disabled=!enabled||!state?.audition;
    this.$('show').disabled=!this.channel(row);
    this.$('ignore').disabled=!enabled||!row;
    this.$('ignore').textContent=row?.state==='ignored'?'Restore':'Ignore';
  }

  render(){
    const state=this.state();
    this.$('summary').textContent=state
      ?(state.starting?'Discovering':state.monitoring?'Monitoring':'Paused')+' · '+state.open+' open'
      :this.connecting?'Connecting…':'';
    this.$('status').textContent=this.error||(state?.audition?([state.audition.loop?'Loop audition':'Audition playing',state.notice].filter(Boolean).join(' · ')):
      state?.notice||(this.connecting?'Connecting to LUNA…':state?'Monitoring is paused.':this.session?'Connect to the desktop ClipTrace monitor.':'Open a LUNA session to use ClipTrace.'));
    this.$('status').classList.toggle('cliptrace-error',!!this.error);
    this.renderAvailability();
    if(!this.$('panel').open)return;
    const search=this.$('search').value.trim().toLowerCase(),filter=this.$('filter').value;
    const matches=this.findings().filter(row=>row.state===filter&&[row.channelName,row.stage,row.pluginName,row.route].some(value=>String(value??'').toLowerCase().includes(search)));
    const rows=matches.slice(-100).reverse();
    const signature=JSON.stringify([this.selected,rows]);
    if(signature!==this.signature){
      this.signature=signature;
      const list=this.$('list'),focused=list.contains(document.activeElement)?document.activeElement.dataset.finding:undefined;
      const buttons=rows.map(row=>{
        const key=RemoteClipTraceController.key(row),button=document.createElement('button');
        button.type='button';button.dataset.finding=key;button.setAttribute('aria-pressed',String(this.selected===key));
        const title=document.createElement('strong');
        title.textContent=row.channelName||'Audio device';
        const time=document.createElement('span');
        time.textContent='~'+this.time(row.seconds);
        const stage=document.createElement('small');
        stage.textContent=[row.stage,row.streamLabel,row.count>1?'×'+row.count:''].filter(Boolean).join(' · ');
        button.append(title,time,stage);
        button.addEventListener('click',()=>{this.selected=key;this.render();});
        return button;
      });
      list.replaceChildren(...buttons);
      buttons.find(button=>focused&&button.dataset.finding===focused)?.focus({preventScroll:true});
    }
    this.$('empty').hidden=matches.length>0&&matches.length<=100;
    this.$('empty').textContent=matches.length>100?'Showing 100 most recent matches. Refine your search.':'No matching findings.';
    const row=this.selectedRow();
    this.$('detail').hidden=!row;
    if(row){
      this.$('finding').textContent=[row.channelName,row.stage,'~'+this.time(row.seconds),row.streamLabel,row.pluginName,row.route?'Routed to '+row.route:''].filter(Boolean).join(' · ');
      this.$('tip').textContent=OLLogic.tips[row.tip]??'Compare the levels feeding this meter and replay the section.';
    }
  }

  time(seconds){
    const absolute=Math.round(Math.abs(seconds)*1000);
    const minutes=Math.floor(absolute/60000),remainder=absolute%60000;
    return (seconds<0?'−':'')+minutes+':'+(remainder/1000).toFixed(3).padStart(6,'0');
  }
}
